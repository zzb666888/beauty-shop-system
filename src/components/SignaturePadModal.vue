<template>
  <div v-if="visible && order" class="sign-fullscreen">
    <!-- 顶部单据摘要栏 -->
    <div style="padding: 12px 14px; border-bottom: 1px solid #ede9f5; display: flex; align-items: center; justify-content: space-between; background: #fff;">
      <div style="min-width: 0; flex: 1;">
        <div style="font-size: 15px; font-weight: 700; color: #1f1b2e; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
          客户确认签字 · {{ order.member_name }}
        </div>
        <div style="font-size: 12px; color: #7c3aed; font-weight: 600; margin-top: 2px;">
          {{ order.title }}
          <span v-if="order.paid_amount > 0">｜实付 ¥{{ formatMoney(order.paid_amount) }}</span>
          <span v-else-if="order.card_consume_amount > 0">｜耗卡折算 ¥{{ formatMoney(order.card_consume_amount) }}</span>
        </div>
      </div>
      <button class="btn-ghost" style="padding: 6px 12px; flex-shrink: 0;" @click="$emit('close')">
        返回
      </button>
    </div>

    <!-- 手写画布区（兼容 iPhone/Android Retina 高清屏与横竖握持） -->
    <div ref="wrapRef" class="sign-canvas-wrap">
      <div class="sign-watermark">
        请在此区域手写签名确认<br />
        <span style="font-size: 13px; font-weight: 500;">{{ shopName }} · 电子消卡凭证</span>
      </div>
      <canvas ref="canvasRef" style="width: 100%; height: 100%; display: block; touch-action: none;"></canvas>
    </div>

    <!-- 权益须知勾选 + 底部确认栏（视频图 6 同款） -->
    <div style="padding: 8px 14px 12px; background: #fff; border-top: 1px solid #ede9f5;">
      <label style="display: flex; align-items: flex-start; gap: 8px; font-size: 12px; color: #4b5563; margin-bottom: 10px; cursor: pointer;">
        <input v-model="agreed" type="checkbox" style="margin-top: 2px; accent-color: #7c3aed; width: 16px; height: 16px;" />
        <span>
          本人已确认上述护理服务及卡项扣减/变更明细无误，已阅读并同意
          <strong style="color: #7c3aed;" @click.prevent="showTerms = !showTerms">《护理与卡项权益须知》</strong>
        </span>
      </label>

      <div v-if="showTerms" style="background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 10px; padding: 8px 10px; font-size: 11px; color: #6b6680; margin-bottom: 10px; line-height: 1.5;">
        1. 疗程次卡及储值卡消费以每次护理后系统扣减记录及本人签字为准；<br />
        2. 护理后请遵照皮肤管理师居家修护嘱咐做好补水与防晒；<br />
        3. 您可随时通过专属会员链接在本人手机查看实时余额、剩余次数及历史签名原件。
      </div>

      <div style="display: grid; grid-template-columns: 1fr 2fr; gap: 10px;">
        <button class="btn-ghost" style="padding: 12px;" @click="clearCanvas">
          清除重写
        </button>
        <button class="btn-primary" style="padding: 12px;" @click="confirmSignature">
          确认签名存档
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'
import SignaturePad from 'signature_pad'
import { formatMoney } from '../utils/helpers'
import { showToast } from '../store/salonStore'

const props = defineProps({
  visible: Boolean,
  order: Object,
  shopName: {
    type: String,
    default: '示例美业'
  }
})

const emit = defineEmits(['close', 'signed'])

const wrapRef = ref(null)
const canvasRef = ref(null)
const agreed = ref(true)
const showTerms = ref(false)
let padInstance = null

function initPad() {
  if (!canvasRef.value || !wrapRef.value) return
  const canvas = canvasRef.value
  const rect = wrapRef.value.getBoundingClientRect()
  const ratio = Math.max(window.devicePixelRatio || 1, 1)
  canvas.width = Math.floor(rect.width * ratio)
  canvas.height = Math.floor(rect.height * ratio)
  const ctx = canvas.getContext('2d')
  ctx.scale(ratio, ratio)

  if (padInstance) {
    padInstance.off()
  }
  padInstance = new SignaturePad(canvas, {
    minWidth: 1.6,
    maxWidth: 3.8,
    penColor: '#111827',
    backgroundColor: 'rgba(255,255,255,0)'
  })
}

function handleResize() {
  if (props.visible) {
    initPad()
  }
}

watch(
  () => props.visible,
  async (val) => {
    if (val) {
      agreed.value = true
      showTerms.value = false
      await nextTick()
      setTimeout(initPad, 60)
      window.addEventListener('resize', handleResize)
    } else {
      window.removeEventListener('resize', handleResize)
      if (padInstance) {
        padInstance.off()
        padInstance = null
      }
    }
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
  if (padInstance) padInstance.off()
})

function clearCanvas() {
  if (padInstance) padInstance.clear()
}

function confirmSignature() {
  if (!agreed.value) {
    showToast('请先勾选同意《护理与卡项权益须知》')
    return
  }
  if (!padInstance || padInstance.isEmpty()) {
    showToast('请先在空白处手写签名')
    return
  }
  // 导出带白底的轻量 PNG，保证在任何深浅背景下清晰可查
  const srcCanvas = canvasRef.value
  const exportCanvas = document.createElement('canvas')
  const maxW = 640
  const scale = Math.min(1, maxW / srcCanvas.width)
  exportCanvas.width = Math.round(srcCanvas.width * scale)
  exportCanvas.height = Math.round(srcCanvas.height * scale)
  const ectx = exportCanvas.getContext('2d')
  ectx.fillStyle = '#ffffff'
  ectx.fillRect(0, 0, exportCanvas.width, exportCanvas.height)
  ectx.drawImage(srcCanvas, 0, 0, exportCanvas.width, exportCanvas.height)
  const dataUrl = exportCanvas.toDataURL('image/jpeg', 0.8)
  emit('signed', dataUrl)
}
</script>
