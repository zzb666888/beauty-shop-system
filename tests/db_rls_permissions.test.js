// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import path from 'node:path'

const SQL_PATH = path.resolve(process.cwd(), 'supabase_init.sql')

const UID_ADMIN = '00000000-0000-4000-a000-000000000001'
const UID_STAFF_FULL = '00000000-0000-4000-a000-000000000002' // 李希：授权 can_bill / can_note / can_appoint
const UID_STAFF_NOTE_ONLY = '00000000-0000-4000-a000-000000000003' // 小敏：仅授权 can_note
const UID_CUST_1 = '00000000-0000-4000-a000-000000000011' // 陈青青 mem_1
const UID_CUST_2 = '00000000-0000-4000-a000-000000000012' // 林思璇 mem_2
const UID_UNLINKED = '00000000-0000-4000-a000-000000000099' // 已登录但未绑定 user_profiles

let db

// 在独立事务中模拟 Supabase PostgREST 会话角色切换（anon 或 authenticated + JWT sub）
async function runAs(roleType, uid, sqlText, params = []) {
  await db.exec('BEGIN;')
  try {
    if (roleType === 'anon') {
      await db.exec(`SET LOCAL ROLE anon;`)
      await db.exec(`SELECT set_config('request.jwt.claim.sub', '', true);`)
      await db.exec(`SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);`)
    } else {
      await db.exec(`SET LOCAL ROLE authenticated;`)
      await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', true);`)
      await db.exec(
        `SELECT set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`
      )
    }
    const res = await db.query(sqlText, params)
    await db.exec('COMMIT;')
    return res
  } catch (err) {
    await db.exec('ROLLBACK;')
    throw err
  }
}

describe('PostgreSQL (PGlite) 数据库强制权限与 v1 账本平滑升级验证', () => {
  beforeAll(async () => {
    db = new PGlite()

    // 1. 构建模拟 Supabase Auth 基础环境与 anon / authenticated 数据库角色
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      DO $$ BEGIN
        CREATE ROLE anon NOLOGIN;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        CREATE ROLE authenticated NOLOGIN;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;

      GRANT USAGE ON SCHEMA public TO anon, authenticated;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;

      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE NOT NULL
      );

      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(
          coalesce(
            current_setting('request.jwt.claim.sub', true),
            (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
          ),
          ''
        )::uuid;
      $$;

      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;

      INSERT INTO auth.users (id, email) VALUES
        ('${UID_ADMIN}', 'admin@beauty.test'),
        ('${UID_STAFF_FULL}', 'staff1@beauty.test'),
        ('${UID_STAFF_NOTE_ONLY}', 'staff2@beauty.test'),
        ('${UID_CUST_1}', '10000000008@vip.beauty.local'),
        ('${UID_CUST_2}', '10000000009@vip.beauty.local'),
        ('${UID_UNLINKED}', 'unlinked@beauty.test');
    `)

    // 2. 先模拟旧版 v1 表结构并写入存量账本（含共享口令 admin_pin/staff_pin、免登录 token、allow_all_* 宽松策略）
    await db.exec(`
      CREATE TABLE public.salon_config (
        id text PRIMARY KEY DEFAULT 'main',
        shop_name text NOT NULL DEFAULT '示例美业',
        shop_phone text DEFAULT '10000000003',
        shop_address text DEFAULT '测试门店地址',
        notice text DEFAULT '公开公告',
        admin_pin text NOT NULL DEFAULT '8888',
        staff_pin text NOT NULL DEFAULT '1234',
        services jsonb NOT NULL DEFAULT '[]'::jsonb,
        card_templates jsonb NOT NULL DEFAULT '[]'::jsonb,
        staff_list jsonb NOT NULL DEFAULT '[]'::jsonb,
        updated_at timestamptz DEFAULT now()
      );

      CREATE TABLE public.members (
        id text PRIMARY KEY,
        token text UNIQUE NOT NULL,
        member_no text,
        name text NOT NULL,
        phone text NOT NULL,
        gender text DEFAULT '女',
        level text DEFAULT '黄金',
        balance numeric(12,2) NOT NULL DEFAULT 0,
        debt numeric(12,2) NOT NULL DEFAULT 0,
        points integer NOT NULL DEFAULT 0,
        birthday text DEFAULT '',
        skin_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
        allergy_note text DEFAULT '',
        remark text DEFAULT '',
        cards jsonb NOT NULL DEFAULT '[]'::jsonb,
        last_visit_at timestamptz DEFAULT now(),
        last_followup_at timestamptz DEFAULT now(),
        created_at timestamptz DEFAULT now(),
        updated_at timestamptz DEFAULT now()
      );

      ALTER TABLE public.salon_config ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "allow_all_salon_config" ON public.salon_config FOR ALL USING (true) WITH CHECK (true);
      CREATE POLICY "allow_all_members" ON public.members FOR ALL USING (true) WITH CHECK (true);

      INSERT INTO public.salon_config (id, shop_name, services, card_templates, staff_list) VALUES (
        'main',
        '示例美业',
        '[{"id":"srv_1","name":"深层小气泡","price":168,"handFee":25}]'::jsonb,
        '[{"id":"tpl_1","name":"新祛痘疗程10次卡","type":"times","price":2980,"totalTimes":10,"handFee":45,"salesRate":8},{"id":"tpl_2","name":"白银储值卡","type":"balance","price":3000,"creditAmount":3500,"salesRate":8}]'::jsonb,
        '[{"id":"st_1","name":"老板娘(店长)","role":"admin","salesRate":10},{"id":"st_3","name":"李希","role":"staff","salesRate":8}]'::jsonb
      );

      INSERT INTO public.members (id, token, member_no, name, phone, level, balance, debt, points, allergy_note, remark, cards)
      VALUES
        ('mem_1', 'old_token_1', 'YR1001', '陈青青', '10000000008', '黄金', 4605.60, 0, 460, '果酸易泛红', '内部绝密档案备注A', '[{"cardId":"mc_101","name":"新祛痘疗程10次卡","totalTimes":10,"remainTimes":7,"totalPrice":2980,"unitPrice":298,"handFee":45}]'::jsonb),
        ('mem_2', 'old_token_2', 'YR1002', '林思璇', '10000000009', '白银', 1280.00, 980.00, 298, '禁酒精', '内部绝密档案备注B', '[{"cardId":"mc_201","name":"光子嫩肤6次卡","totalTimes":6,"remainTimes":5,"totalPrice":3280,"unitPrice":546.67,"handFee":70}]'::jsonb);
    `)

    // 3. 在存量旧库上直接执行新版 supabase_init.sql 完成平滑升级与安全加固
    const migrationSql = fs.readFileSync(SQL_PATH, 'utf-8')
    await db.exec(`
      create function public.rpc_bootstrap_first_admin(text) returns jsonb
      language sql as $$ select '{}'::jsonb $$;
      grant execute on function public.rpc_bootstrap_first_admin(text) to authenticated;
    `)
    await db.exec(migrationSql)
    const beforeProfiles = await db.query('select count(*)::int as count from public.user_profiles')
    expect(beforeProfiles.rows[0].count).toBe(0)
    const bootstrap = await db.query("select to_regprocedure('public.rpc_bootstrap_first_admin(text)') as fn")
    expect(bootstrap.rows[0].fn).toBeNull()
    await expect(runAs('authenticated', UID_UNLINKED,
      "insert into public.user_profiles (user_id, role, display_name) values ($1, 'admin', 'Unlinked')",
      [UID_UNLINKED])).rejects.toThrow()

    // 4. 插入合成测试订单、服务小记（含公开图与隐藏图、私密跟进）、预约及账号绑定
    await db.exec(`
      INSERT INTO public.user_profiles (user_id, role, display_name, staff_id, member_id, active, permissions) VALUES
        ('${UID_ADMIN}', 'admin', '老板娘(店长)', 'st_1', NULL, true, '{"can_bill":true,"can_note":true,"can_appoint":true}'::jsonb),
        ('${UID_STAFF_FULL}', 'staff', '李希', 'st_3', NULL, true, '{"can_bill":true,"can_note":true,"can_appoint":true}'::jsonb),
        ('${UID_STAFF_NOTE_ONLY}', 'staff', '小敏', 'st_2', NULL, true, '{"can_bill":false,"can_note":true,"can_appoint":false}'::jsonb),
        ('${UID_CUST_1}', 'customer', '陈青青', '', 'mem_1', true, '{"can_bill":false,"can_note":false,"can_appoint":false}'::jsonb),
        ('${UID_CUST_2}', 'customer', '林思璇', '', 'mem_2', true, '{"can_bill":false,"can_note":false,"can_appoint":false}'::jsonb);

      INSERT INTO public.orders (
        id, order_no, member_id, member_name, member_phone, order_type, title,
        sales_amount, card_consume_amount, paid_amount, staff_id, staff_name, staff_user_id,
        commission_amount, signed, signature_data, signed_at, remark, undo_snapshot
      ) VALUES
        ('ord_admin_1', 'YR001', 'mem_2', '林思璇', '10000000009', 'consume_card', '耗卡：光子嫩肤 ×1次', 0, 546.67, 0, 'st_1', '老板娘(店长)', '${UID_ADMIN}', 70.00, true, 'data:image/png;base64,SECRET_SIG_ADMIN', now(), '店长订单内部备注', '{"type":"consume_card","cardId":"mc_201","count":1}'::jsonb),
        ('ord_staff_1', 'YR002', 'mem_1', '陈青青', '10000000008', 'open_card', '办卡：新祛痘疗程10次卡', 2980, 0, 2980, 'st_3', '李希', '${UID_STAFF_FULL}', 238.40, true, 'data:image/png;base64,SECRET_SIG_CUST1', now(), '员工订单内部备注', '{"type":"open_times_card","cardId":"mc_101"}'::jsonb);

      INSERT INTO public.service_notes (
        id, member_id, member_name, service_name, staff_name, staff_user_id,
        public_advice, private_note, photos, customer_visible_photos
      ) VALUES
        ('note_vis_1', 'mem_1', '陈青青', '新祛痘清颜', '李希', '${UID_STAFF_FULL}', '公开嘱咐：连敷3天医用面膜', '私密跟进：月底推年卡', '["img_public_1.jpg"]'::jsonb, true),
        ('note_hid_1', 'mem_1', '陈青青', '皮肤底片存档', '老板娘(店长)', '${UID_ADMIN}', '复查水油改善', '内部底片勿外传', '["img_hidden_secret.jpg"]'::jsonb, false),
        ('note_priv_only', 'mem_1', '陈青青', '内部商议', '老板娘(店长)', '${UID_ADMIN}', '', '纯内部跟进无公开内容', '["img_hidden_2.jpg"]'::jsonb, false),
        ('note_cust2_1', 'mem_2', '林思璇', '光子嫩肤', '老板娘(店长)', '${UID_ADMIN}', '林思璇公开嘱咐', '林思璇私密催尾款980', '["img_cust2.jpg"]'::jsonb, true);

      INSERT INTO public.appointments (
        id, member_id, member_name, member_phone, service_name, staff_name, staff_user_id,
        appoint_date, appoint_time, status, remark
      ) VALUES
        ('apt_1', 'mem_1', '陈青青', '10000000008', '深层小气泡', '李希', '${UID_STAFF_FULL}', '2026-12-30', '14:30', '待到店', '内部预约备注1'),
        ('apt_2', 'mem_2', '林思璇', '10000000009', '光子嫩肤', '老板娘(店长)', '${UID_ADMIN}', '2026-12-30', '16:00', '待到店', '内部预约备注2');
    `)
  })

  afterAll(async () => {
    if (db) await db.close()
  })

  it('1. 升级保留现有账本并彻底移除共享口令列、查卡 token 列与 allow_all_* 策略', async () => {
    const cols = await db.query(`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name IN ('admin_pin', 'staff_pin', 'token');
    `)
    expect(cols.rows).toHaveLength(0)

    const legacyPolicies = await db.query(`
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND policyname LIKE 'allow_all_%';
    `)
    expect(legacyPolicies.rows).toHaveLength(0)

    const preserved = await db.query(`SELECT id, balance, debt, cards FROM public.members ORDER BY id;`)
    expect(preserved.rows).toHaveLength(2)
    expect(Number(preserved.rows[0].balance)).toBe(4605.6)
    expect(preserved.rows[0].cards[0].remainTimes).toBe(7)
    expect(Number(preserved.rows[1].debt)).toBe(980)
  })

  it('2. 匿名会话 (anon) 无法读取或修改任何底层表、视图及业务 RPC', async () => {
    await expect(runAs('anon', null, 'SELECT * FROM public.members;')).rejects.toThrow()
    await expect(runAs('anon', null, 'SELECT * FROM public.v_staff_members;')).rejects.toThrow()
    await expect(runAs('anon', null, 'SELECT * FROM public.v_customer_me;')).rejects.toThrow()
    await expect(runAs('anon', null, 'SELECT * FROM public.v_salon_catalog;')).rejects.toThrow()
    await expect(runAs('anon', null, `SELECT public.rpc_bootstrap_first_admin('黑客');`)).rejects.toThrow()
    await expect(runAs('anon', null, `SELECT public.rpc_void_order('ord_staff_1');`)).rejects.toThrow()
  })

  it('3. 已登录但未绑定角色账号 (unlinked) 查询全空且一切写操作与自助提权被拒', async () => {
    const views = [
      'v_my_profile',
      'v_salon_catalog',
      'v_staff_members',
      'v_staff_orders',
      'v_staff_service_notes',
      'v_staff_appointments',
      'v_customer_me',
      'v_customer_orders',
      'v_customer_service_notes',
      'v_customer_appointments',
      'members',
      'orders',
      'service_notes',
      'salon_config'
    ]
    for (const v of views) {
      const r = await runAs('authenticated', UID_UNLINKED, `SELECT * FROM public.${v};`)
      expect(r.rows).toHaveLength(0)
    }

    await expect(
      runAs('authenticated', UID_UNLINKED, `SELECT public.rpc_bootstrap_first_admin('伪造店长');`)
    ).rejects.toThrow(/does not exist/)

    await expect(
      runAs('authenticated', UID_UNLINKED, `SELECT public.rpc_create_order('{"orderType":"consume_card","memberId":"mem_1","cardId":"mc_101"}'::jsonb);`)
    ).rejects.toThrow(/权限拒绝/)
  })

  it('4. 店长 (admin) 可管理门店配置、查看完整手机号与全员提成、开单并执行退单还原', async () => {
    const mems = await runAs('authenticated', UID_ADMIN, `SELECT id, phone FROM public.v_staff_members ORDER BY id;`)
    expect(mems.rows[0].phone).toBe('10000000008')
    expect(mems.rows[1].phone).toBe('10000000009')

    const ords = await runAs('authenticated', UID_ADMIN, `SELECT id, commission_amount, signature_data, undo_snapshot FROM public.v_staff_orders ORDER BY id;`)
    expect(Number(ords.rows[0].commission_amount)).toBe(70)
    expect(Number(ords.rows[1].commission_amount)).toBe(238.4)
    expect(ords.rows[0].signature_data).toContain('SECRET_SIG_ADMIN')
    expect(ords.rows[0].undo_snapshot).toBeTruthy()

    // 店长开一笔耗卡单，随后退单验证次卡余次 7 -> 6 -> 7 完整还原
    const billRes = await runAs(
      'authenticated',
      UID_ADMIN,
      `SELECT public.rpc_create_order($1::jsonb) AS res;`,
      [JSON.stringify({ orderType: 'consume_card', memberId: 'mem_1', cardId: 'mc_101', consumeCount: 1 })]
    )
    const newOrdId = billRes.rows[0].res.id

    const afterConsume = await runAs('authenticated', UID_ADMIN, `SELECT cards FROM public.members WHERE id = 'mem_1';`)
    expect(afterConsume.rows[0].cards[0].remainTimes).toBe(6)

    await runAs('authenticated', UID_ADMIN, `SELECT public.rpc_void_order($1);`, [newOrdId])
    const afterVoid = await runAs('authenticated', UID_ADMIN, `SELECT cards FROM public.members WHERE id = 'mem_1';`)
    expect(afterVoid.rows[0].cards[0].remainTimes).toBe(7)
  })

  it('5. 员工 (staff) 可在授权范围开单/写小记/管预约，但禁看完整手机号与他人提成，禁改配置角色、任意改余额或退单', async () => {
    // 5.1 员工读取顾客手机号全部脱敏，且底层表被 RLS 拦截返回 0 行
    const staffMems = await runAs('authenticated', UID_STAFF_FULL, `SELECT id, phone FROM public.v_staff_members ORDER BY id;`)
    expect(staffMems.rows[0].phone).toBe('100****0008')
    expect(staffMems.rows[1].phone).toBe('100****0009')

    const rawMems = await runAs('authenticated', UID_STAFF_FULL, `SELECT phone FROM public.members;`)
    expect(rawMems.rows).toHaveLength(0)

    // 5.2 员工仅能看到本人订单提成与签名，店长/他人订单提成与签名均为 NULL，退单快照全部为 NULL
    const staffOrds = await runAs(
      'authenticated',
      UID_STAFF_FULL,
      `SELECT id, commission_amount, signature_data, undo_snapshot FROM public.v_staff_orders WHERE id IN ('ord_admin_1', 'ord_staff_1') ORDER BY id;`
    )
    const admOrd = staffOrds.rows.find((r) => r.id === 'ord_admin_1')
    const ownOrd = staffOrds.rows.find((r) => r.id === 'ord_staff_1')
    expect(admOrd.commission_amount).toBeNull()
    expect(admOrd.signature_data).toBeNull()
    expect(admOrd.undo_snapshot).toBeNull()
    expect(Number(ownOrd.commission_amount)).toBe(238.4)
    expect(ownOrd.undo_snapshot).toBeNull()

    // 5.3 员工可在授权范围正常耗卡开单、写服务小记、登记预约
    const okOrder = await runAs(
      'authenticated',
      UID_STAFF_FULL,
      `SELECT public.rpc_create_order($1::jsonb) AS res;`,
      [JSON.stringify({ orderType: 'consume_card', memberId: 'mem_1', cardId: 'mc_101', consumeCount: 1 })]
    )
    expect(okOrder.rows[0].res.id).toBeTruthy()
    // 还原该次耗卡以便后续顾客余次断言稳定
    await runAs('authenticated', UID_ADMIN, `SELECT public.rpc_void_order($1);`, [okOrder.rows[0].res.id])

    const okNote = await runAs(
      'authenticated',
      UID_STAFF_FULL,
      `SELECT public.rpc_add_service_note('mem_1', '深层小气泡', '多补水', '内部记录', '[]'::jsonb, true) AS res;`
    )
    expect(okNote.rows[0].res.ok).toBe(true)

    const okApt = await runAs(
      'authenticated',
      UID_STAFF_FULL,
      `SELECT public.rpc_create_appointment('mem_1', '', '', '深层小气泡', '李希', '2026-12-31', '15:00', '测试预约') AS res;`
    )
    expect(okApt.rows[0].res.ok).toBe(true)

    // 5.4 员工严禁直接改余额、借建档录初始余额、自定义改价赠次开卡、卡换卡、退单、改店务配置、改角色权限
    const updDirect = await runAs('authenticated', UID_STAFF_FULL, `UPDATE public.members SET balance = 999999 WHERE id = 'mem_1' RETURNING id;`)
    expect(updDirect.rows).toHaveLength(0)

    await expect(
      runAs('authenticated', UID_STAFF_FULL, `SELECT public.rpc_admin_adjust_member_assets('mem_1', '10000000008', '黑金', 99999, 0, 0, '[]'::jsonb);`)
    ).rejects.toThrow(/权限拒绝/)

    await expect(
      runAs('authenticated', UID_STAFF_FULL, `SELECT public.rpc_create_member('mem_hack', '假老客', '10000000005', '女', '黑金', '', '[]'::jsonb, '', '', 5000, 0, '[]'::jsonb);`)
    ).rejects.toThrow(/权限拒绝/)

    await expect(
      runAs('authenticated', UID_STAFF_FULL, `SELECT public.rpc_create_order($1::jsonb);`, [
        JSON.stringify({ orderType: 'open_card', memberId: 'mem_1', templateId: 'tpl_1', customPrice: 99, paidAmount: 99 })
      ])
    ).rejects.toThrow(/权限拒绝/)

    await expect(
      runAs('authenticated', UID_STAFF_FULL, `SELECT public.rpc_create_order($1::jsonb);`, [
        JSON.stringify({ orderType: 'swap_card', memberId: 'mem_1', oldCardId: 'mc_101', newTemplateId: 'tpl_1', swapDiffPrice: 0 })
      ])
    ).rejects.toThrow(/权限拒绝/)

    await expect(
      runAs('authenticated', UID_STAFF_FULL, `SELECT public.rpc_void_order('ord_staff_1');`)
    ).rejects.toThrow(/权限拒绝/)

    await expect(
      runAs('authenticated', UID_STAFF_FULL, `SELECT public.rpc_admin_save_config('篡改店名', '', '', '', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb);`)
    ).rejects.toThrow(/权限拒绝/)

    await expect(
      runAs('authenticated', UID_STAFF_FULL, `SELECT public.rpc_admin_upsert_user_profile('${UID_STAFF_FULL}'::uuid, 'admin', '提权', '', NULL, true, '{}'::jsonb);`)
    ).rejects.toThrow(/权限拒绝/)

    // 5.5 仅获授 can_note 权限的员工2 (小敏) 无法开单或管预约
    await expect(
      runAs('authenticated', UID_STAFF_NOTE_ONLY, `SELECT public.rpc_create_order('{"orderType":"consume_card","memberId":"mem_1","cardId":"mc_101"}'::jsonb);`)
    ).rejects.toThrow(/权限拒绝/)
    const staff2Apts = await runAs('authenticated', UID_STAFF_NOTE_ONLY, `SELECT * FROM public.v_staff_appointments;`)
    expect(staff2Apts.rows).toHaveLength(0)
  })

  it('6. 两位顾客 (customer_1 & customer_2) 严格只读本人公开资料，禁读其他顾客、内部备注、签名图、退单快照与隐藏照片，禁止一切写操作', async () => {
    // 顾客 1 查询本人资料
    const c1Me = await runAs('authenticated', UID_CUST_1, `SELECT * FROM public.v_customer_me;`)
    expect(c1Me.rows).toHaveLength(1)
    expect(c1Me.rows[0].id).toBe('mem_1')
    expect(c1Me.rows[0].name).toBe('陈青青')
    expect(c1Me.rows[0]).not.toHaveProperty('remark')
    expect(c1Me.rows[0]).not.toHaveProperty('allergy_note')
    expect(c1Me.rows[0]).not.toHaveProperty('token')

    // 顾客 1 订单：仅含 mem_1，物理不含 signature_data、undo_snapshot、remark、commission_amount
    const c1Ords = await runAs('authenticated', UID_CUST_1, `SELECT * FROM public.v_customer_orders;`)
    expect(c1Ords.rows.length).toBeGreaterThan(0)
    for (const o of c1Ords.rows) {
      expect(o.member_id).toBe('mem_1')
      expect(o).not.toHaveProperty('signature_data')
      expect(o).not.toHaveProperty('undo_snapshot')
      expect(o).not.toHaveProperty('remark')
      expect(o).not.toHaveProperty('commission_amount')
    }

    // 顾客 1 服务小记：仅含 mem_1，物理不含 private_note；隐藏照片(note_hid_1)返回空数组 []；纯私密无公开内容(note_priv_only)直接不返回
    const c1Notes = await runAs('authenticated', UID_CUST_1, `SELECT * FROM public.v_customer_service_notes ORDER BY id;`)
    expect(c1Notes.rows.every((n) => n.member_id === 'mem_1')).toBe(true)
    expect(c1Notes.rows.find((n) => n.id === 'note_priv_only')).toBeUndefined()
    for (const n of c1Notes.rows) {
      expect(n).not.toHaveProperty('private_note')
    }
    const visNote = c1Notes.rows.find((n) => n.id === 'note_vis_1')
    const hidNote = c1Notes.rows.find((n) => n.id === 'note_hid_1')
    expect(visNote.photos).toEqual(['img_public_1.jpg'])
    expect(hidNote.photos).toEqual([])

    // 顾客 2 查询：仅能读到林思璇 (mem_2)，绝无陈青青 (mem_1) 数据
    const c2Me = await runAs('authenticated', UID_CUST_2, `SELECT * FROM public.v_customer_me;`)
    expect(c2Me.rows).toHaveLength(1)
    expect(c2Me.rows[0].id).toBe('mem_2')
    expect(c2Me.rows[0].name).toBe('林思璇')

    const c2Notes = await runAs('authenticated', UID_CUST_2, `SELECT * FROM public.v_customer_service_notes;`)
    expect(c2Notes.rows).toHaveLength(1)
    expect(c2Notes.rows[0].member_id).toBe('mem_2')
    expect(c2Notes.rows[0]).not.toHaveProperty('private_note')

    // 顾客访问店员视图或底层表返回 0 行，一切写 RPC 全部拒绝
    const leakCheck = await runAs('authenticated', UID_CUST_1, `SELECT * FROM public.v_staff_members;`)
    expect(leakCheck.rows).toHaveLength(0)
    const rawOrdCheck = await runAs('authenticated', UID_CUST_1, `SELECT * FROM public.orders;`)
    expect(rawOrdCheck.rows).toHaveLength(0)

    await expect(
      runAs('authenticated', UID_CUST_1, `SELECT public.rpc_sign_order('ord_staff_1', 'data:image/png;base64,FAKE');`)
    ).rejects.toThrow(/权限拒绝/)
    await expect(
      runAs('authenticated', UID_CUST_1, `SELECT public.rpc_create_appointment('mem_1', '陈青青', '10000000008', '深层小气泡', '李希', '2026-12-31', '10:00', '');`)
    ).rejects.toThrow(/权限拒绝/)
    await expect(
      runAs('authenticated', UID_CUST_2, `SELECT public.rpc_bootstrap_first_admin('顾客提权');`)
    ).rejects.toThrow(/does not exist/)
  })

  it('7. 回归验证：新库尚无任何店长时迁移彻底 DROP 旧自助初始化签名，未绑定用户无任何提权途径，仅控制台管理员可显式绑定首任店长', async () => {
    const freshDb = new PGlite()
    try {
      await freshDb.exec(`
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
        INSERT INTO auth.users (id, email) VALUES
          ('${UID_UNLINKED}', 'attacker@beauty.test'),
          ('${UID_ADMIN}', 'verified-owner@beauty.test');

        -- 模拟旧库曾遗留的两种签名自助初始化函数且已授予 authenticated 执行权
        CREATE FUNCTION public.rpc_bootstrap_first_admin(text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"ok":true}'::jsonb $$;
        CREATE FUNCTION public.rpc_bootstrap_first_admin() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"ok":true}'::jsonb $$;
        GRANT EXECUTE ON FUNCTION public.rpc_bootstrap_first_admin(text) TO authenticated;
        GRANT EXECUTE ON FUNCTION public.rpc_bootstrap_first_admin() TO authenticated;
      `)

      const migrationSql = fs.readFileSync(SQL_PATH, 'utf-8')
      await freshDb.exec(migrationSql)

      // 确认两个旧函数签名均已被彻底 DROP，且当前库内没有任何店长 (0 行 user_profiles)
      const fnCheck = await freshDb.query(`
        SELECT
          to_regprocedure('public.rpc_bootstrap_first_admin(text)') AS fn_text,
          to_regprocedure('public.rpc_bootstrap_first_admin()') AS fn_empty,
          (SELECT count(*)::int FROM public.user_profiles) AS profile_count,
          (SELECT count(*)::int FROM public.user_profiles WHERE role = 'admin') AS admin_count;
      `)
      expect(fnCheck.rows[0].fn_text).toBeNull()
      expect(fnCheck.rows[0].fn_empty).toBeNull()
      expect(fnCheck.rows[0].profile_count).toBe(0)
      expect(fnCheck.rows[0].admin_count).toBe(0)

      async function runFreshAsAuth(uid, sqlText, params = []) {
        await freshDb.exec('BEGIN;')
        try {
          await freshDb.exec(`SET LOCAL ROLE authenticated;`)
          await freshDb.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', true);`)
          const r = await freshDb.query(sqlText, params)
          await freshDb.exec('COMMIT;')
          return r
        } catch (e) {
          await freshDb.exec('ROLLBACK;')
          throw e
        }
      }

      // 在 0 店长新库中，未绑定登录用户尝试所有潜在提权路径均被数据库强制拒绝
      await expect(
        runFreshAsAuth(UID_UNLINKED, `SELECT public.rpc_bootstrap_first_admin('抢占店长');`)
      ).rejects.toThrow(/does not exist/)
      await expect(
        runFreshAsAuth(UID_UNLINKED, `SELECT public.rpc_bootstrap_first_admin();`)
      ).rejects.toThrow(/does not exist/)
      await expect(
        runFreshAsAuth(
          UID_UNLINKED,
          `INSERT INTO public.user_profiles (user_id, role, display_name) VALUES ($1, 'admin', '直接写表提权');`,
          [UID_UNLINKED]
        )
      ).rejects.toThrow()
      await expect(
        runFreshAsAuth(
          UID_UNLINKED,
          `SELECT public.rpc_admin_upsert_user_profile($1::uuid, 'admin', 'RPC提权', 'st_1', NULL, true, '{}'::jsonb);`,
          [UID_UNLINKED]
        )
      ).rejects.toThrow(/权限拒绝/)
      await expect(
        runFreshAsAuth(
          UID_UNLINKED,
          `SELECT public.rpc_admin_save_config('篡改新店', '', '', '', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb);`
        )
      ).rejects.toThrow(/权限拒绝/)

      const stillZeroAdmins = await freshDb.query(`SELECT count(*)::int AS cnt FROM public.user_profiles;`)
      expect(stillZeroAdmins.rows[0].cnt).toBe(0)

      // 控制台管理员使用数据库高权限会话显式绑定已核验的首任店长 Auth UUID 后，店长方可正常履职，而未绑定用户依旧无权限
      await freshDb.exec(`
        BEGIN;
        INSERT INTO public.salon_config (id, shop_name) VALUES ('main', '示例美业') ON CONFLICT (id) DO NOTHING;
        INSERT INTO public.user_profiles (user_id, role, display_name, staff_id)
        VALUES ('${UID_ADMIN}', 'admin', '首任店长', 'st_1');
        COMMIT;
      `)

      const adminRoleCheck = await runFreshAsAuth(UID_ADMIN, `SELECT public.is_admin() AS is_adm;`)
      expect(adminRoleCheck.rows[0].is_adm).toBe(true)

      const unlinkedRoleCheck = await runFreshAsAuth(UID_UNLINKED, `SELECT public.is_admin() AS is_adm;`)
      expect(unlinkedRoleCheck.rows[0].is_adm).toBe(false)
    } finally {
      await freshDb.close()
    }
  })
})
