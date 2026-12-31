<template>
  <div v-if="visible && member" class="modal-mask" style="align-items: stretch;" data-testid="member-detail-modal">
    <div class="app-shell" style="width: 100%; overflow-y: auto; background: #f5f4f9;">
      <!-- 顶部返回栏（已移除免登录令牌发给顾客按钮） -->
      <div class="top-bar" style="background: linear-gradient(135deg, #a855f7, #7c3aed); border-bottom: none; color: #fff;">
        <button
          style="border: none; background: rgba(255,255,255,0.18); color: #fff; border-radius: 9px; padding: 6px 12px; font-size: 13px; font-weight: 600; cursor: pointer;"
          @click="$emit('close')"
        >
          ← 返回
        </button>
        <div style="font-size: 16px; font-weight: 700;">客户详情档案</div>
        <span style="font-size: 11.5px; opacity: 0.85;">{{ member.member_no || '' }}</span>
      </div>

      <!-- 紫粉渐变客户资产头部（员工视角下 member.phone 已在数据库层脱敏，且隐藏直拨 tel 链接防止套取完整号码） -->
      <div style="background: linear-gradient(180deg, #7c3aed 0%, #9333ea 100%); color: #fff; padding: 12px 16px 20px; border-radius: 0 0 22px 22px;">
        <div style="display: flex; align-items: center; justify-content: space-between;">
          <div style="display: flex; align-items: center; gap: 11px;">
            <div style="width: 48px; height: 48px; border-radius: 50%; background: rgba(255,255,255,0.22); display: flex; align-items: center; justify-content: center; font-size: 20px; font-weight: 800;">
              {{ member.name.slice(0, 1) }}
            </div>
            <div>
              <div style="display: flex; align-items: center; gap: 6px;">
                <span style="font-size: 18px; font-weight: 800;">{{ member.name }}</span>
                <span style="background: rgba(255,255,255,0.24); padding: 2px 8px; border-radius: 99px; font-size: 11px; font-weight: 700;">
                  👑 {{ member.level || '白银' }}
                </span>
              </div>
              <div style="font-size: 12px; opacity: 0.9; margin-top: 3px;" data-testid="detail-member-phone">
                {{ member.phone }} · 上次到店：{{ daysAgoText(member.last_visit_at) }}
              </div>
            </div>
          </div>
          <a
            v-if="isAdm"
            :href="`tel:${member.phone}`"
            data-testid="admin-tel-link"
            style="width: 38px; height: 38px; border-radius: 50%; background: rgba(255,255,255,0.22); color: #fff; display: flex; align-items: center; justify-content: center; text-decoration: none; font-size: 17px;"
            title="店长一键拨号"
          >
            📞
          </a>
        </div>

        <div style="display: grid; grid-template-columns: repeat(3, 1fr); margin-top: 16px; text-align: center; background: rgba(255,255,255,0.13); border-radius: 14px; padding: 11px 6px;">
          <div>
            <div style="font-size: 11px; opacity: 0.85;">储值余额</div>
            <div style="font-size: 17px; font-weight: 800; margin-top: 3px;">¥{{ formatMoney(member.balance) }}</div>
          </div>
          <div style="border-left: 1px solid rgba(255,255,255,0.18); border-right: 1px solid rgba(255,255,255,0.18);">
            <div style="font-size: 11px; opacity: 0.85;">疗程总余次</div>
            <div style="font-size: 17px; font-weight: 800; margin-top: 3px;">{{ totalRemainTimes }} 次</div>
          </div>
          <div>
            <div style="font-size: 11px; opacity: 0.85;">待收尾款</div>
            <div style="font-size: 17px; font-weight: 800; margin-top: 3px; color: #fde047;">¥{{ formatMoney(member.debt) }}</div>
          </div>
        </div>
      </div>

      <!-- 功能标签页（根据员工授权范围展示） -->
      <div style="padding: 12px 14px 100px;">
        <div class="pill-row" style="margin-bottom: 12px;">
          <button v-if="hasScope('can_note')" class="pill-chip" :class="{ active: subTab === 'notes' }" @click="subTab = 'notes'">
            服务小记 ({{ memberNotes.length }})
          </button>
          <button class="pill-chip" :class="{ active: subTab === 'assets' }" @click="subTab = 'assets'">
            账户卡项 ({{ activeCards.length }})
          </button>
          <button v-if="hasScope('can_bill')" class="pill-chip" :class="{ active: subTab === 'orders' }" @click="subTab = 'orders'">
            消费&签名 ({{ memberOrders.length }})
          </button>
          <button class="pill-chip" :class="{ active: subTab === 'profile' }" @click="subTab = 'profile'">
            皮肤档案/回访
          </button>
        </div>

        <!-- Tab A: 时间轴服务小记 -->
        <div v-if="subTab === 'notes' && hasScope('can_note')">
          <div v-if="addingNote" class="section-card" style="margin-top: 0; margin-bottom: 14px; border: 1.5px solid #d8b4fe;">
            <div style="font-size: 15px; font-weight: 700; margin-bottom: 10px; color: #7c3aed;">+ 新增护理服务小记</div>
            <div class="form-group">
              <label class="form-label">关联本次护理项目</label>
              <input v-model="noteForm.serviceName" class="form-input" list="srv-datalist" placeholder="例如：日本超离子清洁导入" />
              <datalist id="srv-datalist">
                <option v-for="s in store.config.services" :key="s.id" :value="s.name" />
              </datalist>
            </div>
            <div class="form-group">
              <label class="form-label">✨ 护理效果 & 居家护肤嘱咐（顾客本人登录可见）</label>
              <textarea
                v-model="noteForm.publicAdvice"
                rows="3"
                class="form-textarea"
                placeholder="例如：今日完成全脸清洁导入，回家前3天早晚敷医用面膜，严格防晒..."
              ></textarea>
            </div>
            <div class="form-group">
              <label class="form-label" style="color: #b45309;">🔒 内部私密跟进备注（仅本店可见，数据库层对顾客物理隔离）</label>
              <textarea
                v-model="noteForm.privateNote"
                rows="2"
                class="form-textarea"
                style="background: #fffbeb; border-color: #fde68a;"
                placeholder="例如：做完效果满意，已铺垫1980清洁年卡，月底重点跟进..."
              ></textarea>
            </div>
            <div class="form-group">
              <label class="form-label">📸 护理前后实拍对比照</label>
              <input type="file" accept="image/*" multiple style="font-size: 13px; margin-bottom: 8px;" @change="onPickNotePhotos" />
              <div v-if="noteForm.photos.length" style="display: flex; gap: 8px; flex-wrap: wrap;">
                <div v-for="(img, idx) in noteForm.photos" :key="idx" style="position: relative; width: 76px; height: 76px;">
                  <img :src="img" style="width: 76px; height: 76px; object-fit: cover; border-radius: 10px; border: 1px solid #e5e7eb;" />
                  <button
                    type="button"
                    style="position: absolute; top: -6px; right: -6px; width: 20px; height: 20px; border-radius: 50%; border: none; background: #ef4444; color: #fff; font-size: 12px; cursor: pointer;"
                    @click="noteForm.photos.splice(idx, 1)"
                  >
                    ×
                  </button>
                </div>
              </div>
              <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: #6b6680; margin-top: 6px;">
                <input v-model="noteForm.customerVisiblePhotos" type="checkbox" style="accent-color: #7c3aed;" />
                允许顾客本人登录后查看这组护理照片（取消勾选则为店内隐藏底片）
              </label>
            </div>
            <div style="display: flex; gap: 8px;">
              <button class="btn-ghost" style="flex: 1;" @click="addingNote = false">取消</button>
              <button class="btn-primary" style="flex: 2;" @click="submitNote">保存服务小记</button>
            </div>
          </div>

          <div v-if="memberNotes.length === 0 && !addingNote" class="section-card" style="text-align: center; color: #9ca3af; padding: 30px 14px;">
            暂无护理小记，点击下方「+ 服务小记」记录护理效果
          </div>

          <div v-if="memberNotes.length" class="timeline-list">
            <div v-for="n in memberNotes" :key="n.id" class="timeline-item">
              <div class="timeline-dot"></div>
              <div class="section-card" style="margin-top: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                  <span style="font-size: 12px; font-weight: 700; color: #7c3aed;">{{ formatDateTime(n.created_at) }}</span>
                  <span style="font-size: 12px; color: #6b6680;">管理师：{{ n.staff_name }}</span>
                </div>
                <div v-if="n.public_advice" style="font-size: 13.5px; color: #1f1b2e; line-height: 1.55; margin-bottom: 8px;">
                  {{ n.public_advice }}
                </div>
                <div
                  v-if="n.private_note"
                  style="background: #fffbeb; border: 1px dashed #fcd34d; border-radius: 9px; padding: 8px 10px; font-size: 12.5px; color: #92400e; margin-bottom: 8px; line-height: 1.5;"
                >
                  🔒 <strong>内部备注（仅本店可见）：</strong>{{ n.private_note }}
                </div>
                <div v-if="n.photos && n.photos.length" style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 8px;">
                  <div v-for="(p, i) in n.photos" :key="i" style="position: relative;">
                    <img
                      :src="p"
                      style="width: 96px; height: 96px; object-fit: cover; border-radius: 10px; border: 1px solid #ede9f5; cursor: pointer;"
                      @click="previewImage = p"
                    />
                    <span
                      v-if="!n.customer_visible_photos"
                      style="position: absolute; bottom: 4px; left: 4px; background: rgba(17,24,39,0.78); color: #fff; font-size: 10px; padding: 1px 6px; border-radius: 4px;"
                    >
                      隐藏图
                    </span>
                  </div>
                </div>
                <div style="font-size: 12px; color: #6b6680; background: #f8f5ff; display: inline-block; padding: 3px 9px; border-radius: 6px;">
                  📋 {{ n.service_name }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Tab B: 账户资产 -->
        <div v-if="subTab === 'assets'">
          <div v-if="member.debt > 0 && hasScope('can_bill')" class="section-card" style="margin-top: 0; background: #fffbeb; border-color: #fde68a; display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div style="font-size: 13px; font-weight: 700; color: #b45309;">待补齐历史尾款：¥{{ formatMoney(member.debt) }}</div>
              <div style="font-size: 11px; color: #92400e; margin-top: 2px;">顾客补款后点击右侧核销欠款</div>
            </div>
            <button class="btn-outline" style="border-color: #f59e0b; color: #b45309; background: #fff;" @click="$emit('open-order', { memberId: member.id, orderType: 'repay_debt' })">
              补交尾款
            </button>
          </div>

          <div v-if="activeCards.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 26px;">
            名下暂无可用疗程次卡
          </div>

          <div v-for="c in member.cards" :key="c.cardId" class="section-card" :style="{ opacity: c.remainTimes > 0 ? 1 : 0.55 }">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
              <div>
                <div style="font-size: 15px; font-weight: 700;">{{ c.name }}</div>
                <div style="font-size: 12px; color: #6b6680; margin-top: 3px;">
                  开卡总价 ¥{{ formatMoney(c.totalPrice) }} · 单次卡耗 ¥{{ c.unitPrice }}
                </div>
              </div>
              <span class="tag-badge" :style="{ background: c.remainTimes > 0 ? '#f3e8ff' : '#f3f4f6', color: c.remainTimes > 0 ? '#7c3aed' : '#9ca3af' }">
                剩余 {{ c.remainTimes }} / {{ c.totalTimes }} 次
              </span>
            </div>
            <div style="height: 7px; background: #f3e8ff; border-radius: 99px; margin: 10px 0; overflow: hidden;">
              <div
                :style="{
                  width: `${Math.min(100, Math.round((c.remainTimes / Math.max(1, c.totalTimes)) * 100))}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #a855f7, #ec4899)'
                }"
              ></div>
            </div>
            <div v-if="c.remainTimes > 0 && hasScope('can_bill')" style="display: flex; gap: 8px; justify-content: flex-end;">
              <button
                v-if="isAdm"
                class="btn-ghost"
                style="padding: 6px 12px; font-size: 12px;"
                @click="$emit('open-order', { memberId: member.id, orderType: 'swap_card' })"
              >
                卡换卡(店长)
              </button>
              <button
                class="btn-outline"
                style="padding: 6px 14px; font-size: 12px;"
                @click="$emit('open-order', { memberId: member.id, orderType: 'consume_card', cardId: c.cardId })"
              >
                耗卡消次
              </button>
            </div>
          </div>
        </div>

        <!-- Tab C: 消费流水与签名凭证（员工仅可见本人提成与本人单据签名） -->
        <div v-if="subTab === 'orders' && hasScope('can_bill')">
          <div v-if="memberOrders.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 26px;">
            暂无消费或耗卡记录
          </div>
          <div v-for="o in memberOrders" :key="o.id" class="section-card">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
              <div>
                <div style="font-size: 14px; font-weight: 700;" :style="{ textDecoration: o.status === '已退单' ? 'line-through' : 'none' }">
                  {{ o.title }}
                </div>
                <div style="font-size: 12px; color: #6b6680; margin-top: 3px;">
                  {{ formatDateTime(o.created_at) }} · 经手：{{ o.staff_name }}
                </div>
              </div>
              <span
                class="tag-badge"
                :style="{
                  background: o.status === '已退单' ? '#fee2e2' : o.signed ? '#dcfce7' : '#fef3c7',
                  color: o.status === '已退单' ? '#dc2626' : o.signed ? '#15803d' : '#d97706'
                }"
              >
                {{ o.status === '已退单' ? '已退单' : o.signed ? '✓ 已手写签字' : '待签字' }}
              </span>
            </div>
            <div style="font-size: 12px; color: #4b5563; margin-top: 8px;">
              业绩：¥{{ formatMoney(o.sales_amount) }} ｜ 卡耗：¥{{ formatMoney(o.card_consume_amount) }} ｜
              <span v-if="o.commission_amount !== null && o.commission_amount !== undefined">
                提成：¥{{ formatMoney(o.commission_amount) }}
              </span>
              <span v-else style="color: #9ca3af;">提成：他人保密</span>
            </div>
            <div
              v-if="o.signed && o.signature_data"
              style="margin-top: 8px; background: #faf8ff; border: 1px solid #ede9f5; border-radius: 10px; padding: 6px; display: flex; align-items: center; justify-content: space-between;"
            >
              <img :src="o.signature_data" style="height: 44px; object-fit: contain; cursor: pointer;" @click="previewImage = o.signature_data" />
              <span style="font-size: 11px; color: #6b6680;">签于 {{ formatDateTime(o.signed_at) }}</span>
            </div>
            <div
              v-else-if="o.status === '正常' && !o.signed && (isAdm || o.staff_user_id === store.authUser?.id)"
              style="margin-top: 8px; display: flex; gap: 8px; justify-content: flex-end;"
            >
              <button class="btn-outline" style="padding: 5px 12px; font-size: 12px;" @click="$emit('request-sign', o)">
                ✍️ 当面补签字
              </button>
            </div>
          </div>
        </div>

        <!-- Tab D: 皮肤档案维护（非资产字段） + 店长专属资产修正区 -->
        <div v-if="subTab === 'profile'">
          <div class="section-card" style="margin-top: 0;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid #ede9f5;">
              <div style="font-size: 13px; color: #6b6680;">
                上次回访：<strong>{{ daysAgoText(member.last_followup_at) }}</strong>
              </div>
              <button
                v-if="isAdm || hasScope('can_note') || hasScope('can_bill')"
                class="btn-outline"
                style="padding: 6px 12px; font-size: 12px;"
                @click="markFollowupDone"
              >
                ✓ 登记今日已回访
              </button>
            </div>

            <div class="form-group">
              <label class="form-label">顾客姓名</label>
              <input v-model="editForm.name" class="form-input" />
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div class="form-group">
                <label class="form-label">生日 (MM-DD)</label>
                <input v-model="editForm.birthday" class="form-input" placeholder="如 09-26" />
              </div>
              <div class="form-group">
                <label class="form-label">肤质标签（逗号分隔）</label>
                <input v-model="editForm.skinTagsText" class="form-input" placeholder="敏感肌, 痘肌" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" style="color: #dc2626;">⚠️ 过敏史 / 护理禁忌（内部可见）</label>
              <input v-model="editForm.allergy_note" class="form-input" placeholder="例如：对果酸泛红、禁用含酒精产品" />
            </div>
            <div class="form-group">
              <label class="form-label">内部档案备注（顾客不可见）</label>
              <textarea v-model="editForm.remark" rows="3" class="form-textarea"></textarea>
            </div>
            <button
              v-if="isAdm || hasScope('can_note') || hasScope('can_bill')"
              class="btn-primary"
              @click="saveNonAssetProfile"
            >
              保存皮肤档案
            </button>
          </div>

          <!-- 店长专属：手机号、等级与储值/尾款资产修正（员工物理不可见且后端 RPC 拦截） -->
          <div v-if="isAdm" class="section-card" style="border: 1.5px solid #fecaca; background: #fffafa;" data-testid="admin-asset-box">
            <div style="font-size: 14px; font-weight: 800; color: #dc2626; margin-bottom: 10px;">
              🔐 店长专属：手机号、等级与余额修正
            </div>
            <div style="display: grid; grid-template-columns: 1.3fr 1fr; gap: 10px;">
              <div class="form-group">
                <label class="form-label">完整手机号</label>
                <input v-model="adminAssetForm.phone" class="form-input" type="tel" />
              </div>
              <div class="form-group">
                <label class="form-label">会员等级</label>
                <select v-model="adminAssetForm.level" class="form-select">
                  <option value="普通">普通</option>
                  <option value="白银">白银</option>
                  <option value="黄金">黄金</option>
                  <option value="黑金">黑金</option>
                </select>
              </div>
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div class="form-group">
                <label class="form-label">储值余额 (¥)</label>
                <input v-model.number="adminAssetForm.balance" type="number" class="form-input" />
              </div>
              <div class="form-group">
                <label class="form-label">待收尾款 (¥)</label>
                <input v-model.number="adminAssetForm.debt" type="number" class="form-input" />
              </div>
            </div>
            <button class="btn-outline" style="width: 100%; border-color: #fca5a5; color: #dc2626;" @click="saveAdminAssets">
              店长确认修正资产/号码
            </button>
          </div>
        </div>
      </div>

      <!-- 底部固定快捷动作栏（按授权范围渲染） -->
      <div
        style="position: fixed; bottom: 0; left: 50%; transform: translateX(-50%); width: 100%; max-width: 480px; background: #fff; border-top: 1px solid #ede9f5; padding: 8px 12px calc(8px + env(safe-area-inset-bottom, 0px)); display: flex; gap: 8px; z-index: 50;"
      >
        <button v-if="hasScope('can_appoint')" class="btn-ghost" style="flex: 1; padding: 9px 4px; font-size: 12px;" @click="$emit('open-appoint', member)">
          📅 预约
        </button>
        <button v-if="hasScope('can_bill')" class="btn-outline" style="flex: 1; padding: 9px 4px; font-size: 12px;" @click="$emit('open-order', { memberId: member.id, orderType: 'consume_card' })">
          ✂️ 耗卡
        </button>
        <button v-if="hasScope('can_bill')" class="btn-outline" style="flex: 1; padding: 9px 4px; font-size: 12px;" @click="$emit('open-order', { memberId: member.id, orderType: 'open_card' })">
          💳 开卡
        </button>
        <button v-if="hasScope('can_note')" class="btn-primary" style="flex: 1.2; padding: 9px 4px; font-size: 12px;" @click="subTab = 'notes'; addingNote = true">
          + 服务小记
        </button>
      </div>

      <div
        v-if="previewImage"
        style="position: fixed; inset: 0; background: rgba(0,0,0,0.86); z-index: 150; display: flex; align-items: center; justify-content: center; padding: 16px;"
        @click="previewImage = ''"
      >
        <img :src="previewImage" style="max-width: 100%; max-height: 88dvh; border-radius: 12px; background: #fff;" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import {
  store,
  addServiceNote,
  updateMemberNonAssetProfile,
  adminAdjustMemberAssets,
  isAdminRole,
  hasScope,
  showToast
} from '../store/salonStore'
import { formatMoney, formatDateTime, daysAgoText, todayStr, compressImageFile } from '../utils/helpers'

const props = defineProps({
  visible: Boolean,
  memberId: String,
  autoOpenNote: Boolean
})

defineEmits(['close', 'open-order', 'open-appoint', 'request-sign'])

const isAdm = computed(() => isAdminRole())
const subTab = ref('notes')
const addingNote = ref(false)
const previewImage = ref('')

const noteForm = reactive({
  serviceName: '',
  publicAdvice: '',
  privateNote: '',
  photos: [],
  customerVisiblePhotos: true
})

const editForm = reactive({
  name: '',
  birthday: '',
  skinTagsText: '',
  allergy_note: '',
  remark: ''
})

const adminAssetForm = reactive({
  phone: '',
  level: '白银',
  balance: 0,
  debt: 0
})

const member = computed(() => store.members.find((m) => m.id === props.memberId) || null)
const activeCards = computed(() => (member.value?.cards || []).filter((c) => Number(c.remainTimes || 0) > 0))
const totalRemainTimes = computed(() => activeCards.value.reduce((s, c) => s + Number(c.remainTimes || 0), 0))
const memberOrders = computed(() => store.orders.filter((o) => o.member_id === props.memberId))
const memberNotes = computed(() => store.service_notes.filter((n) => n.member_id === props.memberId))

watch(
  () => [props.visible, props.memberId],
  ([vis]) => {
    if (vis && member.value) {
      subTab.value = hasScope('can_note') ? 'notes' : 'assets'
      addingNote.value = Boolean(props.autoOpenNote && hasScope('can_note'))
      noteForm.serviceName = store.config.services[0]?.name || '皮肤管理护理'
      noteForm.publicAdvice = ''
      noteForm.privateNote = ''
      noteForm.photos = []
      noteForm.customerVisiblePhotos = true

      editForm.name = member.value.name
      editForm.birthday = member.value.birthday || ''
      editForm.skinTagsText = (member.value.skin_tags || []).join(', ')
      editForm.allergy_note = member.value.allergy_note || ''
      editForm.remark = member.value.remark || ''

      if (isAdm.value) {
        adminAssetForm.phone = member.value.phone
        adminAssetForm.level = member.value.level || '白银'
        adminAssetForm.balance = Number(member.value.balance || 0)
        adminAssetForm.debt = Number(member.value.debt || 0)
      }
    }
  }
)

async function onPickNotePhotos(e) {
  const files = Array.from(e.target.files || [])
  for (const f of files.slice(0, 4)) {
    try {
      const compressed = await compressImageFile(f, 880, 0.72)
      noteForm.photos.push(compressed)
    } catch {
      showToast('有图片读取失败，请重试')
    }
  }
  e.target.value = ''
}

async function submitNote() {
  if (!noteForm.publicAdvice.trim() && !noteForm.privateNote.trim() && noteForm.photos.length === 0) {
    showToast('请至少填写护理记录或上传一张照片')
    return
  }
  try {
    await addServiceNote({
      memberId: member.value.id,
      serviceName: noteForm.serviceName,
      publicAdvice: noteForm.publicAdvice,
      privateNote: noteForm.privateNote,
      photos: [...noteForm.photos],
      customerVisiblePhotos: noteForm.customerVisiblePhotos
    })
    addingNote.value = false
    noteForm.publicAdvice = ''
    noteForm.privateNote = ''
    noteForm.photos = []
  } catch (err) {
    showToast(err?.message || '保存失败')
  }
}

async function saveNonAssetProfile() {
  try {
    const tags = editForm.skinTagsText
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    await updateMemberNonAssetProfile({
      memberId: member.value.id,
      name: editForm.name,
      gender: member.value.gender,
      birthday: editForm.birthday,
      skin_tags: tags,
      allergy_note: editForm.allergy_note,
      remark: editForm.remark
    })
  } catch (err) {
    showToast(err?.message || '保存失败')
  }
}

async function markFollowupDone() {
  try {
    const nextRemark = `[${todayStr()}已回访]` + (editForm.remark ? `\n${editForm.remark}` : '')
    editForm.remark = nextRemark
    const tags = editForm.skinTagsText
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    await updateMemberNonAssetProfile({
      memberId: member.value.id,
      name: editForm.name,
      gender: member.value.gender,
      birthday: editForm.birthday,
      skin_tags: tags,
      allergy_note: editForm.allergy_note,
      remark: nextRemark,
      markFollowup: true
    })
  } catch (err) {
    showToast(err?.message || '回访登记失败')
  }
}

async function saveAdminAssets() {
  try {
    await adminAdjustMemberAssets({
      memberId: member.value.id,
      phone: adminAssetForm.phone,
      level: adminAssetForm.level,
      balance: adminAssetForm.balance,
      debt: adminAssetForm.debt,
      points: member.value.points,
      cards: member.value.cards
    })
  } catch (err) {
    showToast(err?.message || '资产修正失败')
  }
}
</script>
