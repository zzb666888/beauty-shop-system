<template>
  <div class="app-shell" style="justify-content: center; padding: 20px 16px;">
    <div class="hero-stat-card" style="text-align: center; padding: 24px 18px; margin-bottom: 14px;">
      <div style="font-size: 22px; font-weight: 800; letter-spacing: 0.5px;">示例美业</div>
      <div style="font-size: 12.5px; opacity: 0.9; margin-top: 6px;">
        独立账号安全登录 · 店务与会员中心
      </div>
    </div>

    <div class="section-card" style="margin-top: 0; padding: 18px 16px;">
      <div style="display: grid; grid-template-columns: 1fr 1fr; background: #f3f0fa; padding: 3px; border-radius: 10px; margin-bottom: 14px;">
        <button
          type="button"
          data-testid="tab-signin"
          style="border: none; padding: 8px; border-radius: 8px; font-size: 14px; font-weight: 700; cursor: pointer;"
          :style="{ background: mode === 'signin' ? '#fff' : 'transparent', color: mode === 'signin' ? '#7c3aed' : '#6b6680' }"
          @click="mode = 'signin'; errMsg = ''"
        >
          账号登录
        </button>
        <button
          type="button"
          data-testid="tab-signup"
          style="border: none; padding: 8px; border-radius: 8px; font-size: 14px; font-weight: 700; cursor: pointer;"
          :style="{ background: mode === 'signup' ? '#fff' : 'transparent', color: mode === 'signup' ? '#7c3aed' : '#6b6680' }"
          @click="mode = 'signup'; errMsg = ''"
        >
          新账号注册
        </button>
      </div>

      <form @submit.prevent="onSubmit">
        <div class="form-group">
          <label class="form-label">登录邮箱</label>
          <input
            v-model="account"
            data-testid="login-account"
            class="form-input"
             autocomplete="username"
            placeholder="输入邮箱"
          />
        </div>
        <div class="form-group">
          <label class="form-label">登录密码</label>
          <input
            v-model="password"
            data-testid="login-password"
            type="password"
            class="form-input"
            autocomplete="current-password"
            placeholder="输入独立账号密码"
          />
        </div>

        <div
          v-if="errMsg"
          data-testid="login-error"
          style="background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; border-radius: 10px; padding: 9px 11px; font-size: 12.5px; margin-bottom: 12px;"
        >
          {{ errMsg }}
        </div>

        <button type="submit" data-testid="login-submit" class="btn-primary" :disabled="submitting">
          {{ submitting ? '验证中...' : mode === 'signin' ? '安全登录' : '注册账号' }}
        </button>
      </form>

      <div style="font-size: 11.5px; color: #9ca3af; margin-top: 12px; line-height: 1.55;">
        • 店长、美容师员工及会员顾客均使用各自独立账号密码登录；<br />
        • 新注册账号须由店长绑定对应员工权限或会员档案后方可查看数据。
      </div>
    </div>

    <!-- 仅在纯本地离线沙箱测试模式下展示合成测试账号一键填入栏（生产云模式下绝不渲染） -->
    <div
      v-if="store.backendMode === 'local_sandbox'"
      data-testid="sandbox-accounts"
      class="section-card"
      style="background: #faf5ff; border-color: #e9d5ff;"
    >
      <div style="font-size: 12.5px; font-weight: 700; color: #6d28d9; margin-bottom: 8px;">
        🧪 本地离线沙箱 · 合成测试账号快捷切换（零外网连接）
      </div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 7px;">
        <button
          v-for="acc in SYNTHETIC_TEST_ACCOUNTS"
          :key="acc.user_id"
          type="button"
          class="btn-outline"
          style="padding: 7px 8px; font-size: 11.5px; justify-content: flex-start;"
          @click="quickFillAndLogin(acc)"
        >
          {{ acc.label }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { store, signInWithAccount, registerNewAccount, SYNTHETIC_TEST_ACCOUNTS } from '../store/salonStore'

const mode = ref('signin')
const account = ref('')
const password = ref('')
const submitting = ref(false)
const errMsg = ref('')

async function onSubmit() {
  errMsg.value = ''
  submitting.value = true
  try {
    if (mode.value === 'signin') {
      await signInWithAccount(account.value, password.value)
    } else {
      await registerNewAccount(account.value, password.value)
    }
  } catch (err) {
    errMsg.value = err?.message || '登录失败'
  } finally {
    submitting.value = false
  }
}

async function quickFillAndLogin(acc) {
  mode.value = 'signin'
  account.value = acc.email
  password.value = acc.password
  await onSubmit()
}
</script>
