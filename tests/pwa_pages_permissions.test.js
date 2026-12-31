// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import fs from 'node:fs'
import path from 'node:path'
import App from '../src/App.vue'
import {
  store,
  initStore,
  resolveBackendMode,
  signInWithAccount,
  registerNewAccount,
  signOutAccount,
  saveSalonConfig,
  voidSalonOrder,
  adminAdjustMemberAssets,
  createSalonOrder
} from '../src/store/salonStore'

describe('手机 PWA 前端页面级六类角色权限隔离与旧账本平滑升级验证', () => {
  beforeEach(async () => {
    localStorage.clear()
    window.history.replaceState({}, '', '/')
    await initStore()
  })

  it('1. 旧版 v1 账本升级保留现有资产，并自动剥离共享口令、顾客 token、动态云参数及免登录 #/vip 路由', async () => {
    localStorage.clear()
    // 模拟旧版浏览器遗留的 v1 账本 + 旧动态云配置 + 地址栏免登录查卡链接
    localStorage.setItem('beauty_cloud_cfg_v1', JSON.stringify({ url: 'https://old.example.com', anonKey: 'old' }))
    localStorage.setItem('beauty_auth_role_v1', JSON.stringify({ role: 'admin', staffName: '旧免密店长' }))
    localStorage.setItem(
      'beauty_salon_data_v1',
      JSON.stringify({
        config: {
          shop_name: '示例美业（存量老店）',
          admin_pin: '8888',
          staff_pin: '1234',
          services: [{ id: 'srv_1', name: '存量小气泡', price: 188, handFee: 30 }],
          card_templates: [{ id: 'tpl_1', name: '存量祛痘10次卡', type: 'times', price: 2980, totalTimes: 10, handFee: 45 }],
          staff_list: [{ id: 'st_1', name: '老板娘(店长)', role: 'admin', salesRate: 10 }]
        },
        members: [
          {
            id: 'mem_legacy_1',
            token: 'old_vip_token_123',
            member_no: 'YR1001',
            name: '存量老会员赵姐',
            phone: '10000000004',
            level: '黑金',
            balance: 8888.88,
            debt: 200,
            cards: [{ cardId: 'mc_old', name: '存量祛痘10次卡', totalTimes: 10, remainTimes: 8, totalPrice: 2980, unitPrice: 298 }]
          }
        ],
        orders: [],
        service_notes: [],
        appointments: []
      })
    )
    window.history.replaceState({}, '', '/?pair=fake&c=fake#/vip/old_vip_token_123?signOrder=ord_1')

    await initStore()
    const wrapper = mount(App)
    await flushPromises()

    // 旧缓存键与免登录 URL 已被清除，未登录严禁直接进入会员页或工作台
    expect(localStorage.getItem('beauty_cloud_cfg_v1')).toBeNull()
    expect(localStorage.getItem('beauty_auth_role_v1')).toBeNull()
    expect(window.location.hash).toBe('')
    expect(window.location.search).toBe('')
    expect(store.authStatus).toBe('anonymous')
    expect(wrapper.html()).not.toContain('存量老会员赵姐')
    expect(wrapper.html()).not.toContain('8,888.88')

    // 店长使用独立账号登录后，存量账本资产完整保留且无废弃字段
    await signInWithAccount('admin@beauty.test', 'Admin#2026')
    await flushPromises()
    expect(store.config.shop_name).toBe('示例美业（存量老店）')
    expect(store.config).not.toHaveProperty('admin_pin')
    expect(store.config).not.toHaveProperty('staff_pin')
    expect(store.members[0].name).toBe('存量老会员赵姐')
    expect(store.members[0].balance).toBe(8888.88)
    expect(store.members[0]).not.toHaveProperty('token')
  })

  it('2. 匿名态与未绑定账号页面零业务数据渲染且拦截提权', async () => {
    const wrapper = mount(App)
    await flushPromises()

    // 匿名态仅渲染登录框
    expect(wrapper.find('[data-testid="login-account"]').exists()).toBe(true)
    expect(wrapper.html()).not.toContain('陈青青')
    expect(wrapper.html()).not.toContain('林思璇')

    // 登录未绑定账号
    await wrapper.find('[data-testid="login-account"]').setValue('unlinked@beauty.test')
    await wrapper.find('[data-testid="login-password"]').setValue('Guest#2026')
    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()

    expect(wrapper.find('[data-testid="unlinked-screen"]').exists()).toBe(true)
    expect(wrapper.html()).not.toContain('陈青青')
    expect(wrapper.html()).not.toContain('4,605.60')

    expect(wrapper.find('[data-testid="btn-bootstrap-admin"]').exists()).toBe(false)
  })

  it('3. 店长页面拥有门店管理、完整手机号、全员提成与退单核对权限', async () => {
    await signInWithAccount('admin@beauty.test', 'Admin#2026')
    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.find('[data-testid="btn-open-catalog"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="btn-open-commissions"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="btn-open-bindings"]').exists()).toBe(true)

    // 切换到顾客档案，验证完整11位手机号可见
    await wrapper.find('[data-testid="nav-members"]').trigger('click')
    await flushPromises()
    expect(wrapper.html()).toContain('10000000008')
    expect(wrapper.html()).toContain('10000000009')

    // 切换到订单列表，验证所有员工提成与退单按钮可见
    await wrapper.find('[data-testid="nav-records"]').trigger('click')
    await flushPromises()
    expect(wrapper.html()).toContain('70.00')
    expect(wrapper.html()).toContain('238.40')
    expect(wrapper.find('[data-testid="btn-void-order"]').exists()).toBe(true)
  })

  it('4. 员工页面强制脱敏手机号、隐藏他人提成、屏蔽店务角色配置与余额修改及退单入口', async () => {
    await signInWithAccount('staff1@beauty.test', 'Staff1#2026')
    const wrapper = mount(App)
    await flushPromises()

    // 店长专属宫格全部不存在
    expect(wrapper.find('[data-testid="btn-open-catalog"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="btn-open-commissions"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="btn-open-bindings"]').exists()).toBe(false)

    // 顾客档案页：手机号全部掩码，绝不出现11位明文手机号
    await wrapper.find('[data-testid="nav-members"]').trigger('click')
    await flushPromises()
    expect(wrapper.html()).toContain('100****0008')
    expect(wrapper.html()).toContain('100****0009')
    expect(wrapper.html()).not.toContain('10000000008')
    expect(wrapper.html()).not.toContain('10000000009')

    // 打开顾客详情：无直拨 tel 链接，无店长资产修正框
    await wrapper.findAll('.section-card')[0].trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="admin-tel-link"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="admin-asset-box"]').exists()).toBe(false)

    // 订单页：本人(李希)提成可见，店长订单显示“提成保密”且不出现 70.00 提成，无退单按钮
    await wrapper.find('[data-testid="nav-records"]').trigger('click')
    await flushPromises()
    expect(wrapper.html()).toContain('238.40')
    expect(wrapper.html()).toContain('提成保密')
    expect(wrapper.find('[data-testid="btn-void-order"]').exists()).toBe(false)

    // 越权方法调用同样报错拦截
    await expect(saveSalonConfig({ shop_name: '越权改名' })).rejects.toThrow(/权限拒绝/)
    await expect(voidSalonOrder('ord_2')).rejects.toThrow(/权限拒绝/)
    await expect(adminAdjustMemberAssets({ memberId: 'mem_1', balance: 99999 })).rejects.toThrow(/权限拒绝/)
    await expect(
      createSalonOrder({ orderType: 'swap_card', memberId: 'mem_1', oldCardId: 'mc_101', newTemplateId: 'tpl_1' })
    ).rejects.toThrow(/权限拒绝/)

    // 验证受限员工2 (小敏：仅服务小记权限，无开单/预约入口)
    await signOutAccount()
    await signInWithAccount('staff2@beauty.test', 'Staff2#2026')
    await flushPromises()
    expect(wrapper.find('[data-testid="nav-quick-bill"]').exists()).toBe(false)
  })

  it('5. 两位顾客登录后各自只读本人允许公开资料，严禁泄漏另一位顾客、内部备注、签名图、退单快照与隐藏照片', async () => {
    // 顾客 1：陈青青
    await signInWithAccount('10000000008', 'Cust1#2026')
    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.find('[data-testid="customer-portal"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="customer-name"]').text()).toContain('陈青青')
    expect(wrapper.find('[data-testid="customer-balance"]').text()).toContain('4,605.60')
    expect(wrapper.html()).not.toContain('林思璇')
    expect(wrapper.html()).not.toContain('内部档案备注')
    expect(wrapper.html()).not.toContain('内部禁忌')

    // 切换至护理嘱咐 Tab：可见公开嘱咐与公开图，绝不可见私密内部跟进与内部隐藏图
    await wrapper.find('[data-testid="vip-tab-advice"]').trigger('click')
    await flushPromises()
    const adviceHtml = wrapper.html()
    expect(adviceHtml).toContain('陈青青公开嘱咐')
    expect(adviceHtml).toContain(encodeURIComponent('公开护理图'))
    expect(adviceHtml).not.toContain('私密内部跟进')
    expect(adviceHtml).not.toContain('内部隐藏底片')
    expect(adviceHtml).not.toContain(encodeURIComponent('内部隐藏图'))

    // 切换至消费记录 Tab：可见消费标题与已签字状态，绝不可见签名图 SVG/Base64、退单快照或订单内部备注
    await wrapper.find('[data-testid="vip-tab-bills"]').trigger('click')
    await flushPromises()
    const billsHtml = wrapper.html()
    expect(billsHtml).toContain('新祛痘疗程10次卡')
    expect(billsHtml).toContain('已当面签字')
    expect(billsHtml).not.toContain('Q60 15 100 45') // 签名笔迹特征
    expect(billsHtml).not.toContain('订单内部备注')
    expect(billsHtml).not.toContain('undo_snapshot')

    // 顾客调用任何写操作均报错拒绝
    await expect(
      createSalonOrder({ orderType: 'consume_card', memberId: 'mem_1', cardId: 'mc_101' })
    ).rejects.toThrow(/权限拒绝/)

    // 退出后切换至顾客 2：林思璇
    await signOutAccount()
    await signInWithAccount('10000000009', 'Cust2#2026')
    await flushPromises()

    expect(wrapper.find('[data-testid="customer-name"]').text()).toContain('林思璇')
    expect(wrapper.find('[data-testid="customer-balance"]').text()).toContain('1,280.00')
    expect(wrapper.html()).not.toContain('陈青青')

    await wrapper.find('[data-testid="vip-tab-advice"]').trigger('click')
    await flushPromises()
    expect(wrapper.html()).toContain('林思璇公开嘱咐')
    expect(wrapper.html()).not.toContain('林思璇私密内部跟进')
  })

  it('6. 源码静态安全扫描：确保前端与 SQL 已彻底清除旧版免登录令牌、URL 云参数与自动上传函数', () => {
    const srcFiles = [
      'src/App.vue',
      'src/utils/helpers.js',
      'src/store/salonStore.js',
      'src/components/AuthLoginScreen.vue',
      'src/components/UnlinkedAccountScreen.vue',
      'src/components/SalonAdminApp.vue',
      'src/components/MemberDetailModal.vue',
      'src/components/OrderDrawer.vue',
      'src/components/CustomerVipPortal.vue'
    ]
    for (const rel of srcFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8')
      expect(content).not.toContain('buildCustomerVipLink')
      expect(content).not.toContain('buildTeamPairLink')
      expect(content).not.toContain('encodeCloudParam')
      expect(content).not.toContain('pushAllLocalToCloud')
      expect(content).not.toContain('bootstrapFirstAdmin')
      expect(content).not.toContain('rpc_bootstrap_first_admin')
    }
    const storeContent = fs.readFileSync(path.resolve(process.cwd(), 'src/store/salonStore.js'), 'utf-8')
    expect(storeContent).not.toMatch(/onAuthStateChange\s*\(\s*async/)

    const sqlContent = fs.readFileSync(path.resolve(process.cwd(), 'supabase_init.sql'), 'utf-8')
    expect(sqlContent).not.toMatch(/create\s+policy\s+"allow_all_/i)
    expect(sqlContent).not.toMatch(/create\s+(or\s+replace\s+)?function\s+public\.rpc_bootstrap_first_admin/i)
    expect(sqlContent).toMatch(/drop\s+function\s+if\s+exists\s+public\.rpc_bootstrap_first_admin\(text\)/i)
    expect(sqlContent).toMatch(/drop\s+function\s+if\s+exists\s+public\.rpc_bootstrap_first_admin\(\)/i)
  })

  it('7. 回归验证：local_sandbox 须显式测试/沙箱模式方可启用，生产环境或未显式开启时缺失云配置强制关闭访问 (Fail-Closed)', async () => {
    // 7.1 模式判定纯函数矩阵校验
    expect(
      resolveBackendMode({ PROD: true, DEV: false, MODE: 'production', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' })
    ).toBe('unconfigured')

    // 生产构建下即使误传 VITE_ENABLE_LOCAL_SANDBOX=true，缺失云配置依然强制关闭访问
    expect(
      resolveBackendMode({
        PROD: true,
        DEV: false,
        MODE: 'production',
        VITE_ENABLE_LOCAL_SANDBOX: 'true',
        VITE_SUPABASE_URL: '',
        VITE_SUPABASE_ANON_KEY: ''
      })
    ).toBe('unconfigured')

    // 普通开发模式未显式开启沙箱且缺云配置时，同样默认关闭访问
    expect(
      resolveBackendMode({
        PROD: false,
        DEV: true,
        MODE: 'development',
        VITE_ENABLE_LOCAL_SANDBOX: 'false',
        VITE_SUPABASE_URL: '',
        VITE_SUPABASE_ANON_KEY: ''
      })
    ).toBe('unconfigured')

    // 仅显式开启 VITE_ENABLE_LOCAL_SANDBOX=true 或 MODE='sandbox'/'test' (非 PROD) 时进入 local_sandbox
    expect(
      resolveBackendMode({
        PROD: false,
        DEV: true,
        MODE: 'sandbox',
        VITE_ENABLE_LOCAL_SANDBOX: 'true',
        VITE_SUPABASE_URL: '',
        VITE_SUPABASE_ANON_KEY: ''
      })
    ).toBe('local_sandbox')

    // 7.2 页面级 Fail-Closed 验证：模拟生产环境缺失云配置启动
    await initStore(null, {
      env: {
        PROD: true,
        DEV: false,
        MODE: 'production',
        VITE_ENABLE_LOCAL_SANDBOX: 'true',
        VITE_SUPABASE_URL: '',
        VITE_SUPABASE_ANON_KEY: ''
      }
    })
    const wrapper = mount(App)
    await flushPromises()

    expect(store.backendMode).toBe('unconfigured')
    expect(store.authStatus).toBe('unconfigured')
    expect(store.members).toHaveLength(0)
    expect(store.orders).toHaveLength(0)
    expect(wrapper.find('[data-testid="unconfigured-screen"]').exists()).toBe(true)
    expect(wrapper.find('[role="alert"]').text()).toContain('云数据库尚未配置')
    expect(wrapper.find('[data-testid="login-account"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="sandbox-accounts"]').exists()).toBe(false)

    await expect(signInWithAccount('admin@beauty.test', 'Admin#2026')).rejects.toThrow(/云数据库尚未配置/)
    await expect(registerNewAccount('new@beauty.test', 'Pass#2026')).rejects.toThrow(/云数据库尚未配置/)
  })
})
