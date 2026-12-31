<template>
  <div class="app-shell" data-testid="salon-admin-app">
    <!-- 顶部状态导航栏（独立账号身份展示 + 退出按钮，已移除共享口令切换与动态云参数入口） -->
    <header class="top-bar">
      <div class="top-title">
        <span
          style="width: 9px; height: 9px; border-radius: 50%; display: inline-block;"
          :style="{ background: store.backendMode === 'cloud' ? '#10b981' : '#7c3aed' }"
        ></span>
        <span>{{ store.config.shop_name }}</span>
      </div>
      <div style="display: flex; align-items: center; gap: 6px;">
        <span
          data-testid="current-role-badge"
          style="border: 1px solid #ede9f5; background: #faf5ff; color: #7c3aed; border-radius: 99px; padding: 4px 10px; font-size: 11px; font-weight: 700;"
        >
          {{ store.profile?.display_name }} · {{ isAdm ? '店长' : '员工' }}
        </span>
        <button
          type="button"
          data-testid="btn-logout"
          style="border: 1px solid #ede9f5; background: #fff; color: #4b5563; border-radius: 99px; padding: 4px 9px; font-size: 11px; font-weight: 600; cursor: pointer;"
          @click="signOutAccount"
        >
          退出
        </button>
      </div>
    </header>

    <!-- ==================== TAB 1: 店务助手工作台 ==================== -->
    <main v-if="activeTab === 'home'" class="page-body">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
        <div style="font-size: 13px; color: #6b6680; font-weight: 600;">
          {{ isAdm ? '全店经营数据看板' : '我的个人工作看板' }}
        </div>
        <div style="display: inline-flex; background: #e9e4f5; border-radius: 99px; padding: 2px;">
          <button
            v-for="r in timeRanges"
            :key="r.key"
            style="border: none; padding: 4px 11px; border-radius: 99px; font-size: 12px; font-weight: 600; cursor: pointer;"
            :style="{
              background: dashRange === r.key ? '#fff' : 'transparent',
              color: dashRange === r.key ? '#7c3aed' : '#6b6680'
            }"
            @click="dashRange = r.key"
          >
            {{ r.label }}
          </button>
        </div>
      </div>

      <!-- 紫粉渐变业绩 & 卡耗大卡片（员工仅汇总本人经手业绩与本人提成，绝不展示全店他人提成） -->
      <div class="hero-stat-card">
        <div class="stat-main-grid">
          <div>
            <div class="stat-label">{{ isAdm ? `全店销售业绩 (${rangeLabel})` : `我的经手业绩 (${rangeLabel})` }}</div>
            <div class="stat-value">¥{{ formatMoney(isAdm ? dashStats.sales : dashStats.mySales) }}</div>
          </div>
          <div>
            <div class="stat-label">{{ isAdm ? `全店耗卡金额 (${rangeLabel})` : `我的经手卡耗 (${rangeLabel})` }}</div>
            <div class="stat-value">¥{{ formatMoney(isAdm ? dashStats.consume : dashStats.myConsume) }}</div>
          </div>
        </div>
        <div class="stat-sub-grid">
          <div style="cursor: pointer;" @click="activeTab = 'members'">
            <div class="stat-sub-num">{{ store.members.length }}</div>
            <div class="stat-sub-txt">会员档案</div>
          </div>
          <div v-if="hasScope('can_appoint')" style="cursor: pointer;" @click="activeTab = 'records'; recordSubTab = 'appointments'">
            <div class="stat-sub-num">{{ todayPendingAppointments.length }}</div>
            <div class="stat-sub-txt">今日待约</div>
          </div>
          <div v-else>
            <div class="stat-sub-num">--</div>
            <div class="stat-sub-txt">无预约权限</div>
          </div>
          <div>
            <div class="stat-sub-num" data-testid="hero-my-commission">
              ¥{{ formatMoney(isAdm ? dashStats.totalCommission : dashStats.myCommission) }}
            </div>
            <div class="stat-sub-txt">{{ isAdm ? '全员提成汇总' : '我的提成' }}</div>
          </div>
        </div>
      </div>

      <!-- 常用功能（按授权范围启用） -->
      <section class="section-card">
        <div class="section-header">
          <div class="section-title">常用功能</div>
          <span style="font-size: 11px; color: #9ca3af;">
            {{ isAdm ? '店长全权限' : currentScopeSummary }}
          </span>
        </div>
        <div class="icon-grid-4">
          <button v-if="hasScope('can_bill')" class="grid-btn" @click="openOrderWith({ orderType: 'consume_card' })">
            <div class="grid-icon-box" style="background: #f3e8ff; color: #7c3aed;">
              <Scissors :size="22" />
            </div>
            <span class="grid-label">耗卡消次</span>
          </button>
          <button v-if="hasScope('can_bill')" class="grid-btn" @click="openOrderWith({ orderType: 'open_card' })">
            <div class="grid-icon-box" style="background: #fce7f3; color: #db2777;">
              <CreditCard :size="22" />
            </div>
            <span class="grid-label">办卡储值</span>
          </button>
          <button v-if="hasScope('can_bill')" class="grid-btn" @click="jumpUnsignedOrders">
            <div class="grid-icon-box" style="background: #fef3c7; color: #d97706;">
              <PenTool :size="22" />
              <span v-if="unsignedOrderCount > 0" class="grid-badge">{{ unsignedOrderCount }}</span>
            </div>
            <span class="grid-label">待签字单</span>
          </button>
          <button v-if="hasScope('can_note')" class="grid-btn" @click="openQuickNotePicker">
            <div class="grid-icon-box" style="background: #dcfce7; color: #16a34a;">
              <Camera :size="22" />
            </div>
            <span class="grid-label">服务小记</span>
          </button>
        </div>
      </section>

      <!-- 店务管理宫格（店务配置、角色权限、全员提成榜单与导出账本仅对店长开放！） -->
      <section class="section-card">
        <div class="section-header">
          <div class="section-title">店务与权限管理</div>
          <span style="font-size: 11px; color: #9ca3af;">手机 PWA 工作台</span>
        </div>
        <div class="icon-grid-4">
          <button class="grid-btn" @click="activeTab = 'members'; memberFilter = 'all'">
            <div class="grid-icon-box" style="background: #ede9fe; color: #6d28d9;">
              <Users :size="21" />
            </div>
            <span class="grid-label">顾客档案</span>
          </button>
          <button v-if="hasScope('can_appoint')" class="grid-btn" @click="activeTab = 'records'; recordSubTab = 'appointments'">
            <div class="grid-icon-box" style="background: #e0f2fe; color: #0284c7;">
              <Calendar :size="21" />
              <span v-if="todayPendingAppointments.length > 0" class="grid-badge">{{ todayPendingAppointments.length }}</span>
            </div>
            <span class="grid-label">预约排期</span>
          </button>
          <button v-if="hasScope('can_bill')" class="grid-btn" @click="activeTab = 'records'; recordSubTab = 'orders'; orderFilter = 'all'">
            <div class="grid-icon-box" style="background: #fce7f3; color: #be185d;">
              <ClipboardList :size="21" />
            </div>
            <span class="grid-label">订单列表</span>
          </button>
          <button class="grid-btn" @click="activeTab = 'members'; memberFilter = 'followup'">
            <div class="grid-icon-box" style="background: #ffedd5; color: #ea580c;">
              <PhoneCall :size="21" />
              <span v-if="followupMembersCount > 0" class="grid-badge">{{ followupMembersCount }}</span>
            </div>
            <span class="grid-label">回访提醒</span>
          </button>

          <!-- 以下 4 项严格仅店长可见与可调 -->
          <button v-if="isAdm" data-testid="btn-open-catalog" class="grid-btn" @click="showCatalogModal = true">
            <div class="grid-icon-box" style="background: #f3e8ff; color: #9333ea;">
              <Sparkles :size="21" />
            </div>
            <span class="grid-label">项目与卡项</span>
          </button>
          <button v-if="isAdm" data-testid="btn-open-commissions" class="grid-btn" @click="showCommissionModal = true">
            <div class="grid-icon-box" style="background: #dcfce7; color: #15803d;">
              <BarChart3 :size="21" />
            </div>
            <span class="grid-label">全员提成</span>
          </button>
          <button v-if="isAdm" data-testid="btn-open-bindings" class="grid-btn" @click="showBindingsModal = true">
            <div class="grid-icon-box" style="background: #ccfbf1; color: #0f766e;">
              <ShieldCheck :size="21" />
            </div>
            <span class="grid-label">账号权限</span>
          </button>
          <button v-if="isAdm" data-testid="btn-export-excel" class="grid-btn" @click="exportAllExcel">
            <div class="grid-icon-box" style="background: #e0e7ff; color: #4338ca;">
              <Download :size="21" />
            </div>
            <span class="grid-label">导出账本</span>
          </button>
        </div>
      </section>

      <!-- 今日预约提醒卡片（仅对获授 can_appoint 权限的人员展示） -->
      <section v-if="hasScope('can_appoint')" class="section-card">
        <div class="section-header">
          <div class="section-title">今日待到店预约 ({{ todayPendingAppointments.length }})</div>
          <button
            style="border: none; background: none; color: #7c3aed; font-size: 12px; font-weight: 700; cursor: pointer;"
            @click="openNewAppointModal()"
          >
            + 记预约
          </button>
        </div>
        <div v-if="todayPendingAppointments.length === 0" style="font-size: 13px; color: #9ca3af; text-align: center; padding: 12px 0;">
          今日暂无待到店预约
        </div>
        <div
          v-for="apt in todayPendingAppointments"
          :key="apt.id"
          style="padding: 10px 0; border-top: 1px solid #f3f0fa; display: flex; align-items: center; justify-content: space-between; gap: 8px;"
        >
          <div style="min-width: 0;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 14px; font-weight: 800; color: #7c3aed;">{{ apt.appoint_time }}</span>
              <span style="font-size: 14px; font-weight: 700;">{{ apt.member_name }}</span>
            </div>
            <div style="font-size: 12px; color: #6b6680; margin-top: 2px;">
              {{ apt.service_name }} · {{ apt.staff_name }}
            </div>
          </div>
          <button
            v-if="hasScope('can_bill')"
            class="btn-outline"
            style="padding: 6px 11px; font-size: 12px; flex-shrink: 0;"
            @click="arriveAndBill(apt)"
          >
            到店开单
          </button>
        </div>
      </section>
    </main>

    <!-- ==================== TAB 2: 顾客档案列表（员工端手机号已在数据库层脱敏） ==================== -->
    <main v-if="activeTab === 'members'" class="page-body" data-testid="members-tab-body">
      <div style="display: flex; gap: 8px; margin-bottom: 10px;">
        <input
          v-model="memberSearch"
          class="form-input"
          placeholder="🔍 搜顾客姓名或尾号..."
          style="background: #fff;"
        />
        <button
          v-if="hasScope('can_bill')"
          data-testid="btn-add-member"
          class="btn-primary"
          style="width: auto; white-space: nowrap; padding: 0 14px;"
          @click="openAddMemberModal"
        >
          + 新增
        </button>
      </div>

      <div class="pill-row" style="margin-bottom: 10px;">
        <button class="pill-chip" :class="{ active: memberFilter === 'all' }" @click="memberFilter = 'all'">
          全部 ({{ store.members.length }})
        </button>
        <button class="pill-chip" :class="{ active: memberFilter === 'has_card' }" @click="memberFilter = 'has_card'">
          持疗程次卡
        </button>
        <button class="pill-chip" :class="{ active: memberFilter === 'has_debt' }" @click="memberFilter = 'has_debt'">
          有尾款欠款 ({{ debtMembersCount }})
        </button>
        <button class="pill-chip" :class="{ active: memberFilter === 'followup' }" @click="memberFilter = 'followup'">
          需回访跟进 ({{ followupMembersCount }})
        </button>
      </div>

      <div v-if="displayedMembers.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 36px 16px;">
        没有找到符合条件的顾客档案
      </div>

      <div
        v-for="m in displayedMembers"
        :key="m.id"
        class="section-card"
        style="cursor: pointer;"
        @click="openMemberDetail(m.id, false)"
      >
        <div style="display: flex; justify-content: space-between; align-items: flex-start;">
          <div style="display: flex; gap: 10px; align-items: center;">
            <div style="width: 42px; height: 42px; border-radius: 50%; background: #f3e8ff; color: #7c3aed; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 16px; flex-shrink: 0;">
              {{ m.name.slice(0, 1) }}
            </div>
            <div>
              <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                <span style="font-size: 15px; font-weight: 700;">{{ m.name }}</span>
                <span class="tag-badge" style="background: #faf5ff; color: #7c3aed;">👑 {{ m.level || '白银' }}</span>
                <span v-if="m.debt > 0" class="tag-badge" style="background: #fef3c7; color: #b45309;">欠尾款 ¥{{ m.debt }}</span>
              </div>
              <div style="font-size: 12px; color: #6b6680; margin-top: 3px;" data-testid="member-card-phone">
                {{ m.phone }} · 储值余额：<strong style="color: #1f1b2e;">¥{{ formatMoney(m.balance) }}</strong>
              </div>
            </div>
          </div>
          <span style="font-size: 11px; color: #9ca3af; white-space: nowrap;">
            {{ daysAgoText(m.last_visit_at) }}到店
          </span>
        </div>

        <div v-if="activeCardsCount(m) > 0" style="margin-top: 9px; background: #faf8ff; border-radius: 9px; padding: 7px 10px; font-size: 12px; color: #5b21b6; display: flex; flex-wrap: wrap; gap: 6px;">
          <span v-for="c in m.cards.filter((x) => x.remainTimes > 0)" :key="c.cardId">
            🎫 {{ c.name }}(余<strong>{{ c.remainTimes }}</strong>次)
          </span>
        </div>

        <div style="margin-top: 10px; padding-top: 8px; border-top: 1px solid #f5f3fa; display: flex; justify-content: space-between; align-items: center;" @click.stop>
          <span style="font-size: 11px; color: #9ca3af;">回访：{{ daysAgoText(m.last_followup_at) }}</span>
          <div style="display: flex; gap: 6px;">
            <button v-if="hasScope('can_note')" class="btn-ghost" style="padding: 5px 10px; font-size: 12px;" @click="openMemberDetail(m.id, true)">
              📸 写小记
            </button>
            <button
              v-if="hasScope('can_bill')"
              class="btn-outline"
              style="padding: 5px 11px; font-size: 12px;"
              @click="openOrderWith({ memberId: m.id, orderType: activeCardsCount(m) > 0 ? 'consume_card' : 'open_card' })"
            >
              {{ activeCardsCount(m) > 0 ? '耗卡' : '办卡' }}
            </button>
          </div>
        </div>
      </div>
    </main>

    <!-- ==================== TAB 4: 订单核对与预约排期 ==================== -->
    <main v-if="activeTab === 'records'" class="page-body" data-testid="records-tab-body">
      <div style="display: grid; grid-template-columns: 1fr 1fr; background: #e9e4f5; padding: 3px; border-radius: 12px; margin-bottom: 12px;">
        <button
          v-if="hasScope('can_bill')"
          style="border: none; padding: 8px; border-radius: 10px; font-size: 14px; font-weight: 700; cursor: pointer;"
          :style="{ background: recordSubTab === 'orders' ? '#fff' : 'transparent', color: recordSubTab === 'orders' ? '#7c3aed' : '#6b6680' }"
          @click="recordSubTab = 'orders'"
        >
          订单流水 ({{ displayedOrders.length }})
        </button>
        <button
          v-if="hasScope('can_appoint')"
          style="border: none; padding: 8px; border-radius: 10px; font-size: 14px; font-weight: 700; cursor: pointer;"
          :style="{ background: recordSubTab === 'appointments' ? '#fff' : 'transparent', color: recordSubTab === 'appointments' ? '#7c3aed' : '#6b6680' }"
          @click="recordSubTab = 'appointments'"
        >
          预约排期 ({{ store.appointments.length }})
        </button>
      </div>

      <!-- 子视图 A：订单列表（员工仅看本人提成，他人提成显示保密，且无退单与财务核对按钮） -->
      <template v-if="recordSubTab === 'orders' && hasScope('can_bill')">
        <div class="pill-row" style="margin-bottom: 10px;">
          <button class="pill-chip" :class="{ active: orderFilter === 'all' }" @click="orderFilter = 'all'">
            {{ isAdm ? '全店订单' : '全部可见' }}
          </button>
          <button v-if="!isAdm" class="pill-chip" :class="{ active: orderFilter === 'mine' }" @click="orderFilter = 'mine'">
            仅我经手
          </button>
          <button class="pill-chip" :class="{ active: orderFilter === 'unsigned' }" @click="orderFilter = 'unsigned'">
            待签字 ({{ unsignedOrderCount }})
          </button>
          <button v-if="isAdm" class="pill-chip" :class="{ active: orderFilter === 'unchecked' }" @click="orderFilter = 'unchecked'">待核对</button>
          <button class="pill-chip" :class="{ active: orderFilter === 'void' }" @click="orderFilter = 'void'">已退单</button>
        </div>

        <div style="background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 12px; padding: 10px 12px; font-size: 12px; color: #5b21b6; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px;">
          <span>{{ isAdm ? '全店业绩' : '我的业绩' }}：<strong>¥{{ formatMoney(filteredOrdersSummary.sales) }}</strong></span>
          <span>{{ isAdm ? '全店卡耗' : '我的卡耗' }}：<strong>¥{{ formatMoney(filteredOrdersSummary.consume) }}</strong></span>
          <span>{{ isAdm ? '全员提成' : '我的提成' }}：<strong>¥{{ formatMoney(filteredOrdersSummary.commission) }}</strong></span>
        </div>

        <div v-if="displayedOrders.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 34px;">
          当前筛选下暂无订单
        </div>

        <div v-for="o in displayedOrders" :key="o.id" class="section-card" data-testid="order-card">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div style="display: flex; gap: 10px; align-items: center; min-width: 0;">
              <div style="width: 38px; height: 38px; border-radius: 50%; background: #f3f4f6; color: #374151; display: flex; align-items: center; justify-content: center; font-weight: 700; flex-shrink: 0;">
                {{ o.member_name.slice(0, 1) }}
              </div>
              <div style="min-width: 0;">
                <div style="font-size: 14px; font-weight: 700;">
                  {{ o.member_name }}
                  <span style="font-size: 11px; color: #9ca3af; font-weight: 400;">{{ formatDateTime(o.created_at) }}</span>
                </div>
                <div style="font-size: 13px; color: #1f1b2e; margin-top: 2px;" :style="{ textDecoration: o.status === '已退单' ? 'line-through' : 'none' }">
                  {{ o.title }}
                </div>
              </div>
            </div>

            <div
              v-if="o.checked && o.status === '正常'"
              class="stamp-checked"
              :style="{ cursor: isAdm ? 'pointer' : 'default' }"
              @click="isAdm && toggleOrderCheck(o.id)"
            >
              已核对
            </div>
            <span v-else-if="o.status === '已退单'" class="tag-badge" style="background: #fee2e2; color: #dc2626;">
              已退单
            </span>
          </div>

          <div style="margin-top: 9px; font-size: 12px; color: #6b6680; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px;">
            <span>业绩: ¥{{ formatMoney(o.sales_amount) }}</span>
            <span>卡耗: ¥{{ formatMoney(o.card_consume_amount) }}</span>
            <span v-if="o.commission_amount !== null && o.commission_amount !== undefined" data-testid="order-commission-visible">
              提成({{ o.staff_name }}): <strong style="color: #7c3aed;">¥{{ formatMoney(o.commission_amount) }}</strong>
            </span>
            <span v-else data-testid="order-commission-hidden" style="color: #9ca3af;">
              经手({{ o.staff_name }}) · 提成保密
            </span>
          </div>
          <div v-if="o.remark" style="margin-top: 5px; font-size: 11.5px; color: #9ca3af;">备注：{{ o.remark }}</div>

          <div
            v-if="o.signed && o.signature_data"
            style="margin-top: 8px; background: #faf8ff; border-radius: 8px; padding: 5px 8px; display: flex; align-items: center; justify-content: space-between;"
          >
            <span style="font-size: 11px; color: #15803d; font-weight: 700;">✓ 顾客已当面手写签字</span>
            <img :src="o.signature_data" style="height: 32px; background: #fff; border-radius: 4px; cursor: pointer;" @click="previewSig = o.signature_data" />
          </div>
          <div v-else-if="o.signed" style="margin-top: 6px; font-size: 11px; color: #15803d;">
            ✓ 顾客已当面签字存档
          </div>

          <div
            v-if="o.status === '正常' && (isAdm || (!o.signed && o.staff_user_id === store.authUser?.id))"
            style="margin-top: 10px; padding-top: 8px; border-top: 1px solid #f5f3fa; display: flex; justify-content: flex-end; gap: 6px; flex-wrap: wrap;"
          >
            <button
              v-if="isAdm"
              data-testid="btn-void-order"
              class="btn-ghost"
              style="padding: 5px 9px; font-size: 11.5px; color: #dc2626;"
              @click="confirmVoidOrder(o)"
            >
              退单还原
            </button>
            <button
              v-if="!o.checked && isAdm"
              class="btn-ghost"
              style="padding: 5px 9px; font-size: 11.5px;"
              @click="toggleOrderCheck(o.id)"
            >
              核对盖章
            </button>
            <button
              v-if="!o.signed && (isAdm || o.staff_user_id === store.authUser?.id)"
              class="btn-outline"
              style="padding: 5px 11px; font-size: 11.5px;"
              @click="openSignModal(o)"
            >
              ✍️ 当面签字
            </button>
          </div>
        </div>
      </template>

      <!-- 子视图 B：预约管理 -->
      <template v-else-if="hasScope('can_appoint')">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
          <div class="pill-row">
            <button class="pill-chip" :class="{ active: appointFilter === 'pending' }" @click="appointFilter = 'pending'">待到店</button>
            <button class="pill-chip" :class="{ active: appointFilter === 'all' }" @click="appointFilter = 'all'">全部预约</button>
          </div>
          <button class="btn-primary" style="width: auto; padding: 7px 13px; font-size: 13px;" @click="openNewAppointModal()">
            + 记预约
          </button>
        </div>

        <div v-if="displayedAppointments.length === 0" class="section-card" style="text-align: center; color: #9ca3af; padding: 34px;">
          暂无预约记录
        </div>

        <div v-for="apt in displayedAppointments" :key="apt.id" class="section-card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 15px; font-weight: 800; color: #7c3aed;">{{ apt.appoint_date }} {{ apt.appoint_time }}</span>
            <span class="tag-badge" :style="{ background: apt.status === '待到店' ? '#fef3c7' : '#f3f4f6', color: apt.status === '待到店' ? '#b45309' : '#6b7280' }">
              {{ apt.status }}
            </span>
          </div>
          <div style="font-size: 14px; font-weight: 700; margin-top: 6px;">
            {{ apt.member_name }}
            <span style="font-size: 12px; color: #6b6680; font-weight: 500; margin-left: 6px;">{{ apt.member_phone }}</span>
          </div>
          <div style="font-size: 12.5px; color: #6b6680; margin-top: 3px;">
            预约项目：{{ apt.service_name }} · 指定：{{ apt.staff_name }}
          </div>
          <div v-if="apt.remark" style="font-size: 12px; color: #9ca3af; margin-top: 3px;">备注：{{ apt.remark }}</div>

          <div v-if="apt.status === '待到店'" style="margin-top: 10px; display: flex; gap: 8px; justify-content: flex-end;">
            <button class="btn-ghost" style="padding: 5px 11px; font-size: 12px;" @click="updateAppointmentStatus(apt.id, '已取消')">
              取消预约
            </button>
            <button
              v-if="hasScope('can_bill')"
              class="btn-outline"
              style="padding: 5px 12px; font-size: 12px;"
              @click="arriveAndBill(apt)"
            >
              已到店 → 去开单
            </button>
          </div>
        </div>
      </template>
    </main>

    <!-- ==================== TAB 5: 我的 / 门店与账号设置 ==================== -->
    <main v-if="activeTab === 'mine'" class="page-body" data-testid="mine-tab-body">
      <div class="hero-stat-card" style="padding: 16px;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div>
            <div style="font-size: 18px; font-weight: 800;">{{ store.profile?.display_name }}</div>
            <div style="font-size: 12px; opacity: 0.9; margin-top: 4px;">
              登录账号：{{ store.authUser?.email }}
            </div>
            <div style="font-size: 12px; opacity: 0.9; margin-top: 2px;">
              权限角色：{{ isAdm ? '店长（门店全管理权限）' : `员工（${currentScopeSummary}）` }}
            </div>
          </div>
          <button
            type="button"
            style="border: 1px solid rgba(255,255,255,0.4); background: rgba(255,255,255,0.18); color: #fff; border-radius: 10px; padding: 6px 11px; font-size: 12px; font-weight: 700; cursor: pointer;"
            @click="signOutAccount"
          >
            退出账号
          </button>
        </div>
      </div>

      <!-- 店长专属：门店、项目套餐、账号角色绑定与账本备份 -->
      <template v-if="isAdm">
        <section class="section-card" data-testid="admin-settings-panel">
          <div class="section-title" style="margin-bottom: 10px;">🛠️ 店长专属 · 门店与权限配置</div>
          <div style="display: flex; flex-direction: column; gap: 8px;">
            <button class="btn-ghost" style="justify-content: space-between; padding: 12px;" @click="showBindingsModal = true">
              <span>🔐 独立账号绑定与员工授权管理 ({{ store.user_profiles.length }}个已绑账号)</span>
              <span>→</span>
            </button>
            <button class="btn-ghost" style="justify-content: space-between; padding: 12px;" @click="showCatalogModal = true">
              <span>💆‍♀️ 护理项目 & 次卡/储值套餐 ({{ store.config.services.length }}项 / {{ store.config.card_templates.length }}卡)</span>
              <span>→</span>
            </button>
            <button class="btn-ghost" style="justify-content: space-between; padding: 12px;" @click="showCommissionModal = true">
              <span>👩‍⚕️ 员工名单 & 全店业绩提成统计 ({{ store.config.staff_list.length }}人)</span>
              <span>→</span>
            </button>
            <button class="btn-ghost" style="justify-content: space-between; padding: 12px;" @click="showShopEditModal = true">
              <span>🏪 修改店名 / 门店电话 / 地址 / 会员公告</span>
              <span>→</span>
            </button>
          </div>
        </section>

        <section class="section-card">
          <div class="section-title" style="margin-bottom: 10px;">📦 账本导出与历史账本平滑升级导入</div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px;">
            <button class="btn-outline" @click="exportAllExcel">📊 导出 Excel 账本</button>
            <button class="btn-ghost" @click="exportFullJson">💾 导出 JSON 备份</button>
          </div>
          <div v-if="store.backendMode === 'local_sandbox'">
            <label class="btn-ghost" style="cursor: pointer; width: 100%; margin: 0;">
              📂 导入并平滑升级已有历史账本 JSON（本地不自动联网）
              <input type="file" accept=".json" style="display: none;" @change="importLegacyJson" />
            </label>
          </div>
        </section>
      </template>

      <!-- 员工端提示（无任何店务配置与角色修改入口） -->
      <section v-else class="section-card" data-testid="staff-readonly-notice">
        <div class="section-title" style="margin-bottom: 8px;">员工安全权限说明</div>
        <div style="font-size: 12.5px; color: #6b6680; line-height: 1.6;">
          • 当前账号授权范围：<strong>{{ currentScopeSummary }}</strong>；<br />
          • 客户完整手机号已由系统脱敏保护，其他员工提成不可见；<br />
          • 如需修改套餐价格、卡换卡、退单还原或调整授权范围，请联系店长操作。
        </div>
      </section>

      <!-- PWA 手机主屏幕安装提示 -->
      <section class="section-card" style="background: #faf5ff; border-color: #e9d5ff;">
        <div style="font-size: 14px; font-weight: 700; color: #6d28d9; margin-bottom: 6px;">
          📱 添加到手机主屏幕（PWA 全屏模式）
        </div>
        <div style="font-size: 12.5px; color: #4b5563; line-height: 1.6;">
          • <strong>苹果 iPhone</strong>：Safari 打开 → 点底部「分享」→「添加到主屏幕」。<br />
          • <strong>安卓 / 鸿蒙手机</strong>：浏览器打开 → 菜单 →「添加到桌面 / 安装应用」。
        </div>
      </section>
    </main>

    <!-- ==================== 底部导航栏 ==================== -->
    <nav class="bottom-tabbar">
      <button class="tab-item" :class="{ active: activeTab === 'home' }" data-testid="nav-home" @click="activeTab = 'home'">
        <LayoutGrid :size="20" />
        <span class="tab-txt">店务助手</span>
      </button>
      <button class="tab-item" :class="{ active: activeTab === 'members' }" data-testid="nav-members" @click="activeTab = 'members'">
        <Users :size="20" />
        <span class="tab-txt">顾客档案</span>
      </button>
      <button
        v-if="hasScope('can_bill')"
        class="tab-item tab-item-center"
        data-testid="nav-quick-bill"
        @click="openOrderWith({ orderType: 'consume_card' })"
      >
        <div class="tab-plus-circle">
          <Plus :size="24" />
        </div>
        <span class="tab-txt" style="color: #7c3aed; font-weight: 700;">开单耗卡</span>
      </button>
      <button
        v-else
        class="tab-item tab-item-center"
        @click="openQuickNotePicker"
      >
        <div class="tab-plus-circle">
          <Camera :size="21" />
        </div>
        <span class="tab-txt" style="color: #7c3aed; font-weight: 700;">写小记</span>
      </button>
      <button
        class="tab-item"
        :class="{ active: activeTab === 'records' }"
        data-testid="nav-records"
        @click="activeTab = 'records'; recordSubTab = hasScope('can_bill') ? 'orders' : 'appointments'"
      >
        <ClipboardList :size="20" />
        <span class="tab-txt">订单预约</span>
      </button>
      <button class="tab-item" :class="{ active: activeTab === 'mine' }" data-testid="nav-mine" @click="activeTab = 'mine'">
        <Settings :size="20" />
        <span class="tab-txt">我的设置</span>
      </button>
    </nav>

    <!-- ==================== 子弹窗组件 ==================== -->

    <OrderDrawer
      :visible="orderDrawer.visible"
      :preset-member-id="orderDrawer.memberId"
      :preset-order-type="orderDrawer.orderType"
      :preset-card-id="orderDrawer.cardId"
      @close="orderDrawer.visible = false"
      @request-sign="openSignModal"
      @request-note="(mid) => openMemberDetail(mid, true)"
    />

    <MemberDetailModal
      :visible="memberModal.visible"
      :member-id="memberModal.memberId"
      :auto-open-note="memberModal.autoNote"
      @close="memberModal.visible = false"
      @open-order="(opts) => { memberModal.visible = false; openOrderWith(opts) }"
      @open-appoint="(mem) => { memberModal.visible = false; openNewAppointModal(mem) }"
      @request-sign="openSignModal"
    />

    <SignaturePadModal
      :visible="signModal.visible"
      :order="signModal.order"
      :shop-name="store.config.shop_name"
      @close="signModal.visible = false"
      @signed="onSignatureConfirmed"
    />

    <!-- 新增顾客弹窗（老会员历史余额/余次迁入仅对店长开放！） -->
    <div v-if="showAddMember" class="modal-mask" @click.self="showAddMember = false">
      <div class="modal-sheet">
        <div class="modal-head">
          <div style="font-size: 16px; font-weight: 700;">新增顾客建档</div>
          <button class="btn-ghost" style="padding: 5px 11px;" @click="showAddMember = false">关闭</button>
        </div>
        <div class="modal-body">
          <div style="display: grid; grid-template-columns: 1fr 1.2fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">顾客姓名 *</label>
              <input v-model="addMemForm.name" class="form-input" placeholder="如：王女士" />
            </div>
            <div class="form-group">
              <label class="form-label">手机号码 *</label>
              <input v-model="addMemForm.phone" class="form-input" type="tel" placeholder="11位手机号" />
            </div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div v-if="isAdm" class="form-group">
              <label class="form-label">会员等级</label>
              <select v-model="addMemForm.level" class="form-select">
                <option value="普通">普通</option>
                <option value="白银">白银</option>
                <option value="黄金">黄金</option>
                <option value="黑金">黑金</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">生日 (MM-DD)</label>
              <input v-model="addMemForm.birthday" class="form-input" placeholder="如 06-18" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">肤质与过敏备注（内部可见）</label>
            <input v-model="addMemForm.allergy_note" class="form-input" placeholder="如：敏感肌、角质薄" />
          </div>

          <!-- 仅店长可录入老客历史余额与卡余次（防止员工借建档任意伪造余额） -->
          <div v-if="isAdm" style="background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 12px; padding: 11px; margin-bottom: 12px;">
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: #6d28d9; cursor: pointer;">
              <input v-model="addMemForm.hasLegacyAsset" type="checkbox" style="accent-color: #7c3aed; width: 16px; height: 16px;" />
              <span>📒 店长迁入老会员（录入现有账本原有的储值余额或剩余次数）</span>
            </label>
            <div v-if="addMemForm.hasLegacyAsset" style="margin-top: 10px;">
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                <div class="form-group">
                  <label class="form-label">原有储值余额 (¥)</label>
                  <input v-model.number="addMemForm.balance" type="number" class="form-input" />
                </div>
                <div class="form-group">
                  <label class="form-label">原有未结尾款 (¥)</label>
                  <input v-model.number="addMemForm.debt" type="number" class="form-input" />
                </div>
              </div>
              <div style="display: grid; grid-template-columns: 1.5fr 0.8fr 0.9fr; gap: 8px;">
                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-label">原有疗程卡名</label>
                  <input v-model="addMemForm.legacyCardName" class="form-input" placeholder="如：祛痘10次卡" />
                </div>
                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-label">剩余次数</label>
                  <input v-model.number="addMemForm.legacyRemain" type="number" class="form-input" />
                </div>
                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-label">单次折算¥</label>
                  <input v-model.number="addMemForm.legacyUnit" type="number" class="form-input" />
                </div>
              </div>
            </div>
          </div>

          <button class="btn-primary" @click="submitNewMember">保存顾客档案</button>
        </div>
      </div>
    </div>

    <!-- 新增预约弹窗（选择已有会员时数据库内部自动填充真实手机号，员工无需获知完整号码） -->
    <div v-if="showAppointModal && hasScope('can_appoint')" class="modal-mask" @click.self="showAppointModal = false">
      <div class="modal-sheet">
        <div class="modal-head">
          <div style="font-size: 16px; font-weight: 700;">登记顾客到店预约</div>
          <button class="btn-ghost" style="padding: 5px 11px;" @click="showAppointModal = false">关闭</button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">选择已有会员（或选散客手动填电话）</label>
            <select v-model="aptForm.memberId" class="form-select" @change="onAptMemberSelect">
              <option value="">-- 散客 / 手动输入 --</option>
              <option v-for="m in store.members" :key="m.id" :value="m.id">{{ m.name }} ({{ m.phone }})</option>
            </select>
          </div>
          <div v-if="!aptForm.memberId" style="display: grid; grid-template-columns: 1fr 1.2fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">散客姓名 *</label>
              <input v-model="aptForm.memberName" class="form-input" />
            </div>
            <div class="form-group">
              <label class="form-label">联系电话 *</label>
              <input v-model="aptForm.memberPhone" class="form-input" type="tel" />
            </div>
          </div>
          <div style="display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">预约日期 *</label>
              <input v-model="aptForm.appointDate" type="date" class="form-input" />
            </div>
            <div class="form-group">
              <label class="form-label">预约时间 *</label>
              <input v-model="aptForm.appointTime" type="time" class="form-input" />
            </div>
          </div>
          <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">预约护理项目</label>
              <select v-model="aptForm.serviceName" class="form-select">
                <option v-for="s in store.config.services" :key="s.id" :value="s.name">{{ s.name }}</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">安排美容师</label>
              <select v-model="aptForm.staffName" class="form-select">
                <option value="不指定">不指定</option>
                <option v-for="st in store.config.staff_list" :key="st.id" :value="st.name">{{ st.name }}</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">内部预约备注</label>
            <input v-model="aptForm.remark" class="form-input" placeholder="如：提前备好冷导仪" />
          </div>
          <button class="btn-primary" @click="submitNewAppoint">保存预约</button>
        </div>
      </div>
    </div>

    <!-- 店长专属：独立账号角色绑定与员工分项授权弹窗 -->
    <div v-if="showBindingsModal && isAdm" class="modal-mask" @click.self="showBindingsModal = false">
      <div class="modal-sheet">
        <div class="modal-head">
          <div style="font-size: 16px; font-weight: 700;">独立账号角色与授权范围绑定</div>
          <button class="btn-ghost" style="padding: 5px 11px;" @click="showBindingsModal = false">完成</button>
        </div>
        <div class="modal-body">
          <div style="background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 12px; padding: 12px; margin-bottom: 14px;">
            <div style="font-size: 13px; font-weight: 700; color: #7c3aed; margin-bottom: 8px;">+ 绑定/更新账号权限</div>
            <div class="form-group">
              <label class="form-label">目标账号 User ID (UUID，员工或顾客注册后复制)</label>
              <input v-model="bindForm.targetUserId" class="form-input" placeholder="粘贴账号 UUID..." />
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
              <div class="form-group">
                <label class="form-label">分配角色</label>
                <select v-model="bindForm.role" class="form-select">
                  <option value="staff">店内员工 (staff)</option>
                  <option value="customer">会员顾客 (customer)</option>
                  <option value="admin">联合店长 (admin)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">显示姓名</label>
                <input v-model="bindForm.displayName" class="form-input" placeholder="如：李希 / 陈青青" />
              </div>
            </div>

            <div v-if="bindForm.role === 'staff'" class="form-group">
              <label class="form-label">关联店内美容师档案 & 勾选授权操作范围</label>
              <select v-model="bindForm.staffId" class="form-select" style="margin-bottom: 8px;">
                <option value="">-- 选择对应员工 --</option>
                <option v-for="st in store.config.staff_list" :key="st.id" :value="st.id">{{ st.name }}</option>
              </select>
              <div style="display: flex; gap: 12px; flex-wrap: wrap; font-size: 12.5px;">
                <label style="display: flex; align-items: center; gap: 4px;">
                  <input v-model="bindForm.can_bill" type="checkbox" style="accent-color: #7c3aed;" /> 允许开单耗卡
                </label>
                <label style="display: flex; align-items: center; gap: 4px;">
                  <input v-model="bindForm.can_note" type="checkbox" style="accent-color: #7c3aed;" /> 允许写服务小记
                </label>
                <label style="display: flex; align-items: center; gap: 4px;">
                  <input v-model="bindForm.can_appoint" type="checkbox" style="accent-color: #7c3aed;" /> 允许管预约
                </label>
              </div>
            </div>

            <div v-if="bindForm.role === 'customer'" class="form-group">
              <label class="form-label">关联顾客本人会员档案（顾客登录后仅只读该档案公开信息）</label>
              <select v-model="bindForm.memberId" class="form-select">
                <option value="">-- 选择顾客会员档案 --</option>
                <option v-for="m in store.members" :key="m.id" :value="m.id">{{ m.name }} ({{ m.phone }})</option>
              </select>
            </div>

            <label style="display: flex; align-items: center; gap: 6px; font-size: 12.5px; margin-bottom: 10px;">
              <input v-model="bindForm.active" type="checkbox" style="accent-color: #7c3aed;" />
              账号启用中（取消勾选即刻冻结离职员工或旧账号权限）
            </label>

            <button class="btn-primary" style="padding: 10px;" @click="submitUserBinding">保存账号角色绑定</button>
          </div>

          <div style="font-size: 13px; font-weight: 700; margin-bottom: 8px;">已绑定账号列表 ({{ store.user_profiles.length }})</div>
          <div
            v-for="up in store.user_profiles"
            :key="up.user_id"
            style="padding: 10px 0; border-bottom: 1px solid #ede9f5; display: flex; justify-content: space-between; align-items: center; gap: 8px;"
          >
            <div style="min-width: 0;">
              <div style="font-size: 14px; font-weight: 700;">
                {{ up.display_name || '未命名' }}
                <span class="tag-badge" style="background: #f3e8ff; color: #7c3aed;">{{ up.role }}</span>
                <span v-if="!up.active" class="tag-badge" style="background: #fee2e2; color: #dc2626;">已停用</span>
              </div>
              <div style="font-size: 11px; color: #9ca3af; word-break: break-all; margin-top: 2px;">{{ up.user_id }}</div>
              <div v-if="up.role === 'staff'" style="font-size: 11.5px; color: #6b6680; margin-top: 2px;">
                授权：{{ [up.permissions?.can_bill && '开单', up.permissions?.can_note && '服务小记', up.permissions?.can_appoint && '预约'].filter(Boolean).join(' / ') || '无' }}
              </div>
              <div v-if="up.role === 'customer'" style="font-size: 11.5px; color: #6b6680; margin-top: 2px;">
                绑定会员ID：{{ up.member_id }}
              </div>
            </div>
            <button class="btn-ghost" style="padding: 5px 10px; font-size: 12px; flex-shrink: 0;" @click="prefillBindingEdit(up)">
              编辑
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 店长专属：项目与卡项管理弹窗 -->
    <div v-if="showCatalogModal && isAdm" class="modal-mask" @click.self="showCatalogModal = false">
      <div class="modal-sheet">
        <div class="modal-head">
          <div style="font-size: 16px; font-weight: 700;">护理项目 & 卡项套餐设置</div>
          <button class="btn-ghost" style="padding: 5px 11px;" @click="showCatalogModal = false">完成</button>
        </div>
        <div class="modal-body">
          <div class="pill-row" style="margin-bottom: 12px;">
            <button class="pill-chip" :class="{ active: catalogTab === 'cards' }" @click="catalogTab = 'cards'">
              次卡/储值套餐 ({{ store.config.card_templates.length }})
            </button>
            <button class="pill-chip" :class="{ active: catalogTab === 'services' }" @click="catalogTab = 'services'">
              单次护理项目 ({{ store.config.services.length }})
            </button>
          </div>

          <template v-if="catalogTab === 'cards'">
            <div style="background: #faf5ff; padding: 12px; border-radius: 12px; margin-bottom: 12px; border: 1px solid #e9d5ff;">
              <div style="font-size: 13px; font-weight: 700; color: #7c3aed; margin-bottom: 8px;">+ 新增卡项套餐</div>
              <div style="display: grid; grid-template-columns: 1.4fr 1fr; gap: 8px; margin-bottom: 8px;">
                <input v-model="newTpl.name" class="form-input" placeholder="卡名，如：水光6次卡" />
                <select v-model="newTpl.type" class="form-select">
                  <option value="times">疗程次卡</option>
                  <option value="balance">充值储值卡</option>
                </select>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-bottom: 8px;">
                <input v-model.number="newTpl.price" type="number" class="form-input" placeholder="售价 ¥" />
                <input v-if="newTpl.type === 'times'" v-model.number="newTpl.totalTimes" type="number" class="form-input" placeholder="总次数" />
                <input v-else v-model.number="newTpl.creditAmount" type="number" class="form-input" placeholder="到账总额¥" />
                <input v-model.number="newTpl.handFee" type="number" class="form-input" :placeholder="newTpl.type === 'times' ? '耗卡手工¥' : '售卡提成%'" />
              </div>
              <button class="btn-primary" style="padding: 10px;" @click="addCardTemplate">添加到店内卡项库</button>
            </div>

            <div v-for="(t, idx) in store.config.card_templates" :key="t.id" style="padding: 10px 0; border-bottom: 1px solid #ede9f5; display: flex; justify-content: space-between; align-items: center;">
              <div>
                <div style="font-size: 14px; font-weight: 700;">[{{ t.type === 'times' ? '次卡' : '储值' }}] {{ t.name }}</div>
                <div style="font-size: 12px; color: #6b6680;">
                  售价 ¥{{ t.price }} · {{ t.type === 'times' ? `${t.totalTimes}次 (手工¥${t.handFee || 35}/次)` : `到账 ¥${t.creditAmount}` }}
                </div>
              </div>
              <button class="btn-ghost" style="padding: 5px 10px; font-size: 12px; color: #dc2626;" @click="removeCardTemplate(idx)">删除</button>
            </div>
          </template>

          <template v-else>
            <div style="background: #faf5ff; padding: 12px; border-radius: 12px; margin-bottom: 12px; border: 1px solid #e9d5ff;">
              <div style="font-size: 13px; font-weight: 700; color: #7c3aed; margin-bottom: 8px;">+ 新增单次护理项目</div>
              <div style="display: grid; grid-template-columns: 1.5fr 0.8fr 0.8fr; gap: 8px; margin-bottom: 8px;">
                <input v-model="newSrv.name" class="form-input" placeholder="项目名称" />
                <input v-model.number="newSrv.price" type="number" class="form-input" placeholder="单价¥" />
                <input v-model.number="newSrv.handFee" type="number" class="form-input" placeholder="手工费¥" />
              </div>
              <button class="btn-primary" style="padding: 10px;" @click="addServiceItem">添加到项目菜单</button>
            </div>

            <div v-for="(s, idx) in store.config.services" :key="s.id" style="padding: 10px 0; border-bottom: 1px solid #ede9f5; display: flex; justify-content: space-between; align-items: center;">
              <div>
                <div style="font-size: 14px; font-weight: 700;">{{ s.name }}</div>
                <div style="font-size: 12px; color: #6b6680;">门市价 ¥{{ s.price }} · 手工提成 ¥{{ s.handFee }}</div>
              </div>
              <button class="btn-ghost" style="padding: 5px 10px; font-size: 12px; color: #dc2626;" @click="removeServiceItem(idx)">删除</button>
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- 店长专属：全员业绩与提成统计弹窗 -->
    <div v-if="showCommissionModal && isAdm" class="modal-mask" @click.self="showCommissionModal = false">
      <div class="modal-sheet">
        <div class="modal-head">
          <div style="font-size: 16px; font-weight: 700;">员工名单 & {{ rangeLabel }}全店提成</div>
          <button class="btn-ghost" style="padding: 5px 11px;" @click="showCommissionModal = false">关闭</button>
        </div>
        <div class="modal-body">
          <div v-for="row in staffPerformanceRows" :key="row.id" class="section-card" style="margin-top: 0; margin-bottom: 10px;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div style="font-size: 15px; font-weight: 700;">
                {{ row.name }}
                <span class="tag-badge" style="background: #f3e8ff; color: #7c3aed;">{{ row.role === 'admin' ? '店长' : '美容师' }}</span>
              </div>
              <button
                v-if="row.role !== 'admin'"
                class="btn-ghost"
                style="padding: 4px 8px; font-size: 11px; color: #dc2626;"
                @click="removeStaff(row.id)"
              >
                移除
              </button>
            </div>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); margin-top: 8px; font-size: 12px; background: #faf8ff; padding: 8px; border-radius: 9px;">
              <div>业绩：<strong>¥{{ formatMoney(row.sales) }}</strong></div>
              <div>卡耗：<strong>¥{{ formatMoney(row.consume) }}</strong></div>
              <div>提成：<strong style="color: #16a34a;">¥{{ formatMoney(row.commission) }}</strong></div>
            </div>
          </div>

          <div style="background: #faf5ff; padding: 12px; border-radius: 12px; border: 1px solid #e9d5ff; margin-top: 12px;">
            <div style="font-size: 13px; font-weight: 700; color: #7c3aed; margin-bottom: 8px;">+ 添加店内美容师名单</div>
            <div style="display: grid; grid-template-columns: 1.4fr 1fr; gap: 8px; margin-bottom: 8px;">
              <input v-model="newStaffName" class="form-input" placeholder="员工姓名，如：小雅" />
              <input v-model.number="newStaffRate" type="number" class="form-input" placeholder="售卡提成%(如8)" />
            </div>
            <button class="btn-primary" style="padding: 10px;" @click="addStaffMember">添加员工</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 店长专属：修改店铺资料（无任何共享口令项） -->
    <div v-if="showShopEditModal && isAdm" class="modal-mask" @click.self="showShopEditModal = false">
      <div class="modal-sheet">
        <div class="modal-head">
          <div style="font-size: 16px; font-weight: 700;">修改门店基本资料</div>
          <button class="btn-ghost" style="padding: 5px 11px;" @click="showShopEditModal = false">关闭</button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">店铺名称</label>
            <input v-model="shopForm.shop_name" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">门店联系电话</label>
            <input v-model="shopForm.shop_phone" class="form-input" type="tel" />
          </div>
          <div class="form-group">
            <label class="form-label">门店地址</label>
            <input v-model="shopForm.shop_address" class="form-input" />
          </div>
          <div class="form-group">
            <label class="form-label">会员中心公开欢迎公告</label>
            <textarea v-model="shopForm.notice" rows="2" class="form-textarea"></textarea>
          </div>
          <button class="btn-primary" @click="saveShopInfo">保存门店资料</button>
        </div>
      </div>
    </div>

    <!-- 快捷挑选顾客写服务小记 -->
    <div v-if="showNoteMemberPicker && hasScope('can_note')" class="modal-mask" @click.self="showNoteMemberPicker = false">
      <div class="modal-sheet">
        <div class="modal-head">
          <div style="font-size: 16px; font-weight: 700;">选择要写护理小记的顾客</div>
          <button class="btn-ghost" style="padding: 5px 11px;" @click="showNoteMemberPicker = false">关闭</button>
        </div>
        <div class="modal-body">
          <div
            v-for="m in store.members"
            :key="m.id"
            style="padding: 11px 4px; border-bottom: 1px solid #ede9f5; display: flex; justify-content: space-between; align-items: center; cursor: pointer;"
            @click="showNoteMemberPicker = false; openMemberDetail(m.id, true)"
          >
            <div>
              <div style="font-size: 14px; font-weight: 700;">{{ m.name }}</div>
              <div style="font-size: 12px; color: #6b6680;">{{ m.phone }}</div>
            </div>
            <span style="color: #7c3aed; font-size: 13px; font-weight: 700;">去记录 →</span>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="previewSig"
      style="position: fixed; inset: 0; background: rgba(0,0,0,0.84); z-index: 160; display: flex; align-items: center; justify-content: center; padding: 18px;"
      @click="previewSig = ''"
    >
      <img :src="previewSig" style="max-width: 100%; background: #fff; border-radius: 14px; padding: 8px;" />
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import {
  LayoutGrid,
  Users,
  Plus,
  ClipboardList,
  Settings,
  Scissors,
  CreditCard,
  PenTool,
  Camera,
  Calendar,
  PhoneCall,
  Sparkles,
  BarChart3,
  Download,
  ShieldCheck
} from 'lucide-vue-next'
import {
  store,
  isAdminRole,
  hasScope,
  signOutAccount,
  createNewMember,
  saveOrderSignature,
  voidSalonOrder,
  toggleOrderCheck,
  createAppointment,
  updateAppointmentStatus,
  saveSalonConfig,
  adminUpsertUserProfile,
  adminImportLegacyJsonToLocal,
  showToast
} from '../store/salonStore'
import { genId, formatMoney, formatDateTime, todayStr, daysAgoText, daysSince, downloadCsv } from '../utils/helpers'
import OrderDrawer from './OrderDrawer.vue'
import MemberDetailModal from './MemberDetailModal.vue'
import SignaturePadModal from './SignaturePadModal.vue'

const isAdm = computed(() => isAdminRole())
const activeTab = ref('home')
const dashRange = ref('month')
const timeRanges = [
  { key: 'today', label: '今日' },
  { key: 'month', label: '本月' },
  { key: 'all', label: '全部' }
]

const memberSearch = ref('')
const memberFilter = ref('all')

const recordSubTab = ref('orders')
const orderFilter = ref('all')
const appointFilter = ref('pending')

const orderDrawer = reactive({ visible: false, memberId: '', orderType: 'consume_card', cardId: '' })
const memberModal = reactive({ visible: false, memberId: '', autoNote: false })
const signModal = reactive({ visible: false, order: null })

const showAddMember = ref(false)
const showAppointModal = ref(false)
const showCatalogModal = ref(false)
const catalogTab = ref('cards')
const showCommissionModal = ref(false)
const showBindingsModal = ref(false)
const showShopEditModal = ref(false)
const showNoteMemberPicker = ref(false)
const previewSig = ref('')

const rangeLabel = computed(() => timeRanges.find((x) => x.key === dashRange.value)?.label || '本月')

const currentScopeSummary = computed(() => {
  const arr = []
  if (hasScope('can_bill')) arr.push('开单')
  if (hasScope('can_note')) arr.push('服务小记')
  if (hasScope('can_appoint')) arr.push('预约')
  return arr.length ? arr.join(' / ') : '无业务写权限'
})

function inSelectedRange(iso) {
  if (!iso || dashRange.value === 'all') return true
  const d = new Date(iso)
  const now = new Date()
  if (dashRange.value === 'today') return d.toDateString() === now.toDateString()
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
}

const dashStats = computed(() => {
  const validOrders = store.orders.filter((o) => o.status === '正常' && inSelectedRange(o.created_at))
  let sales = 0
  let consume = 0
  let totalCommission = 0
  let mySales = 0
  let myConsume = 0
  let myCommission = 0

  for (const o of validOrders) {
    sales += Number(o.sales_amount || 0)
    consume += Number(o.card_consume_amount || 0)
    if (o.commission_amount !== null && o.commission_amount !== undefined) {
      totalCommission += Number(o.commission_amount || 0)
    }
    if (o.staff_user_id === store.authUser?.id) {
      mySales += Number(o.sales_amount || 0)
      myConsume += Number(o.card_consume_amount || 0)
      myCommission += Number(o.commission_amount || 0)
    }
  }
  return { sales, consume, totalCommission, mySales, myConsume, myCommission }
})

const unsignedOrderCount = computed(
  () =>
    store.orders.filter(
      (o) =>
        o.status === '正常' &&
        o.need_sign &&
        !o.signed &&
        (isAdm.value || o.staff_user_id === store.authUser?.id)
    ).length
)

const todayPendingAppointments = computed(() =>
  store.appointments
    .filter((a) => a.status === '待到店' && a.appoint_date >= todayStr())
    .sort((a, b) => `${a.appoint_date}${a.appoint_time}`.localeCompare(`${b.appoint_date}${b.appoint_time}`))
)

const debtMembersCount = computed(() => store.members.filter((m) => Number(m.debt || 0) > 0).length)
const followupMembersCount = computed(
  () => store.members.filter((m) => daysSince(m.last_visit_at) >= 25 || Number(m.debt || 0) > 0).length
)

function activeCardsCount(m) {
  return (m.cards || []).filter((c) => Number(c.remainTimes || 0) > 0).length
}

const displayedMembers = computed(() => {
  const kw = memberSearch.value.trim().toLowerCase()
  return store.members.filter((m) => {
    if (kw && !m.name.toLowerCase().includes(kw) && !(m.phone && m.phone.includes(kw))) return false
    if (memberFilter.value === 'has_card') return activeCardsCount(m) > 0
    if (memberFilter.value === 'has_debt') return Number(m.debt || 0) > 0
    if (memberFilter.value === 'followup') return daysSince(m.last_visit_at) >= 25 || Number(m.debt || 0) > 0
    return true
  })
})

const displayedOrders = computed(() =>
  store.orders.filter((o) => {
    if (orderFilter.value === 'mine') return o.staff_user_id === store.authUser?.id
    if (orderFilter.value === 'unsigned') {
      return o.status === '正常' && !o.signed && (isAdm.value || o.staff_user_id === store.authUser?.id)
    }
    if (orderFilter.value === 'unchecked') return o.status === '正常' && !o.checked
    if (orderFilter.value === 'void') return o.status === '已退单'
    return true
  })
)

const filteredOrdersSummary = computed(() => {
  let sales = 0
  let consume = 0
  let commission = 0
  for (const o of displayedOrders.value) {
    if (o.status !== '正常') continue
    if (isAdm.value || o.staff_user_id === store.authUser?.id) {
      sales += Number(o.sales_amount || 0)
      consume += Number(o.card_consume_amount || 0)
      commission += Number(o.commission_amount || 0)
    }
  }
  return { sales, consume, commission }
})

const displayedAppointments = computed(() =>
  store.appointments.filter((a) => (appointFilter.value === 'pending' ? a.status === '待到店' : true))
)

const staffPerformanceRows = computed(() =>
  store.config.staff_list.map((st) => {
    const ords = store.orders.filter(
      (o) => o.status === '正常' && (o.staff_id === st.id || o.staff_name === st.name) && inSelectedRange(o.created_at)
    )
    return {
      ...st,
      sales: ords.reduce((s, o) => s + Number(o.sales_amount || 0), 0),
      consume: ords.reduce((s, o) => s + Number(o.card_consume_amount || 0), 0),
      commission: ords.reduce((s, o) => s + Number(o.commission_amount || 0), 0)
    }
  })
)

function openOrderWith(opts = {}) {
  if (!hasScope('can_bill')) {
    showToast('当前账号无开单权限')
    return
  }
  orderDrawer.memberId = opts.memberId || ''
  orderDrawer.orderType = opts.orderType || 'consume_card'
  orderDrawer.cardId = opts.cardId || ''
  orderDrawer.visible = true
}

function openMemberDetail(memberId, autoNote = false) {
  memberModal.memberId = memberId
  memberModal.autoNote = autoNote
  memberModal.visible = true
}

function openSignModal(order) {
  signModal.order = order
  signModal.visible = true
}

async function onSignatureConfirmed(dataUrl) {
  try {
    if (signModal.order) {
      await saveOrderSignature(signModal.order.id, dataUrl)
    }
    signModal.visible = false
  } catch (err) {
    showToast(err?.message || '签字保存失败')
  }
}

function jumpUnsignedOrders() {
  activeTab.value = 'records'
  recordSubTab.value = 'orders'
  orderFilter.value = 'unsigned'
}

function openQuickNotePicker() {
  if (!hasScope('can_note')) {
    showToast('当前账号无服务小记权限')
    return
  }
  showNoteMemberPicker.value = true
}

async function confirmVoidOrder(o) {
  if (!isAdm.value) return
  if (window.confirm(`确定退单「${o.member_name} - ${o.title}」并原路退回卡资产吗？`)) {
    try {
      await voidSalonOrder(o.id)
    } catch (err) {
      showToast(err?.message || '退单失败')
    }
  }
}

// -------- 新增顾客 --------
const addMemForm = reactive({
  name: '',
  phone: '',
  level: '白银',
  birthday: '',
  allergy_note: '',
  hasLegacyAsset: false,
  balance: 0,
  debt: 0,
  legacyCardName: '',
  legacyRemain: 0,
  legacyUnit: 198
})

function openAddMemberModal() {
  addMemForm.name = ''
  addMemForm.phone = ''
  addMemForm.level = '白银'
  addMemForm.birthday = ''
  addMemForm.allergy_note = ''
  addMemForm.hasLegacyAsset = false
  addMemForm.balance = 0
  addMemForm.debt = 0
  addMemForm.legacyCardName = ''
  addMemForm.legacyRemain = 0
  addMemForm.legacyUnit = 198
  showAddMember.value = true
}

async function submitNewMember() {
  try {
    const cards = []
    if (isAdm.value && addMemForm.hasLegacyAsset && addMemForm.legacyCardName.trim() && addMemForm.legacyRemain > 0) {
      const rem = Number(addMemForm.legacyRemain)
      const unit = Number(addMemForm.legacyUnit || 0)
      cards.push({
        cardId: genId('mc'),
        name: addMemForm.legacyCardName.trim(),
        totalTimes: rem,
        remainTimes: rem,
        totalPrice: Math.round(rem * unit * 100) / 100,
        unitPrice: unit,
        handFee: 35,
        openedAt: new Date().toISOString()
      })
    }
    await createNewMember({
      name: addMemForm.name,
      phone: addMemForm.phone,
      level: isAdm.value ? addMemForm.level : '普通',
      birthday: addMemForm.birthday,
      allergy_note: addMemForm.allergy_note,
      balance: isAdm.value && addMemForm.hasLegacyAsset ? addMemForm.balance : 0,
      debt: isAdm.value && addMemForm.hasLegacyAsset ? addMemForm.debt : 0,
      cards
    })
    showAddMember.value = false
  } catch (err) {
    showToast(err?.message || '建档失败')
  }
}

// -------- 新增预约 --------
const aptForm = reactive({
  memberId: '',
  memberName: '',
  memberPhone: '',
  appointDate: todayStr(),
  appointTime: '14:30',
  serviceName: '',
  staffName: '不指定',
  remark: ''
})

function openNewAppointModal(presetMem = null) {
  if (!hasScope('can_appoint')) {
    showToast('当前账号无预约权限')
    return
  }
  aptForm.appointDate = todayStr()
  aptForm.appointTime = '14:30'
  aptForm.serviceName = store.config.services[0]?.name || '深层超微小气泡清洁'
  aptForm.staffName = store.profile?.display_name || '不指定'
  aptForm.remark = ''
  if (presetMem && presetMem.id) {
    aptForm.memberId = presetMem.id
    aptForm.memberName = presetMem.name
    aptForm.memberPhone = ''
  } else {
    aptForm.memberId = store.members[0]?.id || ''
    aptForm.memberName = store.members[0]?.name || ''
    aptForm.memberPhone = ''
  }
  showAppointModal.value = true
}

function onAptMemberSelect() {
  const m = store.members.find((x) => x.id === aptForm.memberId)
  if (m) {
    aptForm.memberName = m.name
    aptForm.memberPhone = ''
  }
}

async function submitNewAppoint() {
  try {
    await createAppointment({ ...aptForm })
    showAppointModal.value = false
  } catch (err) {
    showToast(err?.message || '预约登记失败')
  }
}

async function arriveAndBill(apt) {
  try {
    await updateAppointmentStatus(apt.id, '已到店开单')
    if (hasScope('can_bill')) {
      const matched = store.members.find((m) => m.id === apt.member_id)
      openOrderWith({
        memberId: matched?.id || '',
        orderType: matched && activeCardsCount(matched) > 0 ? 'consume_card' : 'single'
      })
    }
  } catch (err) {
    showToast(err?.message || '更新失败')
  }
}

// -------- 店长专属：账号角色与权限绑定 --------
const bindForm = reactive({
  targetUserId: '',
  role: 'staff',
  displayName: '',
  staffId: '',
  memberId: '',
  active: true,
  can_bill: true,
  can_note: true,
  can_appoint: true
})

function prefillBindingEdit(up) {
  bindForm.targetUserId = up.user_id
  bindForm.role = up.role
  bindForm.displayName = up.display_name || ''
  bindForm.staffId = up.staff_id || ''
  bindForm.memberId = up.member_id || ''
  bindForm.active = up.active !== false
  bindForm.can_bill = Boolean(up.permissions?.can_bill)
  bindForm.can_note = Boolean(up.permissions?.can_note)
  bindForm.can_appoint = Boolean(up.permissions?.can_appoint)
}

async function submitUserBinding() {
  try {
    if (!bindForm.targetUserId.trim()) {
      showToast('请粘贴目标账号 UUID')
      return
    }
    await adminUpsertUserProfile({
      targetUserId: bindForm.targetUserId.trim(),
      role: bindForm.role,
      displayName: bindForm.displayName.trim(),
      staffId: bindForm.staffId,
      memberId: bindForm.memberId,
      active: bindForm.active,
      permissions: {
        can_bill: bindForm.role === 'customer' ? false : bindForm.can_bill,
        can_note: bindForm.role === 'customer' ? false : bindForm.can_note,
        can_appoint: bindForm.role === 'customer' ? false : bindForm.can_appoint
      }
    })
    bindForm.targetUserId = ''
    bindForm.displayName = ''
  } catch (err) {
    showToast(err?.message || '绑定保存失败')
  }
}

// -------- 店长专属：项目与卡项管理 --------
const newTpl = reactive({ name: '', type: 'times', price: null, totalTimes: 10, creditAmount: null, handFee: 40 })
const newSrv = reactive({ name: '', price: null, handFee: 30 })

async function addCardTemplate() {
  if (!newTpl.name.trim() || !newTpl.price) {
    showToast('请填写套餐名称与售价')
    return
  }
  const nextList = [
    {
      id: genId('tpl'),
      name: newTpl.name.trim(),
      type: newTpl.type,
      price: Number(newTpl.price),
      totalTimes: newTpl.type === 'times' ? Number(newTpl.totalTimes || 10) : 0,
      creditAmount: newTpl.type === 'balance' ? Number(newTpl.creditAmount || newTpl.price) : 0,
      handFee: newTpl.type === 'times' ? Number(newTpl.handFee || 35) : 0,
      salesRate: newTpl.type === 'balance' ? Number(newTpl.handFee || 8) : 8
    },
    ...store.config.card_templates
  ]
  await saveSalonConfig({ card_templates: nextList })
  newTpl.name = ''
  newTpl.price = null
}

async function removeCardTemplate(idx) {
  const nextList = [...store.config.card_templates]
  nextList.splice(idx, 1)
  await saveSalonConfig({ card_templates: nextList })
}

async function addServiceItem() {
  if (!newSrv.name.trim() || !newSrv.price) {
    showToast('请填写项目名称和价格')
    return
  }
  const nextList = [
    {
      id: genId('srv'),
      name: newSrv.name.trim(),
      price: Number(newSrv.price),
      handFee: Number(newSrv.handFee || 30),
      duration: 60
    },
    ...store.config.services
  ]
  await saveSalonConfig({ services: nextList })
  newSrv.name = ''
  newSrv.price = null
}

async function removeServiceItem(idx) {
  const nextList = [...store.config.services]
  nextList.splice(idx, 1)
  await saveSalonConfig({ services: nextList })
}

// -------- 店长专属：员工名单与门店信息 --------
const newStaffName = ref('')
const newStaffRate = ref(8)

async function addStaffMember() {
  if (!newStaffName.value.trim()) {
    showToast('请输入员工姓名')
    return
  }
  const nextStaff = [
    ...store.config.staff_list,
    {
      id: genId('st'),
      name: newStaffName.value.trim(),
      role: 'staff',
      salesRate: Number(newStaffRate.value || 8),
      consumeRate: 10
    }
  ]
  await saveSalonConfig({ staff_list: nextStaff })
  newStaffName.value = ''
}

async function removeStaff(id) {
  const nextStaff = store.config.staff_list.filter((s) => s.id !== id)
  await saveSalonConfig({ staff_list: nextStaff })
}

const shopForm = reactive({ shop_name: '', shop_phone: '', shop_address: '', notice: '' })
watch(showShopEditModal, (val) => {
  if (val) {
    shopForm.shop_name = store.config.shop_name
    shopForm.shop_phone = store.config.shop_phone
    shopForm.shop_address = store.config.shop_address
    shopForm.notice = store.config.notice
  }
})

async function saveShopInfo() {
  await saveSalonConfig({ ...shopForm })
  showShopEditModal.value = false
}

// -------- 店长专属：导出与本地升级备份导入 --------
function exportAllExcel() {
  if (!isAdm.value) return
  const dt = todayStr()
  downloadCsv(
    `${store.config.shop_name}_会员资产档案_${dt}.csv`,
    ['会员编号', '姓名', '手机号', '等级', '储值余额(元)', '待收尾款(元)', '名下有效次卡明细', '上次到店时间'],
    store.members.map((m) => [
      m.member_no || '',
      m.name,
      m.phone,
      m.level,
      m.balance,
      m.debt,
      (m.cards || []).map((c) => `${c.name}(余${c.remainTimes}/${c.totalTimes}次)`).join('；'),
      formatDateTime(m.last_visit_at)
    ])
  )
  setTimeout(() => {
    downloadCsv(
      `${store.config.shop_name}_订单与提成流水_${dt}.csv`,
      ['单号', '时间', '顾客', '单据内容', '销售业绩(元)', '耗卡金额(元)', '实收金额(元)', '美容师', '提成(元)', '签字状态', '单据状态'],
      store.orders.map((o) => [
        o.order_no,
        formatDateTime(o.created_at),
        o.member_name,
        o.title,
        o.sales_amount,
        o.card_consume_amount,
        o.paid_amount,
        o.staff_name,
        o.commission_amount ?? '',
        o.signed ? '已签字' : '未签字',
        o.status
      ])
    )
  }, 350)
  showToast('已导出账本表格')
}

function exportFullJson() {
  if (!isAdm.value) return
  const payload = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      config: store.config,
      members: store.members,
      orders: store.orders,
      service_notes: store.service_notes,
      appointments: store.appointments
    },
    null,
    2
  )
  const blob = new Blob([payload], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${store.config.shop_name}_全量备份_${todayStr()}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  showToast('备份包已导出')
}

function importLegacyJson(e) {
  const file = e.target.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = (ev) => {
    try {
      const data = JSON.parse(ev.target.result)
      adminImportLegacyJsonToLocal(data)
    } catch (err) {
      showToast(err?.message || '导入失败')
    }
  }
  reader.readAsText(file)
  e.target.value = ''
}
</script>
