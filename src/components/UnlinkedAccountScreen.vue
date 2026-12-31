<template>
  <div class="app-shell" style="justify-content: center; padding: 20px 16px;" data-testid="unlinked-screen">
    <div class="section-card" style="margin-top: 0; padding: 22px 16px; text-align: center;">
      <div style="font-size: 36px; margin-bottom: 8px;">🔒</div>
      <div style="font-size: 17px; font-weight: 800; color: #1f1b2e;">账号尚未绑定角色或会员档案</div>
      <div style="font-size: 13px; color: #6b6680; margin-top: 8px; line-height: 1.6;">
        当前登录账号（{{ store.authUser?.email }}）已通过身份认证，但尚未绑定门店员工或会员顾客档案，<strong>当前无权读取或修改任何业务数据</strong>。
      </div>

      <div style="margin-top: 14px; background: #f8f5ff; border: 1px solid #e9d5ff; border-radius: 11px; padding: 10px; text-align: left;">
        <div style="font-size: 11.5px; color: #6b6680;">
          • 员工/会员：请将下方账号 UUID 发送给店长在后台完成绑定；<br />
          • 首次建店：请由控制台管理员核验身份后在数据库 SQL 编辑器显式绑定首任店长。
        </div>
        <div style="font-size: 12.5px; font-weight: 700; color: #5b21b6; word-break: break-all; margin-top: 6px;" data-testid="unlinked-uid">
          {{ store.authUser?.id }}
        </div>
      </div>

      <div v-if="store.authError" style="margin-top: 10px; background: #fef2f2; color: #dc2626; padding: 8px 10px; border-radius: 9px; font-size: 12px;">
        {{ store.authError }}
      </div>

      <div style="display: flex; flex-direction: column; gap: 9px; margin-top: 16px;">
        <button type="button" class="btn-ghost" data-testid="btn-signout" @click="signOutAccount">
          退出当前账号
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { store, signOutAccount } from '../store/salonStore'
</script>
