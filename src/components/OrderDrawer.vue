<template>
  <div v-if="visible" class="modal-mask" @click.self="$emit('close')">
    <div class="modal-sheet">
      <div class="modal-head">
        <div style="font-size: 16px; font-weight: 700;">
          {{ createdOrder ? '开单已完成 · 店内确认' : '开单收银 / 耗卡消次' }}
        </div>
        <button class="btn-ghost" style="padding: 5px 11px;" @click="closeAll">关闭</button>
      </div>

      <!-- 开单完成后的店内当面手写签名 / 记服务小记面板（已移除免登录远程查卡签字链接） -->
      <div v-if="createdOrder" class="modal-body">
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 14px; padding: 14px; text-align: center; margin-bottom: 14px;">
          <div style="font-size: 16px; font-weight: 800; color: #15803d;">✓ 已成功记账并更新卡项</div>
          <div style="font-size: 13px; color: #166534; margin-top: 5px;">
            {{ createdOrder.member_name }} · {{ createdOrder.title }}
          </div>
          <div style="font-size: 12px; color: #4b5563; margin-top: 4px;">
            业绩 ¥{{ formatMoney(createdOrder.sales_amount) }} ｜ 卡耗 ¥{{ formatMoney(createdOrder.card_consume_amount) }}
            <span v-if="createdOrder.commission_amount !== null && createdOrder.commission_amount !== undefined">
              ｜ 本单提成 ¥{{ formatMoney(createdOrder.commission_amount) }}
            </span>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 10px;">
          <button class="btn-primary" @click="$emit('request-sign', createdOrder); closeAll()">
            ✍️ 立即递手机让顾客当面手写签名
          </button>
          <button
            v-if="hasScope('can_note')"
            class="btn-outline"
            style="padding: 12px; font-size: 14px;"
            @click="$emit('request-note', createdOrder.member_id); closeAll()"
          >
            📸 顺便拍对比照记一条「服务小记」
          </button>
          <button class="btn-ghost" style="padding: 11px;" @click="closeAll">
            返回工作台
          </button>
        </div>
      </div>

      <!-- 开单表单主体 -->
      <div v-else class="modal-body">
        <div class="pill-row" style="margin-bottom: 14px;">
          <button
            v-for="t in availableOrderTypes"
            :key="t.key"
            class="pill-chip"
            :class="{ active: form.orderType === t.key }"
            @click="switchType(t.key)"
          >
            {{ t.label }}
          </button>
        </div>

        <!-- 选择顾客 -->
        <div class="form-group">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px;">
            <label class="form-label" style="margin: 0;">选择顾客 *</label>
            <button
              type="button"
              style="border: none; background: none; color: #7c3aed; font-size: 12px; font-weight: 700; cursor: pointer;"
              @click="quickNewMember = !quickNewMember"
            >
              {{ quickNewMember ? '返回选已有顾客' : '+ 当场建新客档案' }}
            </button>
          </div>

          <div v-if="quickNewMember" style="background: #faf5ff; padding: 10px; border-radius: 12px; border: 1px solid #e9d5ff;">
            <div style="display: grid; grid-template-columns: 1fr 1.2fr; gap: 8px; margin-bottom: 8px;">
              <input v-model="newMemName" class="form-input" placeholder="顾客姓名 *" />
              <input v-model="newMemPhone" class="form-input" type="tel" placeholder="11位手机号 *" />
            </div>
            <button type="button" class="btn-outline" style="width: 100%;" @click="createQuickMember">
              保存并选中该新顾客（0初始余额）
            </button>
          </div>

          <div v-else>
            <input
              v-model="memberKeyword"
              class="form-input"
              placeholder="搜姓名或手机号后4位..."
              style="margin-bottom: 6px;"
            />
            <select v-model="form.memberId" class="form-select" @change="onMemberChange">
              <option value="">-- 请点击选择顾客 --</option>
              <option v-for="m in filteredMembers" :key="m.id" :value="m.id">
                {{ m.name }} ({{ m.phone }})｜余¥{{ m.balance }}｜卡{{ activeCardsOf(m).length }}张{{ m.debt > 0 ? `｜欠¥${m.debt}` : '' }}
              </option>
            </select>
          </div>
        </div>

        <!-- 1. 耗卡消次 -->
        <template v-if="form.orderType === 'consume_card'">
          <div class="form-group">
            <label class="form-label">选择顾客名下疗程次卡 *</label>
            <div v-if="selectedMember && activeCardsOf(selectedMember).length === 0" style="padding: 10px; border-radius: 10px; background: #fff7ed; color: #c2410c; font-size: 13px;">
              该顾客名下暂无可用次卡，请切换到「办卡/储值」或「单次收银」。
            </div>
            <select v-else v-model="form.cardId" class="form-select" @change="recalcCommission">
              <option value="">-- 请选择要扣减的次卡 --</option>
              <option v-for="c in activeCardsOf(selectedMember)" :key="c.cardId" :value="c.cardId">
                {{ c.name }}（剩余 {{ c.remainTimes }}/{{ c.totalTimes }} 次 · 单次卡耗 ¥{{ c.unitPrice }}）
              </option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">本次扣减次数</label>
            <div style="display: flex; align-items: center; gap: 10px;">
              <button type="button" class="btn-ghost" @click="form.consumeCount = Math.max(1, form.consumeCount - 1); recalcCommission()">-</button>
              <input v-model.number="form.consumeCount" type="number" min="1" class="form-input" style="text-align: center; width: 90px;" @input="recalcCommission" />
              <button type="button" class="btn-ghost" @click="form.consumeCount += 1; recalcCommission()">+</button>
            </div>
          </div>
        </template>

        <!-- 2. 办卡 / 储值充值（员工锁定标准套餐价与次数/额度，仅店长可改价赠送） -->
        <template v-if="form.orderType === 'open_card'">
          <div class="form-group">
            <label class="form-label">选择办理卡项套餐 *</label>
            <select v-model="form.templateId" class="form-select" @change="onTemplateChange">
              <option value="">-- 请选择次卡或储值卡 --</option>
              <option v-for="t in store.config.card_templates" :key="t.id" :value="t.id">
                [{{ t.type === 'times' ? '疗程次卡' : '储值卡' }}] {{ t.name }} — ¥{{ t.price }}
              </option>
            </select>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">套餐总价 (¥) <span v-if="!isAdm" style="font-size:11px;color:#9ca3af;">(店长可改)</span></label>
              <input v-model.number="form.customPrice" type="number" class="form-input" :disabled="!isAdm" @input="onCustomPriceChange" />
            </div>
            <div class="form-group">
              <label class="form-label">今日实收 (¥)</label>
              <input v-model.number="form.paidAmount" type="number" class="form-input" @input="recalcCommission" />
            </div>
          </div>
          <div v-if="selectedTemplate && selectedTemplate.type === 'times'" class="form-group">
            <label class="form-label">包含总次数 <span v-if="!isAdm" style="font-size:11px;color:#9ca3af;">(标准固定)</span></label>
            <input v-model.number="form.customTimes" type="number" class="form-input" :disabled="!isAdm" />
          </div>
          <div v-if="selectedTemplate && selectedTemplate.type === 'balance'" class="form-group">
            <label class="form-label">实际到账总额 (¥) <span v-if="!isAdm" style="font-size:11px;color:#9ca3af;">(标准固定)</span></label>
            <input v-model.number="form.customCredit" type="number" class="form-input" :disabled="!isAdm" />
          </div>
        </template>

        <!-- 3. 单次项目收银 / 扣储值卡 -->
        <template v-if="form.orderType === 'single'">
          <div class="form-group">
            <label class="form-label">选择护理项目 *</label>
            <select v-model="selectedServiceId" class="form-select" @change="onServiceChange">
              <option value="">-- 请选择护理项目 --</option>
              <option v-for="s in store.config.services" :key="s.id" :value="s.id">
                {{ s.name }} — ¥{{ s.price }}
              </option>
            </select>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">项目金额 (¥)</label>
              <input
                v-model.number="form.singlePrice"
                type="number"
                class="form-input"
                :disabled="!isAdm"
                @input="form.paidAmount = form.singlePrice; recalcCommission()"
              />
            </div>
            <div class="form-group">
              <label class="form-label">结算方式</label>
              <select v-model="form.payMethod" class="form-select" @change="recalcCommission">
                <option value="储值卡余额扣款">储值卡余额扣款 (余¥{{ selectedMember?.balance || 0 }})</option>
                <option value="微信收款">微信收款</option>
                <option value="支付宝">支付宝</option>
                <option value="抖音/美团验券">抖音/美团团购验券</option>
                <option value="现金/刷卡">现金/刷卡</option>
              </select>
            </div>
          </div>
          <div v-if="form.payMethod !== '储值卡余额扣款'" class="form-group">
            <label class="form-label">本次实收金额 (¥)</label>
            <input v-model.number="form.paidAmount" type="number" class="form-input" />
          </div>
        </template>

        <!-- 4. 卡换卡（仅店长可用） -->
        <template v-if="form.orderType === 'swap_card' && isAdm">
          <div class="form-group">
            <label class="form-label">要置换作废的原次卡 *</label>
            <select v-model="form.oldCardId" class="form-select">
              <option value="">-- 选择顾客原次卡 --</option>
              <option v-for="c in activeCardsOf(selectedMember)" :key="c.cardId" :value="c.cardId">
                {{ c.name }} (余 {{ c.remainTimes }} 次)
              </option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">置换升级后的新疗程次卡 *</label>
            <select v-model="form.newTemplateId" class="form-select">
              <option value="">-- 选择新疗程次卡 --</option>
              <option v-for="t in store.config.card_templates.filter((x) => x.type === 'times')" :key="t.id" :value="t.id">
                {{ t.name }} ({{ t.totalTimes }}次 · 原价¥{{ t.price }})
              </option>
            </select>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">需补升级差价 (¥)</label>
              <input v-model.number="form.swapDiffPrice" type="number" class="form-input" @input="form.paidAmount = form.swapDiffPrice; recalcCommission()" />
            </div>
            <div class="form-group">
              <label class="form-label">今日实收差价 (¥)</label>
              <input v-model.number="form.paidAmount" type="number" class="form-input" />
            </div>
          </div>
        </template>

        <!-- 5. 补交尾款 -->
        <template v-if="form.orderType === 'repay_debt'">
          <div style="background: #fffbeb; border: 1px solid #fde68a; padding: 10px 12px; border-radius: 10px; font-size: 13px; color: #b45309; margin-bottom: 12px;">
            当前顾客待还尾款总额：<strong>¥{{ formatMoney(selectedMember?.debt || 0) }}</strong>
          </div>
          <div class="form-group">
            <label class="form-label">本次补交金额 (¥)</label>
            <input v-model.number="form.paidAmount" type="number" class="form-input" />
          </div>
        </template>

        <div v-if="['open_card', 'swap_card', 'repay_debt'].includes(form.orderType)" class="form-group">
          <label class="form-label">收款渠道</label>
          <select v-model="form.payMethod" class="form-select">
            <option value="微信收款">微信收款</option>
            <option value="支付宝">支付宝</option>
            <option value="抖音/美团验券">抖音/美团验券</option>
            <option value="银行卡/现金">银行卡/现金</option>
          </select>
        </div>

        <!-- 服务美容师 & 提成（员工强制绑定本人且按标准自动核算，不可篡改他人身份或自定义提成） -->
        <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 10px;">
          <div class="form-group">
            <label class="form-label">经手美容师</label>
            <select v-if="isAdm" v-model="form.staffId" class="form-select" @change="recalcCommission">
              <option v-for="st in store.config.staff_list" :key="st.id" :value="st.id">
                {{ st.name }}
              </option>
            </select>
            <input v-else :value="store.profile?.display_name || '当前员工'" class="form-input" disabled />
          </div>
          <div class="form-group">
            <label class="form-label">本单提成/手工 (¥)</label>
            <input v-model.number="form.commissionAmount" type="number" class="form-input" :disabled="!isAdm" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">内部订单备注（选填，顾客不可见）</label>
          <input v-model="form.remark" class="form-input" placeholder="如：团购券尾号、护理特殊说明..." />
        </div>

        <div v-if="errText" style="background: #fef2f2; color: #dc2626; padding: 8px 10px; border-radius: 9px; font-size: 12px; margin-bottom: 10px;">
          {{ errText }}
        </div>

        <button class="btn-primary" style="margin-top: 6px;" @click="submitOrder">
          确认提交开单
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import { store, createSalonOrder, createNewMember, isAdminRole, hasScope, showToast } from '../store/salonStore'
import { formatMoney } from '../utils/helpers'

const props = defineProps({
  visible: Boolean,
  presetMemberId: { type: String, default: '' },
  presetOrderType: { type: String, default: 'consume_card' },
  presetCardId: { type: String, default: '' }
})

const emit = defineEmits(['close', 'request-sign', 'request-note'])

const isAdm = computed(() => isAdminRole())

const availableOrderTypes = computed(() => {
  const base = [
    { key: 'consume_card', label: '耗卡消次' },
    { key: 'open_card', label: '办卡/储值' },
    { key: 'single', label: '单次收银' },
    { key: 'repay_debt', label: '补交尾款' }
  ]
  if (isAdm.value) {
    base.splice(3, 0, { key: 'swap_card', label: '卡换卡(店长)' })
  }
  return base
})

const memberKeyword = ref('')
const quickNewMember = ref(false)
const newMemName = ref('')
const newMemPhone = ref('')
const selectedServiceId = ref('')
const createdOrder = ref(null)
const errText = ref('')

const form = reactive({
  orderType: 'consume_card',
  memberId: '',
  cardId: '',
  consumeCount: 1,
  templateId: '',
  customPrice: 0,
  customTimes: 10,
  customCredit: 0,
  serviceId: '',
  serviceName: '',
  singlePrice: 0,
  payMethod: '微信收款',
  paidAmount: 0,
  oldCardId: '',
  newTemplateId: '',
  swapDiffPrice: 0,
  staffId: 'st_1',
  commissionAmount: 0,
  remark: ''
})

const filteredMembers = computed(() => {
  const kw = memberKeyword.value.trim().toLowerCase()
  if (!kw) return store.members
  return store.members.filter(
    (m) => m.name.toLowerCase().includes(kw) || (m.phone && m.phone.includes(kw))
  )
})

const selectedMember = computed(() => store.members.find((m) => m.id === form.memberId) || null)
const selectedTemplate = computed(() => store.config.card_templates.find((t) => t.id === form.templateId) || null)

function activeCardsOf(member) {
  if (!member || !Array.isArray(member.cards)) return []
  return member.cards.filter((c) => Number(c.remainTimes || 0) > 0)
}

watch(
  () => props.visible,
  (val) => {
    if (val) {
      createdOrder.value = null
      quickNewMember.value = false
      memberKeyword.value = ''
      errText.value = ''
      const targetType = !isAdm.value && props.presetOrderType === 'swap_card' ? 'consume_card' : props.presetOrderType || 'consume_card'
      form.orderType = targetType
      form.memberId = props.presetMemberId || (store.members[0]?.id || '')
      form.consumeCount = 1
      form.remark = ''
      form.staffId = store.profile?.staff_id || store.config.staff_list[0]?.id || 'st_1'
      onMemberChange()
      if (props.presetCardId) form.cardId = props.presetCardId
      if (targetType === 'open_card' && store.config.card_templates.length) {
        form.templateId = store.config.card_templates[0].id
        onTemplateChange()
      } else if (targetType === 'single' && store.config.services.length) {
        selectedServiceId.value = store.config.services[0].id
        onServiceChange()
      }
      recalcCommission()
    }
  }
)

function switchType(key) {
  errText.value = ''
  form.orderType = key
  if (key === 'open_card' && !form.templateId && store.config.card_templates.length) {
    form.templateId = store.config.card_templates[0].id
    onTemplateChange()
  } else if (key === 'single' && !selectedServiceId.value && store.config.services.length) {
    selectedServiceId.value = store.config.services[0].id
    onServiceChange()
  } else if (key === 'repay_debt') {
    form.paidAmount = Number(selectedMember.value?.debt || 0)
  }
  onMemberChange()
  recalcCommission()
}

function onMemberChange() {
  const cards = activeCardsOf(selectedMember.value)
  form.cardId = cards[0]?.cardId || ''
  form.oldCardId = cards[0]?.cardId || ''
  if (form.orderType === 'single' && Number(selectedMember.value?.balance || 0) >= form.singlePrice && form.singlePrice > 0) {
    form.payMethod = '储值卡余额扣款'
  }
  if (form.orderType === 'repay_debt') {
    form.paidAmount = Number(selectedMember.value?.debt || 0)
  }
  recalcCommission()
}

function onTemplateChange() {
  const tpl = selectedTemplate.value
  if (!tpl) return
  form.customPrice = Number(tpl.price || 0)
  form.paidAmount = Number(tpl.price || 0)
  form.customTimes = Number(tpl.totalTimes || 10)
  form.customCredit = Number(tpl.creditAmount || tpl.price || 0)
  form.payMethod = '微信收款'
  recalcCommission()
}

function onCustomPriceChange() {
  form.paidAmount = form.customPrice
  recalcCommission()
}

function onServiceChange() {
  const s = store.config.services.find((x) => x.id === selectedServiceId.value)
  if (!s) return
  form.serviceId = s.id
  form.serviceName = s.name
  form.singlePrice = Number(s.price || 0)
  form.paidAmount = Number(s.price || 0)
  form.payMethod = Number(selectedMember.value?.balance || 0) >= s.price ? '储值卡余额扣款' : '微信收款'
  recalcCommission()
}

function recalcCommission() {
  const st = store.config.staff_list.find((x) => x.id === form.staffId)
  const salesRate = Number(st?.salesRate ?? 8) / 100
  if (form.orderType === 'consume_card') {
    const card = activeCardsOf(selectedMember.value).find((c) => c.cardId === form.cardId)
    form.commissionAmount = Math.round(Number(card?.handFee ?? 35) * Math.max(1, Number(form.consumeCount || 1)) * 100) / 100
  } else if (form.orderType === 'open_card') {
    const tpl = selectedTemplate.value
    const r = tpl?.salesRate ? Number(tpl.salesRate) / 100 : salesRate
    form.commissionAmount = Math.round(Number(form.paidAmount || 0) * r * 100) / 100
  } else if (form.orderType === 'single') {
    const s = store.config.services.find((x) => x.id === selectedServiceId.value)
    form.commissionAmount = Number(s?.handFee ?? Math.round(Number(form.singlePrice || 0) * 0.1))
  } else if (form.orderType === 'swap_card') {
    form.commissionAmount = Math.round(Number(form.paidAmount || 0) * salesRate * 100) / 100
  } else {
    form.commissionAmount = 0
  }
}

async function createQuickMember() {
  errText.value = ''
  try {
    const m = await createNewMember({
      name: newMemName.value,
      phone: newMemPhone.value
    })
    if (m) {
      form.memberId = m.id
      quickNewMember.value = false
      newMemName.value = ''
      newMemPhone.value = ''
      onMemberChange()
    }
  } catch (err) {
    errText.value = err?.message || '建档失败'
  }
}

async function submitOrder() {
  errText.value = ''
  try {
    const st = store.config.staff_list.find((x) => x.id === form.staffId)
    const payload = {
      ...form,
      staffName: isAdm.value ? st?.name || store.profile?.display_name : store.profile?.display_name
    }
    if (!isAdm.value) {
      delete payload.commissionAmount
    }
    const ord = await createSalonOrder(payload)
    if (ord) createdOrder.value = ord
  } catch (err) {
    errText.value = err?.message || '开单失败'
    showToast(errText.value)
  }
}

function closeAll() {
  createdOrder.value = null
  emit('close')
}
</script>
