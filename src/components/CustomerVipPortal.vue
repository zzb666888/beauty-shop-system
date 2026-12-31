<template>
  <div class="app-shell" style="background: #f6f5fa;" data-testid="customer-portal">
    <!-- 顶部品牌与退出栏 -->
    <header class="top-bar">
      <div class="top-title">
        <span>✨ {{ portal?.shop?.shop_name || '示例美业' }} · 会员中心</span>
      </div>
      <div style="display: flex; align-items: center; gap: 6px;">
        <a
          v-if="portal?.shop?.shop_phone"
          :href="`tel:${portal.shop.shop_phone}`"
          style="font-size: 11.5px; font-weight: 700; color: #7c3aed; text-decoration: none; background: #faf5ff; padding: 4px 9px; border-radius: 99px; border: 1px solid #e9d5ff;"
        >
          📞 联系门店
        </a>
        <button
          type="button"
          data-testid="customer-signout"
          class="btn-ghost"
          style="padding: 4px 9px; font-size: 11.5px;"
          @click="signOutAccount"
        >
          退出
        </button>
      </div>
    </header>

    <main v-if="!portal" class="page-body" style="text-align: center; padding-top: 70px;">
      <div class="section-card" style="padding: 28px 18px;">
        <div style="font-size: 15px; font-weight: 700;">暂未获取到会员档案</div>
      </div>
    </main>

    <main v-else class="page-body" style="padding-bottom: 36px;">
      <!-- 尊享紫金电子会员卡（只读本人公开资产） -->
      <div
        class="hero-stat-card"
        style="background: linear-gradient(135deg, #4c1d95 0%, #7c3aed 52%, #db2777 100%); padding: 18px;"
      >
        <div style="display: flex; justify-content: space-between; align-items: flex-start;">
          <div>
            <div style="font-size: 12px; opacity: 0.85; letter-spacing: 1px;">{{ portal.shop.shop_name }} · 只读会员卡</div>
            <div style="font-size: 20px; font-weight: 800; margin-top: 4px;" data-testid="customer-name">
              {{ portal.member.name }}
              <span style="font-size: 12px; background: rgba(255,255,255,0.22); padding: 2px 9px; border-radius: 99px; vertical-align: middle;">
                👑 {{ portal.member.level || '尊享' }}会员
              </span>
            </div>
            <div style="font-size: 12px; opacity: 0.85; margin-top: 3px;">{{ portal.member.phone }}</div>
          </div>
          <div style="font-size: 11px; opacity: 0.8;">NO. {{ portal.member.member_no || 'VIP' }}</div>
        </div>

        <div class="stat-sub-grid" style="margin-top: 14px; border-top: 1px solid rgba(255,255,255,0.2);">
          <div>
            <div class="stat-sub-num" data-testid="customer-balance">¥{{ formatMoney(portal.member.balance) }}</div>
            <div class="stat-sub-txt">储值卡余额</div>
          </div>
          <div>
            <div class="stat-sub-num" data-testid="customer-remain">{{ totalRemainTimes }} 次</div>
            <div class="stat-sub-txt">疗程剩余总次数</div>
          </div>
          <div>
            <div class="stat-sub-num">{{ portal.member.points || 0 }}</div>
            <div class="stat-sub-txt">美丽积分</div>
          </div>
        </div>
      </div>

      <div
        v-if="portal.member.debt > 0"
        style="margin-top: 10px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 11px; padding: 8px 12px; font-size: 12px; color: #b45309;"
      >
        温馨提示：您当前有待结清尾款 ¥{{ formatMoney(portal.member.debt) }}，详询门店顾问。
      </div>

      <!-- 门店公告 -->
      <div v-if="portal.shop.notice" style="margin-top: 10px; background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 12px; padding: 9px 12px; font-size: 12px; color: #5b21b6; line-height: 1.5;">
        📢 {{ portal.shop.notice }}
      </div>

      <!-- 顾客端 4 大只读模块导航 -->
      <div class="pill-row" style="margin-top: 14px; margin-bottom: 10px;">
        <button class="pill-chip" :class="{ active: vipTab === 'cards' }" data-testid="vip-tab-cards" @click="vipTab = 'cards'">
          我的疗程卡 ({{ activeCards.length }})
        </button>
        <button class="pill-chip" :class="{ active: vipTab === 'advice' }" data-testid="vip-tab-advice" @click="vipTab = 'advice'">
          ✨ 护理嘱咐 ({{ portal.notes.length }})
        </button>
        <button class="pill-chip" :class="{ active: vipTab === 'bills' }" data-testid="vip-tab-bills" @click="vipTab = 'bills'">
          消费记录 ({{ portal.orders.length }})
        </button>
        <button class="pill-chip" :class="{ active: vipTab === 'appoints' }" data-testid="vip-tab-appoints" @click="vipTab = 'appoints'">
          预约记录 ({{ portal.appointments.length }})
        </button>
      </div>

      <!-- 1. 我的疗程次卡余次进度（只读） -->
      <div v-if="vipTab === 'cards'">
        <div v-if="portal.member.cards.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 30px;">
          您名下暂未办理疗程次卡
        </div>
        <div v-for="c in portal.member.cards" :key="c.cardId" class="section-card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div style="font-size: 15px; font-weight: 700;">🎫 {{ c.name }}</div>
            <span class="tag-badge" :style="{ background: c.remainTimes > 0 ? '#f3e8ff' : '#f3f4f6', color: c.remainTimes > 0 ? '#7c3aed' : '#9ca3af' }">
              剩余 {{ c.remainTimes }} / {{ c.totalTimes }} 次
            </span>
          </div>
          <div style="height: 8px; background: #f3e8ff; border-radius: 99px; margin: 11px 0 8px; overflow: hidden;">
            <div
              :style="{
                width: `${Math.min(100, Math.round((c.remainTimes / Math.max(1, c.totalTimes)) * 100))}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #a855f7, #ec4899)'
              }"
            ></div>
          </div>
          <div style="font-size: 12px; color: #6b6680;">
            已护理 {{ Math.max(0, c.totalTimes - c.remainTimes) }} 次
          </div>
        </div>
      </div>

      <!-- 2. 居家修护嘱咐与授权公开照片（只读；不含内部备注与隐藏照片） -->
      <div v-if="vipTab === 'advice'" data-testid="customer-advice-list">
        <div v-if="portal.notes.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 30px;">
          暂无居家护肤嘱咐记录
        </div>
        <div v-if="portal.notes.length" class="timeline-list" style="margin-top: 8px;">
          <div v-for="n in portal.notes" :key="n.id" class="timeline-item">
            <div class="timeline-dot"></div>
            <div class="section-card" style="margin-top: 0;">
              <div style="display: flex; justify-content: space-between; font-size: 12px; color: #7c3aed; font-weight: 700; margin-bottom: 6px;">
                <span>{{ formatDateTime(n.created_at) }}</span>
                <span style="color: #6b6680; font-weight: 500;">管理师：{{ n.staff_name }}</span>
              </div>
              <div v-if="n.public_advice" style="font-size: 13.5px; line-height: 1.6; color: #1f1b2e; margin-bottom: 8px;">
                {{ n.public_advice }}
              </div>
              <div v-if="n.photos && n.photos.length" style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;">
                <img
                  v-for="(p, idx) in n.photos"
                  :key="idx"
                  :src="p"
                  data-testid="customer-visible-photo"
                  style="width: 92px; height: 92px; object-fit: cover; border-radius: 10px; border: 1px solid #ede9f5;"
                  @click="previewImg = p"
                />
              </div>
              <div style="font-size: 11.5px; color: #6b6680; background: #faf5ff; display: inline-block; padding: 2px 8px; border-radius: 6px;">
                项目：{{ n.service_name }}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 3. 消费与耗卡明细（只读；仅展示签字状态与时间，不暴露签名原图、退单快照与内部备注） -->
      <div v-if="vipTab === 'bills'" data-testid="customer-orders-list">
        <div v-if="portal.orders.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 30px;">
          暂无消费与耗卡明细
        </div>
        <div v-for="o in portal.orders" :key="o.id" class="section-card">
          <div style="display: flex; justify-content: space-between; align-items: flex-start;">
            <div>
              <div style="font-size: 14px; font-weight: 700;" :style="{ textDecoration: o.status === '已退单' ? 'line-through' : 'none' }">
                {{ o.title }}
              </div>
              <div style="font-size: 12px; color: #6b6680; margin-top: 3px;">
                {{ formatDateTime(o.created_at) }} · 服务：{{ o.staff_name }}
              </div>
            </div>
            <span class="tag-badge" :style="{ background: o.status === '已退单' ? '#fee2e2' : o.signed ? '#dcfce7' : '#fef3c7', color: o.status === '已退单' ? '#dc2626' : o.signed ? '#15803d' : '#b45309' }">
              {{ o.status === '已退单' ? '已退单' : o.signed ? '✓ 已当面签字' : '待到店签字' }}
            </span>
          </div>
          <div style="font-size: 12px; color: #6b6680; margin-top: 6px;">
            实付：¥{{ formatMoney(o.paid_amount) }} ｜ 耗卡折算：¥{{ formatMoney(o.card_consume_amount) }}
            <span v-if="o.signed && o.signed_at">｜ 签字时间：{{ formatDateTime(o.signed_at) }}</span>
          </div>
        </div>
      </div>

      <!-- 4. 本人预约记录（只读） -->
      <div v-if="vipTab === 'appoints'" data-testid="customer-appoints-list">
        <div style="background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 11px; padding: 10px 12px; font-size: 12px; color: #5b21b6; margin-bottom: 10px;">
          如需新增或调整预约时段，请点击右上角「📞 联系门店」由顾问为您安排床位。
        </div>
        <div v-if="portal.appointments.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 28px;">
          暂无预约记录
        </div>
        <div v-for="a in portal.appointments" :key="a.id" class="section-card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div style="font-size: 14px; font-weight: 700; color: #7c3aed;">{{ a.appoint_date }} {{ a.appoint_time }}</div>
              <div style="font-size: 12.5px; color: #4b5563; margin-top: 3px;">{{ a.service_name }} · {{ a.staff_name }}</div>
            </div>
            <span class="tag-badge" :style="{ background: a.status === '待到店' ? '#dcfce7' : '#f3f4f6', color: a.status === '待到店' ? '#15803d' : '#6b7280' }">
              {{ a.status }}
            </span>
          </div>
        </div>
      </div>

      <div style="text-align: center; font-size: 11px; color: #9ca3af; margin-top: 22px;">
        {{ portal.shop.shop_name }} · {{ portal.shop.shop_address }}
      </div>
    </main>

    <div
      v-if="previewImg"
      style="position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 160; display: flex; align-items: center; justify-content: center; padding: 16px;"
      @click="previewImg = ''"
    >
      <img :src="previewImg" style="max-width: 100%; max-height: 88dvh; background: #fff; border-radius: 12px;" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { store, signOutAccount } from '../store/salonStore'
import { formatMoney, formatDateTime } from '../utils/helpers'

const vipTab = ref('cards')
const previewImg = ref('')

const portal = computed(() => store.customerPortal)
const activeCards = computed(() => (portal.value?.member?.cards || []).filter((c) => Number(c.remainTimes || 0) > 0))
const totalRemainTimes = computed(() => activeCards.value.reduce((s, c) => s + Number(c.remainTimes || 0), 0))
</script>
