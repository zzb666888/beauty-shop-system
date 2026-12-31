<template>
  <div>
    <div v-if="store.toastMsg" class="toast-pill">{{ store.toastMsg }}</div>

    <div v-if="!store.ready" style="padding: 80px 20px; text-align: center; color: #6b6680;">
      正在启动示例美业...
    </div>

    <!-- 0. 生产环境或未显式开启测试沙箱时缺失云配置：强制关闭访问 (Fail-Closed) -->
    <div
      v-else-if="store.backendMode === 'unconfigured'"
      class="app-shell"
      style="justify-content: center; padding: 20px 16px;"
      data-testid="unconfigured-screen"
    >
      <div class="section-card" style="margin-top: 0; padding: 24px 18px; text-align: center;">
        <div style="font-size: 34px; margin-bottom: 8px;">⛔</div>
        <div style="font-size: 17px; font-weight: 800; color: #1f1b2e;">服务尚未完成配置，已关闭访问</div>
        <p role="alert" style="font-size: 13px; color: #6b6680; margin-top: 8px; line-height: 1.6; margin-bottom: 0;">
          云数据库尚未配置，请联系门店管理员完成环境变量配置后再访问。
        </p>
      </div>
    </div>

    <!-- 1. 未登录匿名态：仅展示登录/注册界面，无任何业务数据或免登录查卡路由 -->
    <AuthLoginScreen v-else-if="store.authStatus === 'anonymous'" />

    <!-- 2. 已登录但尚未被绑定角色或会员档案：严禁访问任何业务数据 -->
    <UnlinkedAccountScreen v-else-if="store.authStatus === 'unlinked'" />

    <!-- 3. 已绑定顾客账号：进入本人只读会员中心 -->
    <CustomerVipPortal v-else-if="isCustomerRole()" />

    <!-- 4. 已绑定店长或授权员工账号：进入分级权限店务工作台 -->
    <SalonAdminApp v-else />
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted } from 'vue'
import { store, initStore, isCustomerRole, refreshVisibleSession } from './store/salonStore'
import AuthLoginScreen from './components/AuthLoginScreen.vue'
import UnlinkedAccountScreen from './components/UnlinkedAccountScreen.vue'
import CustomerVipPortal from './components/CustomerVipPortal.vue'
import SalonAdminApp from './components/SalonAdminApp.vue'

onMounted(async () => {
  if (!store.ready) {
    await initStore()
  }
  window.addEventListener('focus', refreshVisibleSession)
})

onBeforeUnmount(() => window.removeEventListener('focus', refreshVisibleSession))
</script>
