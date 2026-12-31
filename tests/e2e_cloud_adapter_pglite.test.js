// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import path from 'node:path'
import App from '../src/App.vue'
import {
  store,
  initStore,
  signInWithAccount,
  signOutAccount,
  saveSalonConfig,
  createNewMember,
  createSalonOrder,
  saveOrderSignature,
  voidSalonOrder,
  addServiceNote,
  createAppointment,
  adminAdjustMemberAssets
} from '../src/store/salonStore'

const USERS = {
  'admin@beauty.test': { id: '00000000-0000-4000-a000-000000000001', email: 'admin@beauty.test', pwd: 'Admin#2026' },
  'staff1@beauty.test': { id: '00000000-0000-4000-a000-000000000002', email: 'staff1@beauty.test', pwd: 'Staff1#2026' },
  '10000000008@vip.beauty.local': { id: '00000000-0000-4000-a000-000000000011', email: '10000000008@vip.beauty.local', pwd: 'Cust1#2026' },
  '10000000009@vip.beauty.local': { id: '10000000009@vip.beauty.local' }
}
USERS['10000000009@vip.beauty.local'] = {
  id: '00000000-0000-4000-a000-000000000012',
  email: '10000000009@vip.beauty.local',
  pwd: 'Cust2#2026'
}
USERS['unlinked@beauty.test'] = {
  id: '00000000-0000-4000-a000-000000000099',
  email: 'unlinked@beauty.test',
  pwd: 'Guest#2026'
}

// 构造直连本地 PGlite 的 Supabase 兼容客户端适配器（含 GoTrue onAuthStateChange 会话互斥锁死锁检测！）
function createPgliteSupabaseAdapter(pg) {
  let currentUser = null
  let inAuthLock = false
  let authDeadlockCount = 0
  const listeners = []

  function assertNotInAuthLock(opName) {
    if (inAuthLock) {
      authDeadlockCount++
      throw new Error(`SUPABASE_AUTH_LOCK_DEADLOCK: 严禁在 onAuthStateChange 回调锁持有期间同步或 await 调用 ${opName}`)
    }
  }

  async function notifyAuthListeners(event, session) {
    // 真实复现 @supabase/gotrue-js 在互斥锁内执行并 await Promise.all(callbacks) 的行为
    inAuthLock = true
    try {
      await Promise.all(listeners.map((cb) => cb(event, session)))
    } finally {
      inAuthLock = false
    }
  }

  async function execWithJwt(sql, params = []) {
    assertNotInAuthLock('postgrest_query')
    await pg.exec('BEGIN;')
    try {
      if (!currentUser) {
        await pg.exec(`SET LOCAL ROLE anon;`)
        await pg.exec(`SELECT set_config('request.jwt.claim.sub', '', true);`)
        await pg.exec(`SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);`)
      } else {
        await pg.exec(`SET LOCAL ROLE authenticated;`)
        await pg.exec(`SELECT set_config('request.jwt.claim.sub', '${currentUser.id}', true);`)
        await pg.exec(
          `SELECT set_config('request.jwt.claims', '{"sub":"${currentUser.id}","role":"authenticated"}', true);`
        )
      }
      const res = await pg.query(sql, params)
      await pg.exec('COMMIT;')
      return { data: res.rows, error: null }
    } catch (err) {
      await pg.exec('ROLLBACK;')
      return { data: null, error: { message: err.message } }
    }
  }

  return {
    getDeadlockCount() {
      return authDeadlockCount
    },
    async simulateExternalAuthEvent(event, userObj) {
      currentUser = userObj ? { id: userObj.id, email: userObj.email } : null
      const session = currentUser ? { user: currentUser } : null
      await notifyAuthListeners(event, session)
    },
    auth: {
      async getSession() {
        assertNotInAuthLock('auth.getSession')
        return { data: { session: currentUser ? { user: currentUser } : null }, error: null }
      },
      onAuthStateChange(cb) {
        listeners.push(cb)
        // 模拟注册时立即在锁内派发 INITIAL_SESSION
        void notifyAuthListeners('INITIAL_SESSION', currentUser ? { user: currentUser } : null)
        return {
          data: {
            subscription: {
              unsubscribe() {
                const idx = listeners.indexOf(cb)
                if (idx >= 0) listeners.splice(idx, 1)
              }
            }
          }
        }
      },
      async signInWithPassword({ email, password }) {
        const u = USERS[email]
        if (!u || u.pwd !== password) {
          return { data: null, error: { message: 'Invalid login credentials' } }
        }
        currentUser = { id: u.id, email: u.email }
        await notifyAuthListeners('SIGNED_IN', { user: currentUser })
        return { data: { user: currentUser, session: { user: currentUser } }, error: null }
      },
      async signOut() {
        currentUser = null
        await notifyAuthListeners('SIGNED_OUT', null)
        return { error: null }
      }
    },
    from(relation) {
      let orderCol = ''
      let orderAsc = false
      let singleMode = false

      const builder = {
        select() {
          return builder
        },
        order(col, opts = {}) {
          orderCol = col
          orderAsc = Boolean(opts.ascending)
          return builder
        },
        maybeSingle() {
          singleMode = true
          return builder
        },
        then(resolve, reject) {
          const orderClause = orderCol ? ` ORDER BY "${orderCol}" ${orderAsc ? 'ASC' : 'DESC'}` : ''
          const sql = `SELECT * FROM public."${relation}"${orderClause};`
          execWithJwt(sql).then(({ data, error }) => {
            if (error) return resolve({ data: null, error })
            if (singleMode) return resolve({ data: data[0] || null, error: null })
            return resolve({ data, error: null })
          }, reject)
        }
      }
      return builder
    },
    async rpc(fnName, args = {}) {
      const keys = Object.keys(args)
      const placeholders = keys.map((k, idx) => {
        const val = args[k]
        const isJson = val !== null && typeof val === 'object'
        return `${k} := $${idx + 1}${isJson ? '::jsonb' : ''}`
      })
      const values = keys.map((k) => {
        const val = args[k]
        return val !== null && typeof val === 'object' ? JSON.stringify(val) : val
      })
      const sql = `SELECT public."${fnName}"(${placeholders.join(', ')}) AS result;`
      const { data, error } = await execWithJwt(sql, values)
      if (error) return { data: null, error }
      return { data: data?.[0]?.result ?? null, error: null }
    }
  }
}

describe('前端 Cloud 模式直连本地 PGlite (PostgreSQL) 端到端契约与页面联调验证', () => {
  let pg
  let adapter

  beforeAll(async () => {
    pg = new PGlite()
    await pg.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      GRANT USAGE ON SCHEMA public TO anon, authenticated;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text UNIQUE NOT NULL);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
    `)
    for (const u of Object.values(USERS)) {
      await pg.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2);`, [u.id, u.email])
    }

    const sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase_init.sql'), 'utf-8')
    await pg.exec(sql)

    // 预置合成店铺配置与账号绑定
    await pg.exec(`
      INSERT INTO public.salon_config (id, shop_name, services, card_templates, staff_list) VALUES (
        'main',
        '示例美业',
        '[{"id":"srv_1","name":"深层小气泡","price":168,"handFee":25}]'::jsonb,
        '[{"id":"tpl_1","name":"祛痘10次卡","type":"times","price":2980,"totalTimes":10,"handFee":45,"salesRate":8}]'::jsonb,
        '[{"id":"st_1","name":"老板娘(店长)","role":"admin","salesRate":10},{"id":"st_3","name":"李希","role":"staff","salesRate":8}]'::jsonb
      );
      INSERT INTO public.members (id, member_no, name, phone, level, balance, debt, allergy_note, remark, cards) VALUES
        ('mem_1', 'YR1001', '陈青青', '10000000008', '黄金', 3200, 0, '果酸禁忌', '私密档案备注1', '[{"cardId":"mc_101","name":"祛痘10次卡","totalTimes":10,"remainTimes":6,"totalPrice":2980,"unitPrice":298,"handFee":45}]'::jsonb),
        ('mem_2', 'YR1002', '林思璇', '10000000009', '白银', 500, 300, '酒精禁忌', '私密档案备注2', '[]'::jsonb);
      INSERT INTO public.user_profiles (user_id, role, display_name, staff_id, member_id, active, permissions) VALUES
        ('00000000-0000-4000-a000-000000000001', 'admin', '老板娘(店长)', 'st_1', NULL, true, '{"can_bill":true,"can_note":true,"can_appoint":true}'::jsonb),
        ('00000000-0000-4000-a000-000000000002', 'staff', '李希', 'st_3', NULL, true, '{"can_bill":true,"can_note":true,"can_appoint":true}'::jsonb),
        ('00000000-0000-4000-a000-000000000011', 'customer', '陈青青', '', 'mem_1', true, '{}'::jsonb),
        ('00000000-0000-4000-a000-000000000012', 'customer', '林思璇', '', 'mem_2', true, '{}'::jsonb);
    `)

    adapter = createPgliteSupabaseAdapter(pg)
  })

  afterAll(async () => {
    if (pg) await pg.close()
  })

  it('前端 Cloud 模式串联 PGlite 完成匿名 -> 未绑定 -> 店长 -> 员工 -> 两位顾客全链路验证', async () => {
    await initStore(adapter)
    expect(store.backendMode).toBe('cloud')
    expect(store.authStatus).toBe('anonymous')

    const wrapper = mount(App)
    await flushPromises()
    // Cloud 模式下登录页绝不渲染本地沙箱账号栏
    expect(wrapper.find('[data-testid="sandbox-accounts"]').exists()).toBe(false)

    // 1. 未绑定账号登录
    await signInWithAccount('unlinked@beauty.test', 'Guest#2026')
    await flushPromises()
    expect(store.authStatus).toBe('unlinked')
    expect(wrapper.find('[data-testid="unlinked-screen"]').exists()).toBe(true)

    // 2. 店长登录并通过真实 PostgreSQL RPC 开单、签字、写隐藏照片小记
    await signOutAccount()
    await signInWithAccount('admin@beauty.test', 'Admin#2026')
    await flushPromises()
    expect(store.authStatus).toBe('authenticated')
    expect(store.members.find((m) => m.id === 'mem_1').phone).toBe('10000000008')

    await saveSalonConfig({ shop_name: '示例美业·云联调验证' })
    expect(store.config.shop_name).toBe('示例美业·云联调验证')

    const adminOrd = await createSalonOrder({
      orderType: 'consume_card',
      memberId: 'mem_1',
      cardId: 'mc_101',
      consumeCount: 1,
      commissionAmount: 88
    })
    await saveOrderSignature(adminOrd.id, 'data:image/jpeg;base64,REAL_ADMIN_SIG')
    await addServiceNote({
      memberId: 'mem_1',
      serviceName: '深层小气泡',
      publicAdvice: '云端公开护肤建议A',
      privateNote: '云端绝密内部跟进B',
      photos: ['hidden_cloud_pic.jpg'],
      customerVisiblePhotos: false
    })

    // 3. 员工登录：验证数据库视图返回脱敏号码且店长订单提成/签名为 null，员工自己开单与预约正常，退单报错
    await signOutAccount()
    await signInWithAccount('staff1@beauty.test', 'Staff1#2026')
    await flushPromises()
    expect(store.members.find((m) => m.id === 'mem_1').phone).toBe('100****0008')
    const seenAdminOrd = store.orders.find((o) => o.id === adminOrd.id)
    expect(seenAdminOrd.commission_amount).toBeNull()
    expect(seenAdminOrd.signature_data).toBeNull()

    const staffOrd = await createSalonOrder({
      orderType: 'consume_card',
      memberId: 'mem_1',
      cardId: 'mc_101',
      consumeCount: 1
    })
    expect(Number(staffOrd.commission_amount)).toBe(45)
    await createAppointment({
      memberId: 'mem_1',
      serviceName: '深层小气泡',
      staffName: '李希',
      appointDate: '2026-12-31',
      appointTime: '14:00'
    })
    await expect(voidSalonOrder(staffOrd.id)).rejects.toThrow(/权限拒绝/)
    await expect(adminAdjustMemberAssets({ memberId: 'mem_1', balance: 99999 })).rejects.toThrow(/权限拒绝/)

    // 4. 顾客 1 登录：只读本人公开信息，余次为 6 - 1 - 1 = 4，不含顾客2、私密备注、签名原图、隐藏照片
    await signOutAccount()
    await signInWithAccount('10000000008', 'Cust1#2026')
    await flushPromises()
    expect(wrapper.find('[data-testid="customer-portal"]').exists()).toBe(true)
    expect(store.customerPortal.member.name).toBe('陈青青')
    expect(store.customerPortal.member.cards[0].remainTimes).toBe(4)
    expect(store.customerPortal.orders[0]).not.toHaveProperty('signature_data')
    expect(store.customerPortal.orders[0]).not.toHaveProperty('undo_snapshot')
    expect(store.customerPortal.notes[0].public_advice).toBe('云端公开护肤建议A')
    expect(store.customerPortal.notes[0]).not.toHaveProperty('private_note')
    expect(store.customerPortal.notes[0].photos).toEqual([])
    expect(wrapper.html()).not.toContain('林思璇')
    expect(wrapper.html()).not.toContain('云端绝密内部跟进B')
    expect(wrapper.html()).not.toContain('REAL_ADMIN_SIG')
    expect(wrapper.html()).not.toContain('hidden_cloud_pic.jpg')

    // 5. 顾客 2 登录：只看林思璇本人，绝无陈青青数据
    await signOutAccount()
    await signInWithAccount('10000000009', 'Cust2#2026')
    await flushPromises()
    expect(store.customerPortal.member.name).toBe('林思璇')
    expect(store.customerPortal.orders).toHaveLength(0)
    expect(wrapper.html()).not.toContain('陈青青')

    // 6. 回归验证：模拟 GoTrue 互斥锁内触发跨标签页 SIGNED_IN、TOKEN_REFRESHED 与 SIGNED_OUT，确认零死锁且异步刷新正常
    await adapter.simulateExternalAuthEvent('SIGNED_OUT', null)
    expect(store.authStatus).toBe('anonymous')

    await adapter.simulateExternalAuthEvent('SIGNED_IN', USERS['admin@beauty.test'])
    await new Promise((r) => setTimeout(r, 40))
    await flushPromises()
    expect(store.authStatus).toBe('authenticated')
    expect(store.profile?.role).toBe('admin')

    await adapter.simulateExternalAuthEvent('TOKEN_REFRESHED', USERS['admin@beauty.test'])
    await new Promise((r) => setTimeout(r, 40))
    await flushPromises()
    expect(store.authStatus).toBe('authenticated')
    expect(adapter.getDeadlockCount()).toBe(0)
  })
})
