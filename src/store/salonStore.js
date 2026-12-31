import { reactive } from 'vue'
import { createClient } from '@supabase/supabase-js'
import { genId, todayStr, maskPhone, normalizeLoginEmail } from '../utils/helpers'

// 账本存储键：保留 v1 账本自动平滑升级至 v2（剥离共享口令、查卡令牌、动态云参数，绝不自动联网上传）
const LS_V1_DATA_KEY = 'beauty_salon_data_v1'
const LS_V2_DATA_KEY = 'beauty_salon_ledger_v2'
const LS_LOCAL_SESSION_KEY = 'beauty_local_auth_session_v2'

// 旧版遗留的动态云配置与共享口令角色缓存键（启动时强制清除）
const LEGACY_PURGE_KEYS = ['beauty_cloud_cfg_v1', 'beauty_auth_role_v1']

export const SYNTHETIC_TEST_ACCOUNTS = [
  {
    user_id: '00000000-0000-4000-a000-000000000001',
    email: 'admin@beauty.test',
    phone_login: '10000000003',
    password: 'Admin#2026',
    label: '测试店长账号'
  },
  {
    user_id: '00000000-0000-4000-a000-000000000002',
    email: 'staff1@beauty.test',
    phone_login: '10000000004',
    password: 'Staff1#2026',
    label: '测试员工1（全授权）'
  },
  {
    user_id: '00000000-0000-4000-a000-000000000003',
    email: 'staff2@beauty.test',
    phone_login: '10000000005',
    password: 'Staff2#2026',
    label: '测试员工2（仅小记）'
  },
  {
    user_id: '00000000-0000-4000-a000-000000000011',
    email: '10000000008@vip.beauty.local',
    phone_login: '10000000008',
    password: 'Cust1#2026',
    label: '测试顾客1账号'
  },
  {
    user_id: '00000000-0000-4000-a000-000000000012',
    email: '10000000009@vip.beauty.local',
    phone_login: '10000000009',
    password: 'Cust2#2026',
    label: '测试顾客2账号'
  },
  {
    user_id: '00000000-0000-4000-a000-000000000099',
    email: 'unlinked@beauty.test',
    phone_login: '10000000006',
    password: 'Guest#2026',
    label: '测试未绑定账号'
  }
]

// 演示透明 1x1 JPEG 占位（纯合成测试用，不含任何真实人物信息）
const SYNTHETIC_PHOTO_VISIBLE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#f3e8ff"/><text x="60" y="65" font-size="14" text-anchor="middle" fill="#7c3aed">公开护理图</text></svg>'
  )
const SYNTHETIC_PHOTO_HIDDEN =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#fee2e2"/><text x="60" y="65" font-size="14" text-anchor="middle" fill="#dc2626">内部隐藏图</text></svg>'
  )
const SYNTHETIC_SIGNATURE_DATA =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="70"><rect width="200" height="70" fill="#ffffff"/><path d="M20 45 Q60 15 100 45 T180 35" stroke="#111827" stroke-width="3" fill="none"/></svg>'
  )

export function createSyntheticSeedLedger() {
  const now = new Date()
  const isoDaysAgo = (d, h = 14) => {
    const dt = new Date(now.getTime() - d * 86400000)
    dt.setHours(h, 20, 0, 0)
    return dt.toISOString()
  }

  const config = {
    id: 'main',
    shop_name: '示例美业（合成测试账本）',
    shop_phone: '10000000003',
    shop_address: '测试路88号示例美学中心',
    notice: '欢迎登录示例美业会员中心，仅展示您本人授权公开的会员资料。',
    services: [
      { id: 'srv_1', name: '深层超微小气泡清洁', price: 168, handFee: 25, duration: 45, category: '清洁' },
      { id: 'srv_2', name: '日本超离子清洁水光导入', price: 298, handFee: 40, duration: 60, category: '补水' },
      { id: 'srv_3', name: '新祛痘修护清颜护理', price: 328, handFee: 45, duration: 60, category: '祛痘' },
      { id: 'srv_4', name: '舒敏屏障修护冷导', price: 268, handFee: 35, duration: 50, category: '修护' },
      { id: 'srv_5', name: '光子嫩肤紧致提亮', price: 580, handFee: 70, duration: 60, category: '抗衰' }
    ],
    card_templates: [
      { id: 'tpl_1', name: '新祛痘疗程10次卡', type: 'times', price: 2980, totalTimes: 10, handFee: 45, salesRate: 8 },
      { id: 'tpl_2', name: '超离子清洁补水12次年卡', type: 'times', price: 1980, totalTimes: 12, handFee: 30, salesRate: 8 },
      { id: 'tpl_3', name: '光子嫩肤抗衰6次疗程卡', type: 'times', price: 3280, totalTimes: 6, handFee: 70, salesRate: 10 },
      { id: 'tpl_4', name: '白银储值卡(充3000送500)', type: 'balance', price: 3000, creditAmount: 3500, salesRate: 8 }
    ],
    staff_list: [
      { id: 'st_1', name: '老板娘(店长)', role: 'admin', salesRate: 10, consumeRate: 10 },
      { id: 'st_2', name: '小敏', role: 'staff', salesRate: 8, consumeRate: 10 },
      { id: 'st_3', name: '李希', role: 'staff', salesRate: 8, consumeRate: 10 }
    ]
  }

  const user_profiles = [
    {
      user_id: '00000000-0000-4000-a000-000000000001',
      role: 'admin',
      display_name: '老板娘(店长)',
      staff_id: 'st_1',
      member_id: null,
      active: true,
      permissions: { can_bill: true, can_note: true, can_appoint: true }
    },
    {
      user_id: '00000000-0000-4000-a000-000000000002',
      role: 'staff',
      display_name: '李希',
      staff_id: 'st_3',
      member_id: null,
      active: true,
      permissions: { can_bill: true, can_note: true, can_appoint: true }
    },
    {
      user_id: '00000000-0000-4000-a000-000000000003',
      role: 'staff',
      display_name: '小敏',
      staff_id: 'st_2',
      member_id: null,
      active: true,
      permissions: { can_bill: false, can_note: true, can_appoint: false }
    },
    {
      user_id: '00000000-0000-4000-a000-000000000011',
      role: 'customer',
      display_name: '陈青青',
      staff_id: '',
      member_id: 'mem_1',
      active: true,
      permissions: { can_bill: false, can_note: false, can_appoint: false }
    },
    {
      user_id: '00000000-0000-4000-a000-000000000012',
      role: 'customer',
      display_name: '林思璇',
      staff_id: '',
      member_id: 'mem_2',
      active: true,
      permissions: { can_bill: false, can_note: false, can_appoint: false }
    }
  ]

  const members = [
    {
      id: 'mem_1',
      member_no: 'YR1001',
      name: '陈青青',
      phone: '10000000008',
      gender: '女',
      level: '黄金',
      balance: 4605.6,
      debt: 0,
      points: 460,
      birthday: '05-18',
      skin_tags: ['混合偏油', 'T区易长痘'],
      allergy_note: '内部禁忌：高浓度果酸易泛红',
      remark: '内部档案备注：陈青青偏好周六下午，预算充足可推抗衰卡',
      cards: [
        {
          cardId: 'mc_101',
          name: '新祛痘疗程10次卡',
          totalTimes: 10,
          remainTimes: 7,
          totalPrice: 2980,
          unitPrice: 298,
          handFee: 45,
          openedAt: isoDaysAgo(25)
        }
      ],
      last_visit_at: isoDaysAgo(2),
      last_followup_at: isoDaysAgo(5),
      created_at: isoDaysAgo(90)
    },
    {
      id: 'mem_2',
      member_no: 'YR1002',
      name: '林思璇',
      phone: '10000000009',
      gender: '女',
      level: '白银',
      balance: 1280,
      debt: 980,
      points: 298,
      birthday: '09-26',
      skin_tags: ['敏感肌', '两颊缺水'],
      allergy_note: '内部禁忌：禁用酒精类爽肤水',
      remark: '内部档案备注：林思璇还有980尾款下次到店收齐',
      cards: [
        {
          cardId: 'mc_201',
          name: '光子嫩肤抗衰6次疗程卡',
          totalTimes: 6,
          remainTimes: 5,
          totalPrice: 3280,
          unitPrice: 546.67,
          handFee: 70,
          openedAt: isoDaysAgo(10)
        }
      ],
      last_visit_at: isoDaysAgo(1),
      last_followup_at: isoDaysAgo(15),
      created_at: isoDaysAgo(45)
    }
  ]

  const orders = [
    {
      id: 'ord_1',
      order_no: 'YR20261228001',
      member_id: 'mem_2',
      member_name: '林思璇',
      member_phone: '10000000009',
      order_type: 'consume_card',
      title: '耗卡：光子嫩肤抗衰6次疗程卡 ×1次',
      items: [{ name: '光子嫩肤抗衰6次疗程卡(耗1次)', qty: 1, price: 546.67 }],
      sales_amount: 0,
      card_consume_amount: 546.67,
      paid_amount: 0,
      debt_delta: 0,
      pay_method: '疗程次卡扣次',
      staff_id: 'st_1',
      staff_name: '老板娘(店长)',
      staff_user_id: '00000000-0000-4000-a000-000000000001',
      commission_amount: 70,
      companion_count: 1,
      arrived: true,
      checked: true,
      status: '正常',
      need_sign: true,
      signed: true,
      signature_data: SYNTHETIC_SIGNATURE_DATA,
      signed_at: isoDaysAgo(1, 16),
      remark: '订单内部备注：店长亲自操作能量调低一档',
      undo_snapshot: { type: 'consume_card', cardId: 'mc_201', count: 1 },
      created_at: isoDaysAgo(1, 15)
    },
    {
      id: 'ord_2',
      order_no: 'YR20261227002',
      member_id: 'mem_1',
      member_name: '陈青青',
      member_phone: '10000000008',
      order_type: 'open_card',
      title: '办卡：新祛痘疗程10次卡 (10次)',
      items: [{ name: '新祛痘疗程10次卡', qty: 1, price: 2980 }],
      sales_amount: 2980,
      card_consume_amount: 0,
      paid_amount: 2980,
      debt_delta: 0,
      pay_method: '微信收款',
      staff_id: 'st_3',
      staff_name: '李希',
      staff_user_id: '00000000-0000-4000-a000-000000000002',
      commission_amount: 238.4,
      companion_count: 1,
      arrived: true,
      checked: true,
      status: '正常',
      need_sign: true,
      signed: true,
      signature_data: SYNTHETIC_SIGNATURE_DATA,
      signed_at: isoDaysAgo(2, 11),
      remark: '订单内部备注：老带新私下返赠2片面膜',
      undo_snapshot: { type: 'open_times_card', cardId: 'mc_101', debtDelta: 0, pointsAdded: 298 },
      created_at: isoDaysAgo(2, 11)
    },
    {
      id: 'ord_3',
      order_no: 'YR20261227003',
      member_id: 'mem_1',
      member_name: '陈青青',
      member_phone: '10000000008',
      order_type: 'consume_card',
      title: '耗卡：新祛痘疗程10次卡 ×1次 (余7次)',
      items: [{ name: '新祛痘疗程10次卡 (耗1次)', qty: 1, price: 298 }],
      sales_amount: 0,
      card_consume_amount: 298,
      paid_amount: 0,
      debt_delta: 0,
      pay_method: '疗程次卡扣次',
      staff_id: 'st_3',
      staff_name: '李希',
      staff_user_id: '00000000-0000-4000-a000-000000000002',
      commission_amount: 45,
      companion_count: 1,
      arrived: true,
      checked: false,
      status: '正常',
      need_sign: true,
      signed: false,
      signature_data: '',
      signed_at: null,
      remark: '订单内部备注：下巴闭口清痘',
      undo_snapshot: { type: 'consume_card', cardId: 'mc_101', count: 1 },
      created_at: isoDaysAgo(2, 12)
    }
  ]

  const service_notes = [
    {
      id: 'note_1',
      member_id: 'mem_1',
      member_name: '陈青青',
      service_name: '新祛痘修护清颜护理',
      staff_name: '李希',
      staff_user_id: '00000000-0000-4000-a000-000000000002',
      public_advice: '陈青青公开嘱咐：今晚清水洁面，24小时不化妆，连敷3天医用面膜。',
      private_note: '陈青青私密内部跟进：客户打算月底办抗衰年卡，注意保密跟进！',
      photos: [SYNTHETIC_PHOTO_VISIBLE],
      customer_visible_photos: true,
      created_at: isoDaysAgo(2, 13)
    },
    {
      id: 'note_2',
      member_id: 'mem_1',
      member_name: '陈青青',
      service_name: '皮肤检测内部存档',
      staff_name: '老板娘(店长)',
      staff_user_id: '00000000-0000-4000-a000-000000000001',
      public_advice: '复查皮肤水油平衡明显改善，继续做好日常防晒。',
      private_note: '内部隐藏底片请勿外发',
      photos: [SYNTHETIC_PHOTO_HIDDEN],
      customer_visible_photos: false,
      created_at: isoDaysAgo(1, 10)
    },
    {
      id: 'note_3',
      member_id: 'mem_2',
      member_name: '林思璇',
      service_name: '光子嫩肤 + 超离子导入',
      staff_name: '老板娘(店长)',
      staff_user_id: '00000000-0000-4000-a000-000000000001',
      public_advice: '林思璇公开嘱咐：术后前三天早晚各一片医用冷敷贴，暂停美白酸类。',
      private_note: '林思璇私密内部跟进：已铺垫1980清洁年卡，下次收980尾款！',
      photos: [SYNTHETIC_PHOTO_VISIBLE],
      customer_visible_photos: true,
      created_at: isoDaysAgo(1, 16)
    }
  ]

  const appointments = [
    {
      id: 'apt_1',
      member_id: 'mem_1',
      member_name: '陈青青',
      member_phone: '10000000008',
      service_name: '新祛痘修护清颜护理',
      staff_name: '李希',
      staff_user_id: '00000000-0000-4000-a000-000000000002',
      appoint_date: todayStr(),
      appoint_time: '14:30',
      source: '店员登记',
      status: '待到店',
      remark: '预约内部备注：准备祛痘套盒B',
      created_at: isoDaysAgo(0, 9)
    },
    {
      id: 'apt_2',
      member_id: 'mem_2',
      member_name: '林思璇',
      member_phone: '10000000009',
      service_name: '舒敏屏障修护冷导',
      staff_name: '老板娘(店长)',
      staff_user_id: '00000000-0000-4000-a000-000000000001',
      appoint_date: todayStr(),
      appoint_time: '16:00',
      source: '店员登记',
      status: '待到店',
      remark: '预约内部备注：提醒补尾款',
      created_at: isoDaysAgo(0, 10)
    }
  ]

  return { config, user_profiles, members, orders, service_notes, appointments }
}

// 净化任意旧版(v1)账本对象：移除共享口令 admin_pin/staff_pin 与会员查卡 token，保留全部现有业务资产与流水
export function sanitizeAndUpgradeRawLedger(raw) {
  const fallback = createSyntheticSeedLedger()
  const rawCfg = { ...(raw?.config || fallback.config) }
  delete rawCfg.admin_pin
  delete rawCfg.staff_pin
  delete rawCfg.mask_phone_for_staff

  const upgradedMembers = (Array.isArray(raw?.members) ? raw.members : fallback.members).map((m) => {
    const copy = { ...m }
    delete copy.token
    copy.balance = Number(copy.balance || 0)
    copy.debt = Number(copy.debt || 0)
    copy.points = Number(copy.points || 0)
    copy.cards = Array.isArray(copy.cards) ? copy.cards : []
    copy.skin_tags = Array.isArray(copy.skin_tags) ? copy.skin_tags : []
    return copy
  })

  const upgradedOrders = (Array.isArray(raw?.orders) ? raw.orders : fallback.orders).map((o) => ({
    ...o,
    sales_amount: Number(o.sales_amount || 0),
    card_consume_amount: Number(o.card_consume_amount || 0),
    paid_amount: Number(o.paid_amount || 0),
    debt_delta: Number(o.debt_delta || 0),
    commission_amount: Number(o.commission_amount || 0),
    staff_user_id:
      o.staff_user_id ||
      (o.staff_id === 'st_1'
        ? '00000000-0000-4000-a000-000000000001'
        : o.staff_id === 'st_3'
          ? '00000000-0000-4000-a000-000000000002'
          : null)
  }))

  return {
    upgradedFromV1: !!raw?.upgradedFromV1,
    config: { ...fallback.config, ...rawCfg },
    user_profiles: Array.isArray(raw?.user_profiles) && raw.user_profiles.length ? raw.user_profiles : fallback.user_profiles,
    members: upgradedMembers,
    orders: upgradedOrders,
    service_notes: Array.isArray(raw?.service_notes) ? raw.service_notes : fallback.service_notes,
    appointments: Array.isArray(raw?.appointments) ? raw.appointments : fallback.appointments
  }
}

// 本地私有原始库（仅在显式开启的 local_sandbox 模式下初始化，生产或 unconfigured 模式下保持为 null）
let localRawDb = null
let supabaseClient = null
let authSubscription
let refreshVersion = 0

export function resolveBackendMode(env = import.meta.env) {
  const url = String(env?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
  const anonKey = String(env?.VITE_SUPABASE_ANON_KEY || '').trim()
  if (url && anonKey) {
    return 'cloud'
  }
  // 生产构建 (PROD === true) 缺失云配置时一律强制关闭访问 (Fail-Closed)，严禁回退至本地沙箱
  if (env?.PROD) {
    return 'unconfigured'
  }
  // 仅在显式自动化测试 (MODE === 'test') 或显式开启沙箱开发模式 (MODE === 'sandbox' / VITE_ENABLE_LOCAL_SANDBOX === 'true') 下启用
  const explicitSandbox =
    env?.MODE === 'test' ||
    env?.MODE === 'sandbox' ||
    String(env?.VITE_ENABLE_LOCAL_SANDBOX || '').trim().toLowerCase() === 'true'
  return explicitSandbox ? 'local_sandbox' : 'unconfigured'
}

const configuredMode = resolveBackendMode(import.meta.env)

export const store = reactive({
  ready: false,
  loading: false,
  // 'cloud' | 'local_sandbox' (仅显式测试/开发模式) | 'unconfigured' (生产缺配置关闭访问)
  backendMode: configuredMode,
  authError: '',
  upgradedLegacyLedger: false,

  // 认证状态: 'anonymous' | 'unlinked' | 'authenticated'
  authStatus: 'anonymous',
  authUser: null, // { id, email }
  profile: null, // { user_id, role: 'admin'|'staff'|'customer', display_name, staff_id, member_id, active, permissions }
  toastMsg: '',

  // 店务端投影数据（顾客与未绑定账号下始终为空）
  config: {
    id: 'main',
    shop_name: '示例美业',
    shop_phone: '',
    shop_address: '',
    notice: '',
    services: [],
    card_templates: [],
    staff_list: []
  },
  members: [],
  orders: [],
  service_notes: [],
  appointments: [],
  user_profiles: [], // 仅 admin 可见

  // 顾客端只读本人投影数据（仅 customer 登录且已绑定 member_id 时填充）
  customerPortal: null
})

let toastTimer = null
export function showToast(msg, duration = 2500) {
  store.toastMsg = msg
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    store.toastMsg = ''
  }, duration)
}

function clearExposedState() {
  store.profile = null
  store.config = {
    id: 'main',
    shop_name: '示例美业',
    shop_phone: '',
    shop_address: '',
    notice: '',
    services: [],
    card_templates: [],
    staff_list: []
  }
  store.members = []
  store.orders = []
  store.service_notes = []
  store.appointments = []
  store.user_profiles = []
  store.customerPortal = null
}

function purgeLegacyInsecureStorageAndUrl() {
  try {
    for (const k of LEGACY_PURGE_KEYS) {
      localStorage.removeItem(k)
    }
    // 若地址栏带有旧版 ?pair= / ?c= / #/vip/ 令牌路径，立即清理干净，拒绝任何免登录令牌或外部云参数注入
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      let dirty = false
      if (url.searchParams.has('pair') || url.searchParams.has('c') || url.searchParams.has('signOrder')) {
        url.searchParams.delete('pair')
        url.searchParams.delete('c')
        url.searchParams.delete('signOrder')
        dirty = true
      }
      if (url.hash && url.hash.startsWith('#/vip')) {
        url.hash = ''
        dirty = true
      }
      if (dirty) {
        window.history.replaceState({}, '', url.pathname + url.search + url.hash)
      }
    }
  } catch {}
}

function loadOrMigrateLocalRawDb() {
  try {
    const v2Raw = localStorage.getItem(LS_V2_DATA_KEY)
    if (v2Raw) {
      localRawDb = sanitizeAndUpgradeRawLedger(JSON.parse(v2Raw))
      return
    }
    // 检测是否存在旧版 v1 账本，执行无损平滑升级并剥离废弃字段
    const v1Raw = localStorage.getItem(LS_V1_DATA_KEY)
    if (v1Raw) {
      const parsedV1 = JSON.parse(v1Raw)
      localRawDb = sanitizeAndUpgradeRawLedger({ ...parsedV1, upgradedFromV1: true })
      localStorage.setItem(LS_V2_DATA_KEY, JSON.stringify(localRawDb))
      localStorage.removeItem(LS_V1_DATA_KEY)
      store.upgradedLegacyLedger = true
      return
    }
  } catch {}

  localRawDb = createSyntheticSeedLedger()
  saveLocalRawDb()
}

function saveLocalRawDb() {
  try {
    localStorage.setItem(LS_V2_DATA_KEY, JSON.stringify(localRawDb))
  } catch {}
}

// ==================== 权限判定辅助 ====================

export function isAdminRole() {
  return store.authStatus === 'authenticated' && store.profile?.role === 'admin' && store.profile?.active === true
}

export function isStaffRole() {
  return store.authStatus === 'authenticated' && store.profile?.role === 'staff' && store.profile?.active === true
}

export function isCustomerRole() {
  return (
    store.authStatus === 'authenticated' &&
    store.profile?.role === 'customer' &&
    store.profile?.active === true &&
    !!store.profile?.member_id
  )
}

export function hasScope(scopeKey) {
  if (isAdminRole()) return true
  if (isStaffRole()) return Boolean(store.profile?.permissions?.[scopeKey])
  return false
}

// ==================== 本地沙箱严格对齐数据库视图的投影引擎 ====================

function projectLocalDataForCurrentSession() {
  if (!localRawDb || !store.authUser) {
    store.authStatus = 'anonymous'
    clearExposedState()
    return
  }

  const uid = store.authUser.id
  const prof = localRawDb.user_profiles.find((p) => p.user_id === uid && p.active === true)
  if (!prof || (prof.role === 'customer' && !prof.member_id)) {
    store.authStatus = 'unlinked'
    clearExposedState()
    return
  }

  store.authStatus = 'authenticated'
  store.profile = JSON.parse(JSON.stringify(prof))

  const isAdm = prof.role === 'admin'
  const isStf = prof.role === 'staff'
  const isCust = prof.role === 'customer'

  // v_salon_catalog 对齐投影
  store.config = {
    id: 'main',
    shop_name: localRawDb.config.shop_name,
    shop_phone: localRawDb.config.shop_phone,
    shop_address: localRawDb.config.shop_address,
    notice: localRawDb.config.notice,
    services: JSON.parse(JSON.stringify(localRawDb.config.services || [])),
    card_templates: isAdm || isStf ? JSON.parse(JSON.stringify(localRawDb.config.card_templates || [])) : [],
    staff_list: isAdm
      ? JSON.parse(JSON.stringify(localRawDb.config.staff_list || []))
      : (localRawDb.config.staff_list || []).map((s) => ({ id: s.id, name: s.name, role: s.role || 'staff' }))
  }

  if (isAdm || isStf) {
    store.customerPortal = null
    const canAnyStaffScope = isAdm || hasScope('can_bill') || hasScope('can_note') || hasScope('can_appoint')

    // v_staff_members：员工强制手机号掩码
    store.members = canAnyStaffScope
      ? localRawDb.members.map((m) => ({
          id: m.id,
          member_no: m.member_no,
          name: m.name,
          phone: isAdm ? m.phone : maskPhone(m.phone, true),
          gender: m.gender,
          level: m.level,
          balance: Number(m.balance || 0),
          debt: Number(m.debt || 0),
          points: Number(m.points || 0),
          birthday: m.birthday,
          skin_tags: [...(m.skin_tags || [])],
          allergy_note: m.allergy_note,
          remark: m.remark,
          cards: JSON.parse(JSON.stringify(m.cards || [])),
          last_visit_at: m.last_visit_at,
          last_followup_at: m.last_followup_at,
          created_at: m.created_at
        }))
      : []

    // v_staff_orders：员工仅能见本人订单提成与签名，他人提成与签名强制为 null，退单快照强制为 null
    store.orders =
      isAdm || hasScope('can_bill')
        ? localRawDb.orders.map((o) => {
            const isOwnOrder = o.staff_user_id === uid
            return {
              id: o.id,
              order_no: o.order_no,
              member_id: o.member_id,
              member_name: o.member_name,
              member_phone: isAdm ? o.member_phone : maskPhone(o.member_phone, true),
              order_type: o.order_type,
              title: o.title,
              items: JSON.parse(JSON.stringify(o.items || [])),
              sales_amount: Number(o.sales_amount || 0),
              card_consume_amount: Number(o.card_consume_amount || 0),
              paid_amount: Number(o.paid_amount || 0),
              debt_delta: Number(o.debt_delta || 0),
              pay_method: o.pay_method,
              staff_id: o.staff_id,
              staff_name: o.staff_name,
              staff_user_id: o.staff_user_id,
              commission_amount: isAdm || isOwnOrder ? Number(o.commission_amount || 0) : null,
              companion_count: o.companion_count,
              arrived: o.arrived,
              checked: o.checked,
              status: o.status,
              need_sign: o.need_sign,
              signed: o.signed,
              signature_data: isAdm || isOwnOrder ? o.signature_data : null,
              signed_at: o.signed_at,
              remark: o.remark,
              undo_snapshot: isAdm ? JSON.parse(JSON.stringify(o.undo_snapshot || null)) : null,
              created_at: o.created_at
            }
          })
        : []

    store.service_notes =
      isAdm || hasScope('can_note') ? JSON.parse(JSON.stringify(localRawDb.service_notes || [])) : []

    store.appointments =
      isAdm || hasScope('can_appoint')
        ? localRawDb.appointments.map((a) => ({
            ...a,
            member_phone: isAdm ? a.member_phone : maskPhone(a.member_phone, true)
          }))
        : []

    store.user_profiles = isAdm ? JSON.parse(JSON.stringify(localRawDb.user_profiles || [])) : []
    return
  }

  if (isCust) {
    store.members = []
    store.orders = []
    store.service_notes = []
    store.appointments = []
    store.user_profiles = []

    const rawMe = localRawDb.members.find((m) => m.id === prof.member_id)
    if (!rawMe) {
      store.authStatus = 'unlinked'
      clearExposedState()
      return
    }

    // 严格对齐 v_customer_me / v_customer_orders / v_customer_service_notes / v_customer_appointments
    // 物理剔除：其他顾客、remark/allergy_note/private_note 内部备注、signature_data 签名图、undo_snapshot 退单快照、隐藏照片
    store.customerPortal = {
      shop: {
        shop_name: store.config.shop_name,
        shop_phone: store.config.shop_phone,
        shop_address: store.config.shop_address,
        notice: store.config.notice,
        services: store.config.services
      },
      member: {
        id: rawMe.id,
        member_no: rawMe.member_no,
        name: rawMe.name,
        phone: maskPhone(rawMe.phone, true),
        gender: rawMe.gender,
        level: rawMe.level,
        balance: Number(rawMe.balance || 0),
        debt: Number(rawMe.debt || 0),
        points: Number(rawMe.points || 0),
        birthday: rawMe.birthday,
        skin_tags: [...(rawMe.skin_tags || [])],
        cards: JSON.parse(JSON.stringify(rawMe.cards || [])),
        last_visit_at: rawMe.last_visit_at
      },
      orders: localRawDb.orders
        .filter((o) => o.member_id === rawMe.id)
        .map((o) => ({
          id: o.id,
          order_no: o.order_no,
          member_id: o.member_id,
          order_type: o.order_type,
          title: o.title,
          items: JSON.parse(JSON.stringify(o.items || [])),
          sales_amount: Number(o.sales_amount || 0),
          card_consume_amount: Number(o.card_consume_amount || 0),
          paid_amount: Number(o.paid_amount || 0),
          debt_delta: Number(o.debt_delta || 0),
          pay_method: o.pay_method,
          staff_name: o.staff_name,
          status: o.status,
          need_sign: o.need_sign,
          signed: o.signed,
          signed_at: o.signed_at,
          created_at: o.created_at
        })),
      notes: localRawDb.service_notes
        .filter(
          (n) =>
            n.member_id === rawMe.id &&
            ((n.public_advice && n.public_advice.trim() !== '') ||
              (n.customer_visible_photos && Array.isArray(n.photos) && n.photos.length > 0))
        )
        .map((n) => ({
          id: n.id,
          member_id: n.member_id,
          service_name: n.service_name,
          staff_name: n.staff_name,
          public_advice: n.public_advice,
          photos: n.customer_visible_photos ? [...(n.photos || [])] : [],
          created_at: n.created_at
        })),
      appointments: localRawDb.appointments
        .filter((a) => a.member_id === rawMe.id)
        .map((a) => ({
          id: a.id,
          member_id: a.member_id,
          service_name: a.service_name,
          staff_name: a.staff_name,
          appoint_date: a.appoint_date,
          appoint_time: a.appoint_time,
          status: a.status,
          created_at: a.created_at
        }))
    }
  }
}

// ==================== 云端模式：仅通过安全视图与受控 RPC 交互 ====================

async function refreshCloudDataForSession(sessionUser) {
  const version = ++refreshVersion
  store.authError = ''
  if (sessionUser?.id !== store.authUser?.id) {
    store.authStatus = sessionUser ? 'unlinked' : 'anonymous'
    clearExposedState()
  }
  if (!supabaseClient || !sessionUser) {
    store.authUser = null
    store.authStatus = 'anonymous'
    clearExposedState()
    store.loading = false
    return
  }

  store.loading = true
  try {
    store.authUser = { id: sessionUser.id, email: sessionUser.email || '' }
    const { data: prof, error: profErr } = await supabaseClient.from('v_my_profile').select('*').maybeSingle()
    if (version !== refreshVersion) return
    if (profErr) throw profErr

    if (!prof || !prof.active || (prof.role === 'customer' && !prof.member_id)) {
      store.authStatus = 'unlinked'
      clearExposedState()
      return
    }

    if (store.profile?.role !== prof.role || store.profile?.member_id !== prof.member_id) {
      store.authStatus = 'unlinked'
      clearExposedState()
    }

    const { data: catalog, error: catalogError } = await supabaseClient.from('v_salon_catalog').select('*').maybeSingle()
    if (version !== refreshVersion) return
    if (catalogError) throw catalogError
    if (catalog) {
      store.config = { ...store.config, ...catalog }
    }

    if (prof.role === 'admin' || prof.role === 'staff') {
      store.customerPortal = null
      const isAdm = prof.role === 'admin'
      const [memRes, ordRes, noteRes, aptRes, upRes] = await Promise.all([
        supabaseClient.from('v_staff_members').select('*').order('created_at', { ascending: false }),
        isAdm || prof.permissions?.can_bill
          ? supabaseClient.from('v_staff_orders').select('*').order('created_at', { ascending: false })
          : Promise.resolve({ data: [] }),
        isAdm || prof.permissions?.can_note
          ? supabaseClient.from('v_staff_service_notes').select('*').order('created_at', { ascending: false })
          : Promise.resolve({ data: [] }),
        isAdm || prof.permissions?.can_appoint
          ? supabaseClient.from('v_staff_appointments').select('*').order('appoint_date', { ascending: false })
          : Promise.resolve({ data: [] }),
        isAdm
          ? supabaseClient.from('user_profiles').select('*').order('created_at', { ascending: true })
          : Promise.resolve({ data: [] })
      ])

      if (version !== refreshVersion) return
      for (const result of [memRes, ordRes, noteRes, aptRes, upRes]) {
        if (result.error) throw result.error
      }
      store.members = memRes.data || []
      store.orders = ordRes.data || []
      store.service_notes = noteRes.data || []
      store.appointments = aptRes.data || []
      store.user_profiles = upRes.data || []
    } else if (prof.role === 'customer') {
      store.members = []
      store.orders = []
      store.service_notes = []
      store.appointments = []
      store.user_profiles = []

      const [meRes, ordRes, noteRes, aptRes] = await Promise.all([
        supabaseClient.from('v_customer_me').select('*').maybeSingle(),
        supabaseClient.from('v_customer_orders').select('*').order('created_at', { ascending: false }),
        supabaseClient.from('v_customer_service_notes').select('*').order('created_at', { ascending: false }),
        supabaseClient.from('v_customer_appointments').select('*').order('appoint_date', { ascending: false })
      ])

      if (version !== refreshVersion) return
      for (const result of [meRes, ordRes, noteRes, aptRes]) {
        if (result.error) throw result.error
      }
      if (!meRes.data) {
        store.authStatus = 'unlinked'
        clearExposedState()
        return
      }

      store.customerPortal = {
        shop: {
          shop_name: store.config.shop_name,
          shop_phone: store.config.shop_phone,
          shop_address: store.config.shop_address,
          notice: store.config.notice,
          services: store.config.services || []
        },
        member: meRes.data,
        orders: ordRes.data || [],
        notes: noteRes.data || [],
        appointments: aptRes.data || []
      }
    }
    store.profile = prof
    store.authStatus = 'authenticated'
  } catch (error) {
    if (version !== refreshVersion) return
    clearExposedState()
    store.authStatus = 'unlinked'
    store.authError = '暂时无法读取账号权限，请重新登录后再试。'
    throw error
  } finally {
    if (version === refreshVersion) store.loading = false
  }
}

// ==================== 初始化与独立账号登录/退出 ====================

export async function initStore(injectedClient = null, options = {}) {
  store.ready = false
  store.authError = ''
  authSubscription?.unsubscribe()
  authSubscription = undefined
  purgeLegacyInsecureStorageAndUrl()

  const activeEnv = options?.env || import.meta.env
  const envUrl = String(activeEnv?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
  const envKey = String(activeEnv?.VITE_SUPABASE_ANON_KEY || '').trim()

  if (injectedClient) {
    supabaseClient = injectedClient
    localRawDb = null
    store.backendMode = 'cloud'
  } else {
    const resolvedMode = resolveBackendMode(activeEnv)
    store.backendMode = resolvedMode
    if (resolvedMode === 'cloud') {
      supabaseClient = createClient(envUrl, envKey)
      localRawDb = null
    } else {
      supabaseClient = null
      if (resolvedMode !== 'local_sandbox') {
        localRawDb = null
      }
    }
  }

  if (store.backendMode === 'cloud' && supabaseClient) {
    const { data } = await supabaseClient.auth.getSession()
    await refreshCloudDataForSession(data?.session?.user || null).catch(() => {})
    const client = supabaseClient
    // 注意：onAuthStateChange 回调必须保持同步非阻塞，严禁在回调内直接 await Supabase 查询以免触发 GoTrue 会话互斥锁死锁
    const registration = client.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return
      if (event === 'SIGNED_OUT' || !session?.user) {
        refreshVersion++
        store.loading = false
        store.authError = ''
        store.authUser = null
        store.authStatus = 'anonymous'
        clearExposedState()
        return
      }
      setTimeout(() => {
        if (client !== supabaseClient) return
        if (
          event === 'SIGNED_IN' &&
          session.user.id === store.authUser?.id &&
          (store.loading || store.authStatus === 'authenticated')
        ) {
          return
        }
        void refreshCloudDataForSession(session.user).catch(() => {})
      }, 0)
    })
    authSubscription = registration?.data?.subscription
  } else if (store.backendMode === 'local_sandbox') {
    loadOrMigrateLocalRawDb()
    try {
      const savedSess = localStorage.getItem(LS_LOCAL_SESSION_KEY)
      if (savedSess) {
        store.authUser = JSON.parse(savedSess)
      } else {
        store.authUser = null
      }
    } catch {
      store.authUser = null
    }
    projectLocalDataForCurrentSession()
  } else {
    // unconfigured (Fail-Closed)：彻底清空任何暴露状态并关闭访问
    refreshVersion++
    store.loading = false
    store.authUser = null
    store.authStatus = 'unconfigured'
    clearExposedState()
  }

  store.ready = true
}

export async function signInWithAccount(accountInput, passwordInput) {
  if (store.backendMode === 'unconfigured') {
    throw new Error('云数据库尚未配置，已关闭访问')
  }
  const email = normalizeLoginEmail(accountInput)
  const pwd = String(passwordInput || '')
  if (!email || !pwd) {
    throw new Error('请输入登录账号和密码')
  }

  if (store.backendMode === 'cloud' && supabaseClient) {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password: pwd })
    if (error) throw new Error(error.message || '账号或密码错误')
    await refreshCloudDataForSession(data.user)
    showToast('登录成功')
    return data.user
  }

  if (store.backendMode !== 'local_sandbox' || !localRawDb) {
    throw new Error('云数据库尚未配置，已关闭访问')
  }

  // 本地合成测试鉴权（仅显式测试/沙箱模式下可用，绝不联网）
  const matched = SYNTHETIC_TEST_ACCOUNTS.find(
    (acc) =>
      (acc.email.toLowerCase() === email || acc.phone_login === String(accountInput).trim()) &&
      acc.password === pwd
  )
  if (!matched) {
    throw new Error('账号或密码不正确')
  }
  store.authUser = { id: matched.user_id, email: matched.email }
  try {
    localStorage.setItem(LS_LOCAL_SESSION_KEY, JSON.stringify(store.authUser))
  } catch {}
  projectLocalDataForCurrentSession()
  showToast(`已登录：${matched.label}`)
  return store.authUser
}

export async function registerNewAccount(accountInput, passwordInput) {
  if (store.backendMode === 'unconfigured') {
    throw new Error('云数据库尚未配置，已关闭访问')
  }
  const email = normalizeLoginEmail(accountInput)
  const pwd = String(passwordInput || '')
  if (!email || pwd.length < 6) {
    throw new Error('请输入有效账号且密码不少于6位')
  }
  if (store.backendMode === 'cloud' && supabaseClient) {
    if (!String(accountInput).trim().includes('@')) throw new Error('请使用可收信的邮箱注册')
    const { data, error } = await supabaseClient.auth.signUp({ email, password: pwd })
    if (error) throw new Error(error.message || '注册失败')
    if (data?.session?.user) {
      await refreshCloudDataForSession(data.session.user)
      showToast('账号注册成功，请联系店长绑定角色或档案')
    } else {
      showToast('请查收验证邮件，确认后登录并联系店长绑定账号')
    }
    return data?.user
  }
  throw new Error('本地离线沙箱请直接使用预置的6组合成测试账号登录验证')
}

export function refreshVisibleSession() {
  if (store.backendMode === 'cloud' && store.authUser && !store.loading) {
    void refreshCloudDataForSession(store.authUser).catch(() => {})
  }
}

export async function signOutAccount() {
  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.auth.signOut()
    if (error) {
      showToast('退出失败，请检查网络后重试')
      return
    }
  } else {
    try {
      localStorage.removeItem(LS_LOCAL_SESSION_KEY)
    } catch {}
  }
  refreshVersion++
  store.loading = false
  store.authUser = null
  store.authStatus = 'anonymous'
  clearExposedState()
  showToast('已安全退出登录')
}

// ==================== 业务写操作（云端走受控 RPC，本地严格镜像数据库权限校验） ====================

export async function adminUpsertUserProfile(payload) {
  if (!isAdminRole()) {
    throw new Error('权限拒绝：仅店长可管理账号角色与授权范围')
  }
  if (payload.targetUserId === store.authUser.id && (payload.role !== 'admin' || payload.active === false)) {
    throw new Error('安全保护：不能降级或停用当前店长本人账号')
  }
  if (payload.role === 'customer' && !payload.memberId) {
    throw new Error('顾客账号必须关联具体会员档案')
  }

  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_admin_upsert_user_profile', {
      p_target_user_id: payload.targetUserId,
      p_role: payload.role,
      p_display_name: payload.displayName || '',
      p_staff_id: payload.staffId || '',
      p_member_id: payload.role === 'customer' ? payload.memberId : null,
      p_active: payload.active !== false,
      p_permissions: payload.permissions || { can_bill: true, can_note: true, can_appoint: true }
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('账号权限已保存')
    return
  }

  const idx = localRawDb.user_profiles.findIndex((p) => p.user_id === payload.targetUserId)
  const record = {
    user_id: payload.targetUserId,
    role: payload.role,
    display_name: payload.displayName || '',
    staff_id: payload.staffId || '',
    member_id: payload.role === 'customer' ? payload.memberId : null,
    active: payload.active !== false,
    permissions: payload.permissions || { can_bill: true, can_note: true, can_appoint: true }
  }
  if (idx >= 0) localRawDb.user_profiles[idx] = record
  else localRawDb.user_profiles.push(record)
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('账号权限已保存')
}

export async function saveSalonConfig(partial) {
  if (!isAdminRole()) {
    throw new Error('权限拒绝：仅店长可修改店务配置、护理项目与卡项套餐')
  }
  const merged = {
    shop_name: partial.shop_name ?? store.config.shop_name,
    shop_phone: partial.shop_phone ?? store.config.shop_phone,
    shop_address: partial.shop_address ?? store.config.shop_address,
    notice: partial.notice ?? store.config.notice,
    services: partial.services ?? store.config.services,
    card_templates: partial.card_templates ?? store.config.card_templates,
    staff_list: partial.staff_list ?? store.config.staff_list
  }

  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_admin_save_config', {
      p_shop_name: merged.shop_name,
      p_shop_phone: merged.shop_phone,
      p_shop_address: merged.shop_address,
      p_notice: merged.notice,
      p_services: merged.services,
      p_card_templates: merged.card_templates,
      p_staff_list: merged.staff_list
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('店铺配置已保存')
    return
  }

  Object.assign(localRawDb.config, JSON.parse(JSON.stringify(merged)))
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('店铺配置已保存')
}

export async function createNewMember(memberForm) {
  const isAdm = isAdminRole()
  if (!isAdm && !hasScope('can_bill')) {
    throw new Error('权限拒绝：当前账号无顾客建档权限')
  }
  if (!memberForm.name?.trim() || !memberForm.phone?.trim()) {
    throw new Error('请填写顾客姓名和手机号')
  }
  const legacyBal = Number(memberForm.balance || 0)
  const legacyDebt = Number(memberForm.debt || 0)
  const legacyCards = Array.isArray(memberForm.cards) ? memberForm.cards : []

  if (!isAdm && (legacyBal !== 0 || legacyDebt !== 0 || legacyCards.length > 0)) {
    throw new Error('权限拒绝：员工不能录入或修改初始储值余额、尾款或老客卡项资产，请由店长操作')
  }

  const newId = genId('mem')
  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_create_member', {
      p_id: newId,
      p_name: memberForm.name.trim(),
      p_phone: memberForm.phone.trim(),
      p_gender: memberForm.gender || '女',
      p_level: isAdm ? memberForm.level || '白银' : '普通',
      p_birthday: memberForm.birthday || '',
      p_skin_tags: memberForm.skin_tags || [],
      p_allergy_note: memberForm.allergy_note || '',
      p_remark: memberForm.remark || '',
      p_legacy_balance: isAdm ? legacyBal : 0,
      p_legacy_debt: isAdm ? legacyDebt : 0,
      p_legacy_cards: isAdm ? legacyCards : []
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast(`已建档：${memberForm.name.trim()}`)
    return store.members.find((m) => m.id === newId) || { id: newId }
  }

  const nowIso = new Date().toISOString()
  const created = {
    id: newId,
    member_no: `YR${1001 + localRawDb.members.length}`,
    name: memberForm.name.trim(),
    phone: memberForm.phone.trim(),
    gender: memberForm.gender || '女',
    level: isAdm ? memberForm.level || '白银' : '普通',
    balance: isAdm ? legacyBal : 0,
    debt: isAdm ? legacyDebt : 0,
    points: 0,
    birthday: memberForm.birthday || '',
    skin_tags: memberForm.skin_tags || [],
    allergy_note: memberForm.allergy_note || '',
    remark: memberForm.remark || '',
    cards: isAdm ? JSON.parse(JSON.stringify(legacyCards)) : [],
    last_visit_at: nowIso,
    last_followup_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  }
  localRawDb.members.unshift(created)
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast(`已建档：${created.name}`)
  return store.members.find((m) => m.id === newId)
}

export async function updateMemberNonAssetProfile(payload) {
  if (!isAdminRole() && !hasScope('can_bill') && !hasScope('can_note')) {
    throw new Error('权限拒绝：无会员档案维护权限')
  }

  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_update_member_profile', {
      p_member_id: payload.memberId,
      p_name: payload.name,
      p_gender: payload.gender || '女',
      p_birthday: payload.birthday || '',
      p_skin_tags: payload.skin_tags || [],
      p_allergy_note: payload.allergy_note || '',
      p_remark: payload.remark || '',
      p_mark_followup: Boolean(payload.markFollowup)
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('会员皮肤档案已更新')
    return
  }

  const rawMem = localRawDb.members.find((m) => m.id === payload.memberId)
  if (!rawMem) throw new Error('未找到该顾客档案')
  rawMem.name = payload.name?.trim() || rawMem.name
  rawMem.gender = payload.gender || rawMem.gender
  rawMem.birthday = payload.birthday ?? rawMem.birthday
  rawMem.skin_tags = Array.isArray(payload.skin_tags) ? [...payload.skin_tags] : rawMem.skin_tags
  rawMem.allergy_note = payload.allergy_note ?? rawMem.allergy_note
  rawMem.remark = payload.remark ?? rawMem.remark
  if (payload.markFollowup) rawMem.last_followup_at = new Date().toISOString()
  rawMem.updated_at = new Date().toISOString()
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('会员皮肤档案已更新')
}

export async function adminAdjustMemberAssets(payload) {
  if (!isAdminRole()) {
    throw new Error('权限拒绝：仅店长可直接调整客户手机号、等级或卡项余额资产')
  }
  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_admin_adjust_member_assets', {
      p_member_id: payload.memberId,
      p_phone: payload.phone,
      p_level: payload.level,
      p_balance: Number(payload.balance || 0),
      p_debt: Number(payload.debt || 0),
      p_points: Number(payload.points || 0),
      p_cards: payload.cards || []
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('会员资产与等级已调整')
    return
  }

  const rawMem = localRawDb.members.find((m) => m.id === payload.memberId)
  if (!rawMem) throw new Error('未找到该顾客档案')
  if (payload.phone?.trim()) rawMem.phone = payload.phone.trim()
  if (payload.level) rawMem.level = payload.level
  if (payload.balance !== undefined) rawMem.balance = Number(payload.balance)
  if (payload.debt !== undefined) rawMem.debt = Number(payload.debt)
  if (payload.points !== undefined) rawMem.points = Number(payload.points)
  if (Array.isArray(payload.cards)) rawMem.cards = JSON.parse(JSON.stringify(payload.cards))
  rawMem.updated_at = new Date().toISOString()
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('会员资产与等级已调整')
}

export async function createSalonOrder(payload) {
  const isAdm = isAdminRole()
  if (!isAdm && !hasScope('can_bill')) {
    throw new Error('权限拒绝：当前账号无开单收银权限')
  }

  if (store.backendMode === 'cloud' && supabaseClient) {
    const { data, error } = await supabaseClient.rpc('rpc_create_order', { p_payload: payload })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('开单成功！')
    return store.orders.find((o) => o.id === data?.id) || data
  }

  // 本地沙箱严格执行与 PostgreSQL rpc_create_order 完全一致的规则
  const rawMem = localRawDb.members.find((m) => m.id === payload.memberId)
  if (!rawMem) throw new Error('请先选择顾客')

  const staffUserId = isAdm ? payload.staffUserId || store.authUser.id : store.authUser.id
  const staffId = isAdm ? payload.staffId || store.profile.staff_id || 'st_1' : store.profile.staff_id || 'staff'
  const staffName = isAdm ? payload.staffName || store.profile.display_name : store.profile.display_name
  const staffCfg = localRawDb.config.staff_list.find((s) => s.id === staffId)
  const staffSalesRate = Number(staffCfg?.salesRate ?? 8)

  let title = ''
  let items = []
  let salesAmount = 0
  let consumeAmount = 0
  let paidAmount = Math.round(Number(payload.paidAmount || 0) * 100) / 100
  let debtDelta = 0
  let commission = 0
  let payMethod = payload.payMethod || '微信收款'
  let snapshot = null
  const nowIso = new Date().toISOString()

  if (payload.orderType === 'consume_card') {
    const count = Math.max(1, Number(payload.consumeCount || 1))
    const card = rawMem.cards.find((c) => c.cardId === payload.cardId)
    if (!card || Number(card.remainTimes || 0) < count) {
      throw new Error('该疗程次卡剩余次数不足')
    }
    card.remainTimes = Number(card.remainTimes) - count
    const unit = Number(card.unitPrice || Math.round((card.totalPrice / Math.max(1, card.totalTimes)) * 100) / 100)
    consumeAmount = Math.round(unit * count * 100) / 100
    paidAmount = 0
    payMethod = '疗程次卡扣次'
    commission =
      isAdm && payload.commissionAmount !== undefined
        ? Math.round(Number(payload.commissionAmount) * 100) / 100
        : Math.round(Number(card.handFee ?? 35) * count * 100) / 100
    title = `耗卡：${card.name} ×${count}次 (余${card.remainTimes}次)`
    items = [{ name: `${card.name} (耗${count}次)`, qty: count, price: unit }]
    snapshot = { type: 'consume_card', cardId: card.cardId, count }
  } else if (payload.orderType === 'open_card') {
    const tpl = localRawDb.config.card_templates.find((t) => t.id === payload.templateId)
    if (!tpl) throw new Error('未找到指定的标准卡项套餐')
    const price = Math.round(Number(payload.customPrice ?? tpl.price) * 100) / 100
    if (!isAdm && price !== Math.round(Number(tpl.price) * 100) / 100) {
      throw new Error('权限拒绝：员工办卡须按门店标准套餐价执行，自定义改价需店长操作')
    }
    if (paidAmount < 0 || paidAmount > price) throw new Error('实收金额不合法')
    salesAmount = price
    debtDelta = Math.max(0, Math.round((price - paidAmount) * 100) / 100)
    rawMem.debt = Math.round((rawMem.debt + debtDelta) * 100) / 100
    rawMem.points += Math.floor(paidAmount / 10)
    const rate = Number(tpl.salesRate ?? staffSalesRate) / 100
    commission =
      isAdm && payload.commissionAmount !== undefined
        ? Math.round(Number(payload.commissionAmount) * 100) / 100
        : Math.round(paidAmount * rate * 100) / 100

    if (tpl.type === 'times') {
      const totalTimes = Number(payload.customTimes ?? tpl.totalTimes ?? 10)
      if (!isAdm && totalTimes !== Number(tpl.totalTimes ?? 10)) {
        throw new Error('权限拒绝：员工不能私自修改套餐包含次数，赠送次数需店长操作')
      }
      const newCardId = genId('mc')
      rawMem.cards.unshift({
        cardId: newCardId,
        name: tpl.name,
        totalTimes,
        remainTimes: totalTimes,
        totalPrice: price,
        unitPrice: Math.round((price / Math.max(1, totalTimes)) * 100) / 100,
        handFee: Number(tpl.handFee || 35),
        openedAt: nowIso
      })
      title = `办卡：${tpl.name} (${totalTimes}次)`
      items = [{ name: tpl.name, qty: 1, price }]
      snapshot = { type: 'open_times_card', cardId: newCardId, debtDelta, pointsAdded: Math.floor(paidAmount / 10) }
    } else {
      const credit = Math.round(Number(payload.customCredit ?? tpl.creditAmount ?? price) * 100) / 100
      if (!isAdm && credit !== Math.round(Number(tpl.creditAmount ?? tpl.price) * 100) / 100) {
        throw new Error('权限拒绝：员工不能私自修改储值到账金额，赠送额度需店长操作')
      }
      rawMem.balance = Math.round((rawMem.balance + credit) * 100) / 100
      if (credit >= 5000 && ['普通', '白银'].includes(rawMem.level)) rawMem.level = '黄金'
      if (credit >= 10000) rawMem.level = '黑金'
      title = `储值：${tpl.name} (到账¥${credit})`
      items = [{ name: tpl.name, qty: 1, price }]
      snapshot = { type: 'open_balance_card', creditAdded: credit, debtDelta, pointsAdded: Math.floor(paidAmount / 10) }
    }
  } else if (payload.orderType === 'single') {
    const srv = localRawDb.config.services.find(
      (s) => s.id === payload.serviceId || s.name === payload.serviceName
    )
    if (!isAdm && !srv) throw new Error('权限拒绝：员工开单须选择门店标准护理项目')
    const price = Math.round(Number(payload.singlePrice ?? srv?.price ?? 0) * 100) / 100
    if (!isAdm && price !== Math.round(Number(srv.price) * 100) / 100) {
      throw new Error('权限拒绝：员工单次收银须按标准门市价执行，改价需店长操作')
    }
    commission =
      isAdm && payload.commissionAmount !== undefined
        ? Math.round(Number(payload.commissionAmount) * 100) / 100
        : Math.round(Number(srv?.handFee ?? price * 0.1) * 100) / 100
    const sName = srv?.name || payload.serviceName || '单次护理'
    if (payMethod === '储值卡余额扣款') {
      if (rawMem.balance < price) throw new Error('会员储值卡余额不足')
      rawMem.balance = Math.round((rawMem.balance - price) * 100) / 100
      consumeAmount = price
      paidAmount = 0
      title = `储值扣款：${sName}`
      snapshot = { type: 'single_balance', balanceDeducted: price }
    } else {
      if (paidAmount < 0 || paidAmount > price) throw new Error('实收金额不合法')
      salesAmount = price
      debtDelta = Math.max(0, Math.round((price - paidAmount) * 100) / 100)
      rawMem.debt = Math.round((rawMem.debt + debtDelta) * 100) / 100
      title = `护理收银：${sName}`
      snapshot = { type: 'single_cash', debtDelta }
    }
    items = [{ name: sName, qty: 1, price }]
  } else if (payload.orderType === 'swap_card') {
    if (!isAdm) throw new Error('权限拒绝：卡换卡资产置换需由店长操作')
    const oldCard = rawMem.cards.find((c) => c.cardId === payload.oldCardId)
    const newTpl = localRawDb.config.card_templates.find((t) => t.id === payload.newTemplateId && t.type === 'times')
    if (!oldCard || !newTpl) throw new Error('请选择有效的原次卡与新次卡套餐')
    const prevRemain = oldCard.remainTimes
    oldCard.remainTimes = 0
    const diff = Math.max(0, Math.round(Number(payload.swapDiffPrice || 0) * 100) / 100)
    debtDelta = Math.max(0, Math.round((diff - paidAmount) * 100) / 100)
    rawMem.debt = Math.round((rawMem.debt + debtDelta) * 100) / 100
    salesAmount = diff
    const totalTimes = Number(newTpl.totalTimes || 10)
    const newCardId = genId('mc')
    rawMem.cards.unshift({
      cardId: newCardId,
      name: newTpl.name,
      totalTimes,
      remainTimes: totalTimes,
      totalPrice: Number(newTpl.price),
      unitPrice: Math.round((Number(newTpl.price) / Math.max(1, totalTimes)) * 100) / 100,
      handFee: Number(newTpl.handFee || 35),
      openedAt: nowIso
    })
    commission = Math.round(Number(payload.commissionAmount ?? paidAmount * (staffSalesRate / 100)) * 100) / 100
    title = `${oldCard.name} -> ${newTpl.name}(卡换卡)`
    items = [{ name: title, qty: 1, price: Number(newTpl.price) }]
    snapshot = { type: 'swap_card', oldCardId: oldCard.cardId, oldRemain: prevRemain, newCardId, debtDelta }
  } else if (payload.orderType === 'repay_debt') {
    if (rawMem.debt <= 0 || paidAmount <= 0) throw new Error('当前顾客无待还尾款或实收金额无效')
    const repay = Math.min(rawMem.debt, paidAmount)
    rawMem.debt = Math.round((rawMem.debt - repay) * 100) / 100
    paidAmount = repay
    debtDelta = -repay
    title = `补交尾款 ¥${repay}`
    items = [{ name: '归还历史挂账/尾款', qty: 1, price: repay }]
    snapshot = { type: 'repay_debt', repaid: repay }
  } else {
    throw new Error('未知开单类型')
  }

  rawMem.last_visit_at = nowIso
  rawMem.updated_at = nowIso

  const newOrd = {
    id: genId('ord'),
    order_no: `YR${todayStr().replace(/-/g, '')}${String(localRawDb.orders.length + 1).padStart(3, '0')}`,
    member_id: rawMem.id,
    member_name: rawMem.name,
    member_phone: rawMem.phone,
    order_type: payload.orderType,
    title,
    items,
    sales_amount: salesAmount,
    card_consume_amount: consumeAmount,
    paid_amount: paidAmount,
    debt_delta: debtDelta,
    pay_method: payMethod,
    staff_id: staffId,
    staff_name: staffName,
    staff_user_id: staffUserId,
    commission_amount: commission,
    companion_count: Number(payload.companionCount || 1),
    arrived: payload.arrived !== false,
    checked: false,
    status: '正常',
    need_sign: true,
    signed: false,
    signature_data: '',
    signed_at: null,
    remark: payload.remark || '',
    undo_snapshot: snapshot,
    created_at: nowIso
  }

  localRawDb.orders.unshift(newOrd)
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('开单成功！')
  return store.orders.find((o) => o.id === newOrd.id)
}

export async function saveOrderSignature(orderId, signatureBase64) {
  const isAdm = isAdminRole()
  if (!isAdm && !hasScope('can_bill')) {
    throw new Error('权限拒绝：无订单签字存档权限')
  }
  if (!signatureBase64) throw new Error('签名不能为空')

  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_sign_order', {
      p_order_id: orderId,
      p_signature_data: signatureBase64
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('当面手写签名已存档！')
    return
  }

  const ord = localRawDb.orders.find((o) => o.id === orderId)
  if (!ord) throw new Error('未找到订单')
  if (ord.status !== '正常') throw new Error('已退单单据不可签字')
  if (!isAdm) {
    if (ord.staff_user_id !== store.authUser.id) {
      throw new Error('权限拒绝：员工仅可为本人经手的未签字单据留存当面签名')
    }
    if (ord.signed) throw new Error('已签字单据禁止员工覆盖修改')
  }
  ord.signed = true
  ord.signature_data = signatureBase64
  ord.signed_at = new Date().toISOString()
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('当面手写签名已存档！')
}

export async function voidSalonOrder(orderId) {
  if (!isAdminRole()) {
    throw new Error('权限拒绝：仅店长可执行退单与资产回退')
  }
  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_void_order', { p_order_id: orderId })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('已退单并原路退回卡资产')
    return
  }

  const ord = localRawDb.orders.find((o) => o.id === orderId)
  if (!ord || ord.status === '已退单') throw new Error('订单不存在或已退单')
  const rawMem = localRawDb.members.find((m) => m.id === ord.member_id)
  const snap = ord.undo_snapshot
  if (rawMem && snap) {
    if (snap.type === 'consume_card') {
      const c = rawMem.cards.find((x) => x.cardId === snap.cardId)
      if (c) c.remainTimes = Number(c.remainTimes || 0) + Number(snap.count || 1)
    } else if (snap.type === 'open_times_card') {
      rawMem.cards = rawMem.cards.filter((x) => x.cardId !== snap.cardId)
      rawMem.debt = Math.max(0, Math.round((rawMem.debt - Number(snap.debtDelta || 0)) * 100) / 100)
      rawMem.points = Math.max(0, rawMem.points - Number(snap.pointsAdded || 0))
    } else if (snap.type === 'open_balance_card') {
      rawMem.balance = Math.max(0, Math.round((rawMem.balance - Number(snap.creditAdded || 0)) * 100) / 100)
      rawMem.debt = Math.max(0, Math.round((rawMem.debt - Number(snap.debtDelta || 0)) * 100) / 100)
      rawMem.points = Math.max(0, rawMem.points - Number(snap.pointsAdded || 0))
    } else if (snap.type === 'single_balance') {
      rawMem.balance = Math.round((rawMem.balance + Number(snap.balanceDeducted || 0)) * 100) / 100
    } else if (snap.type === 'single_cash') {
      rawMem.debt = Math.max(0, Math.round((rawMem.debt - Number(snap.debtDelta || 0)) * 100) / 100)
    } else if (snap.type === 'swap_card') {
      const oc = rawMem.cards.find((x) => x.cardId === snap.oldCardId)
      if (oc) oc.remainTimes = snap.oldRemain
      rawMem.cards = rawMem.cards.filter((x) => x.cardId !== snap.newCardId)
      rawMem.debt = Math.max(0, Math.round((rawMem.debt - Number(snap.debtDelta || 0)) * 100) / 100)
    } else if (snap.type === 'repay_debt') {
      rawMem.debt = Math.round((rawMem.debt + Number(snap.repaid || 0)) * 100) / 100
    }
  }
  ord.status = '已退单'
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('已退单并原路退回卡资产')
}

export async function toggleOrderCheck(orderId) {
  if (!isAdminRole()) {
    throw new Error('权限拒绝：仅店长可执行财务核对盖章')
  }
  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_toggle_order_check', { p_order_id: orderId })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('核对状态已更新')
    return
  }

  const ord = localRawDb.orders.find((o) => o.id === orderId)
  if (!ord) throw new Error('未找到订单')
  ord.checked = !ord.checked
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast(ord.checked ? '已加盖「已核对」章' : '已取消核对标记')
}

export async function addServiceNote(notePayload) {
  if (!isAdminRole() && !hasScope('can_note')) {
    throw new Error('权限拒绝：当前账号无编写服务小记权限')
  }
  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_add_service_note', {
      p_member_id: notePayload.memberId,
      p_service_name: notePayload.serviceName || '皮肤管理护理',
      p_public_advice: notePayload.publicAdvice || '',
      p_private_note: notePayload.privateNote || '',
      p_photos: notePayload.photos || [],
      p_customer_visible_photos: notePayload.customerVisiblePhotos !== false
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('服务小记已保存')
    return
  }

  const rawMem = localRawDb.members.find((m) => m.id === notePayload.memberId)
  if (!rawMem) throw new Error('未找到指定顾客')
  localRawDb.service_notes.unshift({
    id: genId('note'),
    member_id: rawMem.id,
    member_name: rawMem.name,
    service_name: notePayload.serviceName || '皮肤管理护理',
    staff_name: store.profile.display_name,
    staff_user_id: store.authUser.id,
    public_advice: notePayload.publicAdvice || '',
    private_note: notePayload.privateNote || '',
    photos: [...(notePayload.photos || [])],
    customer_visible_photos: notePayload.customerVisiblePhotos !== false,
    created_at: new Date().toISOString()
  })
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('服务小记已保存')
}

export async function createAppointment(aptPayload) {
  if (!isAdminRole() && !hasScope('can_appoint')) {
    throw new Error('权限拒绝：当前账号无预约管理权限')
  }
  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_create_appointment', {
      p_member_id: aptPayload.memberId || '',
      p_member_name: aptPayload.memberName || '',
      p_member_phone: aptPayload.memberPhone || '',
      p_service_name: aptPayload.serviceName || '皮肤管理护理',
      p_staff_name: aptPayload.staffName || '不指定',
      p_appoint_date: aptPayload.appointDate || todayStr(),
      p_appoint_time: aptPayload.appointTime || '14:00',
      p_remark: aptPayload.remark || ''
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast('预约已登记')
    return
  }

  let name = (aptPayload.memberName || '').trim()
  let phone = (aptPayload.memberPhone || '').trim()
  if (aptPayload.memberId) {
    const rawMem = localRawDb.members.find((m) => m.id === aptPayload.memberId)
    if (rawMem) {
      name = rawMem.name
      phone = rawMem.phone
    }
  }
  if (!name || !phone) throw new Error('预约顾客姓名与电话不能为空')

  localRawDb.appointments.unshift({
    id: genId('apt'),
    member_id: aptPayload.memberId || '',
    member_name: name,
    member_phone: phone,
    service_name: aptPayload.serviceName || '皮肤管理护理',
    staff_name: aptPayload.staffName || '不指定',
    staff_user_id: store.authUser.id,
    appoint_date: aptPayload.appointDate || todayStr(),
    appoint_time: aptPayload.appointTime || '14:00',
    source: '店员登记',
    status: '待到店',
    remark: aptPayload.remark || '',
    created_at: new Date().toISOString()
  })
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('预约已登记')
}

export async function updateAppointmentStatus(aptId, status) {
  if (!isAdminRole() && !hasScope('can_appoint')) {
    throw new Error('权限拒绝：当前账号无预约状态变更权限')
  }
  if (store.backendMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.rpc('rpc_update_appointment_status', {
      p_appoint_id: aptId,
      p_status: status
    })
    if (error) throw new Error(error.message)
    await refreshCloudDataForSession(store.authUser)
    showToast(`预约已更新为：${status}`)
    return
  }

  const apt = localRawDb.appointments.find((a) => a.id === aptId)
  if (!apt) throw new Error('未找到预约记录')
  apt.status = status
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast(`预约已更新为：${status}`)
}

// 店长专属：导入旧版或已有 JSON 备份账本（自动清洗废弃的共享口令和查卡 token，绝不自动向云端上传）
export function adminImportLegacyJsonToLocal(rawJsonObj) {
  if (!isAdminRole()) {
    throw new Error('权限拒绝：仅店长可导入升级历史账本备份')
  }
  if (!rawJsonObj || !Array.isArray(rawJsonObj.members)) {
    throw new Error('备份文件格式无效')
  }
  const upgraded = sanitizeAndUpgradeRawLedger({
    ...rawJsonObj,
    user_profiles: localRawDb.user_profiles
  })
  localRawDb = upgraded
  saveLocalRawDb()
  projectLocalDataForCurrentSession()
  showToast('账本备份已平滑升级导入（已自动清理旧版口令与令牌字段）', 3200)
}
