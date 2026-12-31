-- ============================================================================
-- 示例美业 · 美业会员与店务系统 (v2 安全架构版：独立 Auth 账号 + 数据库强制权限 + 平滑升级)
-- 特性：
-- 1. 平滑升级：保留已有 salon_config / members / orders / service_notes / appointments 全部账本记录；
-- 2. 彻底清理：移除共享口令(admin_pin/staff_pin)、顾客查卡令牌(members.token)及所有 allow_all_* 宽松策略；
-- 3. 强制权限：匿名(anon)与未绑定账号零业务权限；店长全权管理；员工仅限授权范围开单/小记/预约（禁改配置角色、禁任意改余额或退单、禁看他人提成与完整手机号）；顾客只读本人公开资料（禁读其他顾客、内部备注、签名图、退单快照、隐藏照片）。
-- ============================================================================

-- ==================== 1. 基础表创建与已有旧表平滑升级 ====================

create table if not exists public.salon_config (
  id text primary key default 'main',
  shop_name text not null default '示例美业',
  shop_phone text default '10000000007',
  shop_address text default '示例美业美学中心',
  notice text default '欢迎光临示例美业！请使用您的专属账号登录查看会员卡余额与疗程余次。',
  services jsonb not null default '[]'::jsonb,
  card_templates jsonb not null default '[]'::jsonb,
  staff_list jsonb not null default '[]'::jsonb,
  updated_at timestamptz default now()
);

-- 旧版升级：移除共享口令列（保留店名、项目菜单、卡项套餐等配置）
alter table public.salon_config drop column if exists admin_pin cascade;
alter table public.salon_config drop column if exists staff_pin cascade;

create table if not exists public.members (
  id text primary key,
  member_no text,
  name text not null,
  phone text not null,
  gender text default '女',
  level text default '白银',
  balance numeric(12,2) not null default 0,
  debt numeric(12,2) not null default 0,
  points integer not null default 0,
  birthday text default '',
  skin_tags jsonb not null default '[]'::jsonb,
  allergy_note text default '',
  remark text default '',
  cards jsonb not null default '[]'::jsonb,
  last_visit_at timestamptz,
  last_followup_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 旧版升级：移除顾客免登录令牌索引与 token 列（保留全部顾客余额、欠款与次卡资产）
drop index if exists public.idx_members_token;
alter table public.members drop column if exists token cascade;
create index if not exists idx_members_phone on public.members(phone);

create table if not exists public.orders (
  id text primary key,
  order_no text not null,
  member_id text not null,
  member_name text not null,
  member_phone text default '',
  order_type text not null,
  title text not null,
  items jsonb not null default '[]'::jsonb,
  sales_amount numeric(12,2) not null default 0,
  card_consume_amount numeric(12,2) not null default 0,
  paid_amount numeric(12,2) not null default 0,
  debt_delta numeric(12,2) not null default 0,
  pay_method text default '会员卡扣减',
  staff_id text default '',
  staff_name text default '店长',
  staff_user_id uuid,
  commission_amount numeric(12,2) not null default 0,
  companion_count integer not null default 1,
  arrived boolean not null default true,
  checked boolean not null default false,
  status text not null default '正常',
  need_sign boolean not null default true,
  signed boolean not null default false,
  signature_data text default '',
  signed_at timestamptz,
  remark text default '',
  undo_snapshot jsonb,
  created_at timestamptz default now()
);

alter table public.orders add column if not exists staff_user_id uuid;
create index if not exists idx_orders_member_id on public.orders(member_id);
create index if not exists idx_orders_staff_user_id on public.orders(staff_user_id);
create index if not exists idx_orders_created_at on public.orders(created_at desc);

create table if not exists public.service_notes (
  id text primary key,
  member_id text not null,
  member_name text not null,
  service_name text default '',
  staff_name text default '店长',
  staff_user_id uuid,
  public_advice text default '',
  private_note text default '',
  photos jsonb not null default '[]'::jsonb,
  customer_visible_photos boolean not null default true,
  created_at timestamptz default now()
);

alter table public.service_notes add column if not exists staff_user_id uuid;
create index if not exists idx_notes_member_id on public.service_notes(member_id);

create table if not exists public.appointments (
  id text primary key,
  member_id text default '',
  member_name text not null,
  member_phone text not null,
  service_name text not null,
  staff_name text default '不指定',
  staff_user_id uuid,
  appoint_date text not null,
  appoint_time text not null,
  source text default '店员登记',
  status text not null default '待到店',
  remark text default '',
  created_at timestamptz default now()
);

alter table public.appointments add column if not exists staff_user_id uuid;
create index if not exists idx_appointments_date on public.appointments(appoint_date);

-- Auth 独立账号角色与授权范围绑定表
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'staff', 'customer')),
  display_name text not null default '',
  staff_id text default '',
  member_id text references public.members(id) on delete set null,
  active boolean not null default true,
  permissions jsonb not null default '{"can_bill": true, "can_note": true, "can_appoint": true}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint chk_customer_member_binding check (
    (role = 'customer' and member_id is not null) or (role in ('admin', 'staff'))
  )
);

create unique index if not exists idx_user_profiles_unique_member
  on public.user_profiles(member_id)
  where role = 'customer' and member_id is not null;

-- ==================== 2. 清理旧版宽松策略与收缩基础表权限 ====================

drop policy if exists "allow_all_salon_config" on public.salon_config;
drop policy if exists "allow_all_members" on public.members;
drop policy if exists "allow_all_orders" on public.orders;
drop policy if exists "allow_all_service_notes" on public.service_notes;
drop policy if exists "allow_all_appointments" on public.appointments;

drop policy if exists "admin_all_salon_config" on public.salon_config;
drop policy if exists "admin_all_members" on public.members;
drop policy if exists "admin_all_orders" on public.orders;
drop policy if exists "admin_all_service_notes" on public.service_notes;
drop policy if exists "admin_all_appointments" on public.appointments;
drop policy if exists "self_or_admin_select_profiles" on public.user_profiles;
drop policy if exists "admin_manage_profiles" on public.user_profiles;

alter table public.salon_config enable row level security;
alter table public.user_profiles enable row level security;
alter table public.members enable row level security;
alter table public.orders enable row level security;
alter table public.service_notes enable row level security;
alter table public.appointments enable row level security;

-- 撤销 PUBLIC 与 anon 对所有底层表的一切权限
revoke all on table
  public.salon_config,
  public.user_profiles,
  public.members,
  public.orders,
  public.service_notes,
  public.appointments
from public, anon, authenticated;

-- 仅授予 authenticated 基础表访问入口，具体行权限由下方严格店长专属 RLS 拦截
grant select, insert, update, delete on table
  public.salon_config,
  public.user_profiles,
  public.members,
  public.orders,
  public.service_notes,
  public.appointments
to authenticated;

-- ==================== 3. 核心鉴权与脱敏辅助函数 ====================

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select up.role
  from public.user_profiles up
  where up.user_id = auth.uid()
    and up.active = true
  limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_user_role() = 'admin', false);
$$;

create or replace function public.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_user_role() = 'staff', false);
$$;

create or replace function public.has_staff_scope(p_scope text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when public.is_admin() then true
    when public.is_active_staff() then coalesce(
      (
        select (up.permissions ->> p_scope)::boolean
        from public.user_profiles up
        where up.user_id = auth.uid() and up.active = true
        limit 1
      ),
      false
    )
    else false
  end;
$$;

create or replace function public.current_customer_member_id()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select up.member_id
  from public.user_profiles up
  where up.user_id = auth.uid()
    and up.active = true
    and up.role = 'customer'
  limit 1;
$$;

create or replace function public.mask_phone_sql(p_phone text)
returns text
language sql
immutable
as $$
  select case
    when p_phone is null or btrim(p_phone) = '' then ''
    when char_length(btrim(p_phone)) >= 7 then
      substr(btrim(p_phone), 1, 3) || '****' || right(btrim(p_phone), 4)
    else '***'
  end;
$$;

revoke all on function public.current_user_role() from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_active_staff() from public, anon;
revoke all on function public.has_staff_scope(text) from public, anon;
revoke all on function public.current_customer_member_id() from public, anon;
revoke all on function public.mask_phone_sql(text) from public, anon;

grant execute on function
  public.current_user_role(),
  public.is_admin(),
  public.is_active_staff(),
  public.current_customer_member_id()
to authenticated;
grant execute on function public.has_staff_scope(text) to authenticated;
grant execute on function public.mask_phone_sql(text) to authenticated;

-- ==================== 4. 底层表严格 RLS 策略（非店长禁止直接读写底层业务表） ====================

create policy "self_or_admin_select_profiles"
  on public.user_profiles
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy "admin_manage_profiles"
  on public.user_profiles
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "admin_all_salon_config"
  on public.salon_config
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "admin_all_members"
  on public.members
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "admin_all_orders"
  on public.orders
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "admin_all_service_notes"
  on public.service_notes
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "admin_all_appointments"
  on public.appointments
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ==================== 5. 角色隔离只读安全视图（列级裁剪 + 字段脱敏） ====================

-- 5.1 当前登录用户本人角色档案视图
create or replace view public.v_my_profile
with (security_barrier = true)
as
select
  up.user_id,
  up.role,
  up.display_name,
  up.staff_id,
  up.member_id,
  up.active,
  up.permissions
from public.user_profiles up
where up.user_id = auth.uid()
  and up.active = true;

-- 5.2 门店公开与业务目录视图（仅已绑定角色的店长/员工/顾客可读；非店长隐藏员工提成比例配置）
create or replace view public.v_salon_catalog
with (security_barrier = true)
as
select
  sc.id,
  sc.shop_name,
  sc.shop_phone,
  sc.shop_address,
  sc.notice,
  sc.services,
  case
    when public.current_user_role() in ('admin', 'staff') then sc.card_templates
    else '[]'::jsonb
  end as card_templates,
  case
    when public.is_admin() then sc.staff_list
    else coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', elem ->> 'id',
            'name', elem ->> 'name',
            'role', coalesce(elem ->> 'role', 'staff')
          )
        )
        from jsonb_array_elements(sc.staff_list) as elem
      ),
      '[]'::jsonb
    )
  end as staff_list,
  sc.updated_at
from public.salon_config sc
where sc.id = 'main'
  and public.current_user_role() in ('admin', 'staff', 'customer');

-- 5.3 店务端顾客视图（仅店长与在职员工可读；员工端在数据库层强制脱敏手机号！）
create or replace view public.v_staff_members
with (security_barrier = true)
as
select
  m.id,
  m.member_no,
  m.name,
  case
    when public.is_admin() then m.phone
    else public.mask_phone_sql(m.phone)
  end as phone,
  m.gender,
  m.level,
  m.balance,
  m.debt,
  m.points,
  m.birthday,
  m.skin_tags,
  m.allergy_note,
  m.remark,
  m.cards,
  m.last_visit_at,
  m.last_followup_at,
  m.created_at,
  m.updated_at
from public.members m
where public.is_admin()
   or public.has_staff_scope('can_bill')
   or public.has_staff_scope('can_note')
   or public.has_staff_scope('can_appoint');

-- 5.4 店务端订单视图（仅店长与获授 can_bill 权限的在职员工可读；员工仅能见本人订单提成与签名，他人提成返回 NULL，退单快照仅店长可见）
create or replace view public.v_staff_orders
with (security_barrier = true)
as
select
  o.id,
  o.order_no,
  o.member_id,
  o.member_name,
  case
    when public.is_admin() then o.member_phone
    else public.mask_phone_sql(o.member_phone)
  end as member_phone,
  o.order_type,
  o.title,
  o.items,
  o.sales_amount,
  o.card_consume_amount,
  o.paid_amount,
  o.debt_delta,
  o.pay_method,
  o.staff_id,
  o.staff_name,
  o.staff_user_id,
  case
    when public.is_admin() or o.staff_user_id = auth.uid() then o.commission_amount
    else null
  end as commission_amount,
  o.companion_count,
  o.arrived,
  o.checked,
  o.status,
  o.need_sign,
  o.signed,
  case
    when public.is_admin() or o.staff_user_id = auth.uid() then o.signature_data
    else null
  end as signature_data,
  o.signed_at,
  o.remark,
  case
    when public.is_admin() then o.undo_snapshot
    else null
  end as undo_snapshot,
  o.created_at
from public.orders o
where public.is_admin() or public.has_staff_scope('can_bill');

-- 5.5 店务端服务小记视图（仅店长与获授 can_note 权限的在职员工可读）
create or replace view public.v_staff_service_notes
with (security_barrier = true)
as
select
  n.id,
  n.member_id,
  n.member_name,
  n.service_name,
  n.staff_name,
  n.staff_user_id,
  n.public_advice,
  n.private_note,
  n.photos,
  n.customer_visible_photos,
  n.created_at
from public.service_notes n
where public.is_admin() or public.has_staff_scope('can_note');

-- 5.6 店务端预约排期视图（仅店长与获授 can_appoint 权限的在职员工可读；员工端手机号强制脱敏）
create or replace view public.v_staff_appointments
with (security_barrier = true)
as
select
  a.id,
  a.member_id,
  a.member_name,
  case
    when public.is_admin() then a.member_phone
    else public.mask_phone_sql(a.member_phone)
  end as member_phone,
  a.service_name,
  a.staff_name,
  a.staff_user_id,
  a.appoint_date,
  a.appoint_time,
  a.source,
  a.status,
  a.remark,
  a.created_at
from public.appointments a
where public.is_admin() or public.has_staff_scope('can_appoint');

-- 5.7 顾客本人只读会员资料视图（物理剔除 remark/allergy_note 等内部字段，且严格限定本人 member_id）
create or replace view public.v_customer_me
with (security_barrier = true)
as
select
  m.id,
  m.member_no,
  m.name,
  public.mask_phone_sql(m.phone) as phone,
  m.gender,
  m.level,
  m.balance,
  m.debt,
  m.points,
  m.birthday,
  m.skin_tags,
  m.cards,
  m.last_visit_at
from public.members m
where public.current_user_role() = 'customer'
  and m.id = public.current_customer_member_id();

-- 5.8 顾客本人只读消费明细视图（物理剔除 signature_data 签名图、undo_snapshot 退单快照、remark 内部备注、commission_amount 员工提成）
create or replace view public.v_customer_orders
with (security_barrier = true)
as
select
  o.id,
  o.order_no,
  o.member_id,
  o.order_type,
  o.title,
  o.items,
  o.sales_amount,
  o.card_consume_amount,
  o.paid_amount,
  o.debt_delta,
  o.pay_method,
  o.staff_name,
  o.status,
  o.need_sign,
  o.signed,
  o.signed_at,
  o.created_at
from public.orders o
where public.current_user_role() = 'customer'
  and o.member_id = public.current_customer_member_id();

-- 5.9 顾客本人只读护肤嘱咐视图（物理剔除 private_note 内部跟进备注；隐藏照片自动返回空数组 []，纯内部备注记录不返回）
create or replace view public.v_customer_service_notes
with (security_barrier = true)
as
select
  n.id,
  n.member_id,
  n.service_name,
  n.staff_name,
  n.public_advice,
  case
    when n.customer_visible_photos then n.photos
    else '[]'::jsonb
  end as photos,
  n.created_at
from public.service_notes n
where public.current_user_role() = 'customer'
  and n.member_id = public.current_customer_member_id()
  and (
    coalesce(btrim(n.public_advice), '') <> ''
    or (n.customer_visible_photos = true and jsonb_array_length(coalesce(n.photos, '[]'::jsonb)) > 0)
  );

-- 5.10 顾客本人只读预约记录视图（物理剔除门店内部 remark）
create or replace view public.v_customer_appointments
with (security_barrier = true)
as
select
  a.id,
  a.member_id,
  a.service_name,
  a.staff_name,
  a.appoint_date,
  a.appoint_time,
  a.status,
  a.created_at
from public.appointments a
where public.current_user_role() = 'customer'
  and a.member_id = public.current_customer_member_id();

revoke all on table
  public.v_my_profile,
  public.v_salon_catalog,
  public.v_staff_members,
  public.v_staff_orders,
  public.v_staff_service_notes,
  public.v_staff_appointments,
  public.v_customer_me,
  public.v_customer_orders,
  public.v_customer_service_notes,
  public.v_customer_appointments
from public, anon;

grant select on table
  public.v_my_profile,
  public.v_salon_catalog,
  public.v_staff_members,
  public.v_staff_orders,
  public.v_staff_service_notes,
  public.v_staff_appointments,
  public.v_customer_me,
  public.v_customer_orders,
  public.v_customer_service_notes,
  public.v_customer_appointments
to authenticated;

-- ==================== 6. 受控业务事务 RPC（数据库强制校验角色与授权范围） ====================

-- 6.1 彻底删除普通用户可调用的首任店长自助初始化函数（迁移清理全部旧函数签名）
-- 安全规范：首任店长必须由控制台操作人在 SQL 编辑器中使用已核验的 Auth UUID 显式绑定：
--   insert into public.salon_config (id) values ('main') on conflict (id) do nothing;
--   insert into public.user_profiles (user_id, role, display_name, staff_id)
--   values ('<已核验的首任店长_Auth_UUID>', 'admin', '店长', 'st_1');
drop function if exists public.rpc_bootstrap_first_admin(text);
drop function if exists public.rpc_bootstrap_first_admin();

-- 6.2 店长管理绑定账号角色与员工授权范围（员工与顾客严禁调用）
create or replace function public.rpc_admin_upsert_user_profile(
  p_target_user_id uuid,
  p_role text,
  p_display_name text,
  p_staff_id text default '',
  p_member_id text default null,
  p_active boolean default true,
  p_permissions jsonb default '{"can_bill": true, "can_note": true, "can_appoint": true}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception '权限拒绝：仅店长可管理账号角色与授权范围';
  end if;
  if p_target_user_id = auth.uid() and (p_role <> 'admin' or coalesce(p_active, true) = false) then
    raise exception '安全保护：不能降级或停用当前店长本人账号';
  end if;
  if p_role not in ('admin', 'staff', 'customer') then
    raise exception '无效角色类型';
  end if;
  if p_role = 'customer' and (p_member_id is null or btrim(p_member_id) = '') then
    raise exception '顾客账号必须关联具体会员档案 member_id';
  end if;

  insert into public.user_profiles (
    user_id, role, display_name, staff_id, member_id, active, permissions, updated_at
  )
  values (
    p_target_user_id,
    p_role,
    coalesce(btrim(p_display_name), ''),
    coalesce(p_staff_id, ''),
    case when p_role = 'customer' then p_member_id else null end,
    coalesce(p_active, true),
    coalesce(p_permissions, '{"can_bill": true, "can_note": true, "can_appoint": true}'::jsonb),
    now()
  )
  on conflict (user_id) do update
    set role = excluded.role,
        display_name = excluded.display_name,
        staff_id = excluded.staff_id,
        member_id = excluded.member_id,
        active = excluded.active,
        permissions = excluded.permissions,
        updated_at = now();

  return jsonb_build_object('ok', true, 'user_id', p_target_user_id, 'role', p_role);
end;
$$;

-- 6.3 店长保存店务配置（员工与顾客严禁调用）
create or replace function public.rpc_admin_save_config(
  p_shop_name text,
  p_shop_phone text,
  p_shop_address text,
  p_notice text,
  p_services jsonb,
  p_card_templates jsonb,
  p_staff_list jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception '权限拒绝：仅店长可修改店务配置、护理项目与卡项套餐';
  end if;

  insert into public.salon_config (
    id, shop_name, shop_phone, shop_address, notice, services, card_templates, staff_list, updated_at
  )
  values (
    'main',
    coalesce(nullif(btrim(p_shop_name), ''), '示例美业'),
    coalesce(p_shop_phone, ''),
    coalesce(p_shop_address, ''),
    coalesce(p_notice, ''),
    coalesce(p_services, '[]'::jsonb),
    coalesce(p_card_templates, '[]'::jsonb),
    coalesce(p_staff_list, '[]'::jsonb),
    now()
  )
  on conflict (id) do update
    set shop_name = excluded.shop_name,
        shop_phone = excluded.shop_phone,
        shop_address = excluded.shop_address,
        notice = excluded.notice,
        services = excluded.services,
        card_templates = excluded.card_templates,
        staff_list = excluded.staff_list,
        updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

-- 6.4 新增顾客建档（员工仅能建 0 资产新客，禁止员工借建档任意写入余额/欠款/老客余次！）
create or replace function public.rpc_create_member(
  p_id text,
  p_name text,
  p_phone text,
  p_gender text default '女',
  p_level text default '普通',
  p_birthday text default '',
  p_skin_tags jsonb default '[]'::jsonb,
  p_allergy_note text default '',
  p_remark text default '',
  p_legacy_balance numeric default 0,
  p_legacy_debt numeric default 0,
  p_legacy_cards jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_is_adm boolean := public.is_admin();
  v_id text := coalesce(nullif(btrim(p_id), ''), 'mem_' || extract(epoch from clock_timestamp())::bigint::text);
  v_no text;
  v_count int;
begin
  if not (v_is_adm or public.has_staff_scope('can_bill')) then
    raise exception '权限拒绝：当前账号无顾客建档权限';
  end if;
  if coalesce(btrim(p_name), '') = '' or coalesce(btrim(p_phone), '') = '' then
    raise exception '顾客姓名与手机号不能为空';
  end if;

  if not v_is_adm then
    if coalesce(p_legacy_balance, 0) <> 0
       or coalesce(p_legacy_debt, 0) <> 0
       or jsonb_array_length(coalesce(p_legacy_cards, '[]'::jsonb)) > 0 then
      raise exception '权限拒绝：员工不能录入或修改初始储值余额、尾款或老客卡项资产，请由店长操作';
    end if;
  end if;

  select count(*) into v_count from public.members;
  v_no := 'YR' || (1001 + v_count)::text;

  insert into public.members (
    id, member_no, name, phone, gender, level,
    balance, debt, points, birthday, skin_tags, allergy_note, remark, cards,
    last_visit_at, last_followup_at, created_at, updated_at
  )
  values (
    v_id,
    v_no,
    btrim(p_name),
    btrim(p_phone),
    coalesce(p_gender, '女'),
    case when v_is_adm then coalesce(p_level, '白银') else '普通' end,
    case when v_is_adm then coalesce(p_legacy_balance, 0) else 0 end,
    case when v_is_adm then coalesce(p_legacy_debt, 0) else 0 end,
    0,
    coalesce(p_birthday, ''),
    coalesce(p_skin_tags, '[]'::jsonb),
    coalesce(p_allergy_note, ''),
    coalesce(p_remark, ''),
    case when v_is_adm then coalesce(p_legacy_cards, '[]'::jsonb) else '[]'::jsonb end,
    now(),
    now(),
    now(),
    now()
  );

  return jsonb_build_object('ok', true, 'id', v_id, 'member_no', v_no);
end;
$$;

-- 6.5 更新顾客非资产皮肤档案与回访打卡（严禁修改手机号、等级、余额、欠款、次卡！）
create or replace function public.rpc_update_member_profile(
  p_member_id text,
  p_name text,
  p_gender text,
  p_birthday text,
  p_skin_tags jsonb,
  p_allergy_note text,
  p_remark text,
  p_mark_followup boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not (public.is_admin() or public.has_staff_scope('can_bill') or public.has_staff_scope('can_note')) then
    raise exception '权限拒绝：无会员档案维护权限';
  end if;

  update public.members
  set name = coalesce(nullif(btrim(p_name), ''), name),
      gender = coalesce(p_gender, gender),
      birthday = coalesce(p_birthday, birthday),
      skin_tags = coalesce(p_skin_tags, skin_tags),
      allergy_note = coalesce(p_allergy_note, allergy_note),
      remark = coalesce(p_remark, remark),
      last_followup_at = case when coalesce(p_mark_followup, false) then now() else last_followup_at end,
      updated_at = now()
  where id = p_member_id;

  if not found then
    raise exception '未找到该顾客档案';
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- 6.6 店长专属：调整会员手机号、等级及储值/欠款/次卡资产（员工严禁调用）
create or replace function public.rpc_admin_adjust_member_assets(
  p_member_id text,
  p_phone text,
  p_level text,
  p_balance numeric,
  p_debt numeric,
  p_points integer,
  p_cards jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception '权限拒绝：仅店长可直接调整客户手机号、等级或卡项余额资产';
  end if;

  update public.members
  set phone = coalesce(nullif(btrim(p_phone), ''), phone),
      level = coalesce(p_level, level),
      balance = coalesce(p_balance, balance),
      debt = coalesce(p_debt, debt),
      points = coalesce(p_points, points),
      cards = coalesce(p_cards, cards),
      updated_at = now()
  where id = p_member_id;

  if not found then
    raise exception '未找到该顾客档案';
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- 6.7 核心受控开单事务（数据库强制计算卡耗与余额变动；员工必须按标准卡项/项目开单，禁自定义改价赠额或卡换卡）
create or replace function public.rpc_create_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_is_adm boolean := public.is_admin();
  v_prof public.user_profiles%rowtype;
  v_cfg public.salon_config%rowtype;
  v_mem public.members%rowtype;
  v_order_type text := coalesce(p_payload ->> 'orderType', '');
  v_member_id text := coalesce(p_payload ->> 'memberId', '');
  v_pay_method text := coalesce(p_payload ->> 'payMethod', '微信收款');
  v_paid_amount numeric(12,2) := round(coalesce((p_payload ->> 'paidAmount')::numeric, 0), 2);
  v_remark text := coalesce(p_payload ->> 'remark', '');
  v_staff_id text;
  v_staff_name text;
  v_staff_user_id uuid;
  v_staff_sales_rate numeric := 8;

  v_title text := '';
  v_items jsonb := '[]'::jsonb;
  v_sales_amount numeric(12,2) := 0;
  v_consume_amount numeric(12,2) := 0;
  v_debt_delta numeric(12,2) := 0;
  v_commission numeric(12,2) := 0;
  v_snapshot jsonb := null;

  v_new_cards jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_target_card jsonb := null;
  v_old_card jsonb := null;
  v_tpl jsonb := null;
  v_srv jsonb := null;
  v_count int;
  v_unit numeric(12,2);
  v_price numeric(12,2);
  v_times int;
  v_credit numeric(12,2);
  v_new_card_id text;
  v_order_id text := coalesce(nullif(p_payload ->> 'id', ''), 'ord_' || extract(epoch from clock_timestamp())::bigint::text || '_' || substr(md5(random()::text), 1, 5));
  v_order_no text;
  v_ord_cnt int;
begin
  if not (v_is_adm or public.has_staff_scope('can_bill')) then
    raise exception '权限拒绝：当前账号无开单收银权限';
  end if;

  select * into v_prof from public.user_profiles where user_id = v_uid and active = true;
  select * into v_cfg from public.salon_config where id = 'main';
  if not found then
    raise exception '门店配置尚未初始化';
  end if;

  select * into v_mem from public.members where id = v_member_id for update;
  if not found then
    raise exception '未找到指定顾客档案';
  end if;

  if v_is_adm then
    v_staff_id := coalesce(nullif(p_payload ->> 'staffId', ''), v_prof.staff_id, 'st_1');
    v_staff_name := coalesce(nullif(p_payload ->> 'staffName', ''), v_prof.display_name, '店长');
    v_staff_user_id := coalesce((p_payload ->> 'staffUserId')::uuid, v_uid);
  else
    -- 员工开单强制绑定本人身份，禁止冒用其他员工身份
    v_staff_id := coalesce(nullif(v_prof.staff_id, ''), 'staff');
    v_staff_name := coalesce(nullif(v_prof.display_name, ''), '店员');
    v_staff_user_id := v_uid;
  end if;

  select coalesce((el ->> 'salesRate')::numeric, 8)
    into v_staff_sales_rate
  from jsonb_array_elements(v_cfg.staff_list) el
  where (el ->> 'id') = v_staff_id
  limit 1;
  v_staff_sales_rate := coalesce(v_staff_sales_rate, 8);

  -- 分支 1：耗卡消次
  if v_order_type = 'consume_card' then
    v_count := greatest(1, coalesce((p_payload ->> 'consumeCount')::int, 1));
    for v_elem in select value from jsonb_array_elements(v_mem.cards)
    loop
      if (v_elem ->> 'cardId') = (p_payload ->> 'cardId') then
        v_target_card := v_elem;
        if coalesce((v_elem ->> 'remainTimes')::int, 0) < v_count then
          raise exception '该疗程次卡剩余次数不足';
        end if;
        v_new_cards := v_new_cards || jsonb_build_array(
          jsonb_set(v_elem, '{remainTimes}', to_jsonb(((v_elem ->> 'remainTimes')::int - v_count)))
        );
      else
        v_new_cards := v_new_cards || jsonb_build_array(v_elem);
      end if;
    end loop;

    if v_target_card is null then
      raise exception '未找到要扣减的疗程次卡';
    end if;

    v_unit := round(
      coalesce(
        (v_target_card ->> 'unitPrice')::numeric,
        (v_target_card ->> 'totalPrice')::numeric / greatest(1, (v_target_card ->> 'totalTimes')::int)
      ),
      2
    );
    v_consume_amount := round(v_unit * v_count, 2);
    v_sales_amount := 0;
    v_paid_amount := 0;
    v_debt_delta := 0;
    v_pay_method := '疗程次卡扣次';
    v_commission := case
      when v_is_adm and (p_payload ? 'commissionAmount') then round((p_payload ->> 'commissionAmount')::numeric, 2)
      else round(coalesce((v_target_card ->> 'handFee')::numeric, 35) * v_count, 2)
    end;
    v_title := '耗卡：' || (v_target_card ->> 'name') || ' ×' || v_count::text || '次 (余' || (((v_target_card ->> 'remainTimes')::int - v_count))::text || '次)';
    v_items := jsonb_build_array(jsonb_build_object('name', (v_target_card ->> 'name') || ' (耗' || v_count::text || '次)', 'qty', v_count, 'price', v_unit));
    v_snapshot := jsonb_build_object('type', 'consume_card', 'cardId', (v_target_card ->> 'cardId'), 'count', v_count);
    v_mem.cards := v_new_cards;

  -- 分支 2：办卡 / 储值
  elsif v_order_type = 'open_card' then
    select el into v_tpl
    from jsonb_array_elements(v_cfg.card_templates) el
    where (el ->> 'id') = (p_payload ->> 'templateId')
    limit 1;

    if v_tpl is null then
      raise exception '未找到指定的标准卡项套餐';
    end if;

    v_price := round(coalesce((p_payload ->> 'customPrice')::numeric, (v_tpl ->> 'price')::numeric), 2);
    if not v_is_adm then
      if v_price <> round((v_tpl ->> 'price')::numeric, 2) then
        raise exception '权限拒绝：员工办卡须按门店标准套餐价执行，自定义改价需店长操作';
      end if;
    end if;
    if v_paid_amount < 0 or v_paid_amount > v_price then
      raise exception '实收金额不合法';
    end if;

    v_sales_amount := v_price;
    v_debt_delta := greatest(0, round(v_price - v_paid_amount, 2));
    v_mem.debt := round(v_mem.debt + v_debt_delta, 2);
    v_mem.points := v_mem.points + floor(v_paid_amount / 10)::int;

    v_commission := case
      when v_is_adm and (p_payload ? 'commissionAmount') then round((p_payload ->> 'commissionAmount')::numeric, 2)
      else round(v_paid_amount * (coalesce((v_tpl ->> 'salesRate')::numeric, v_staff_sales_rate) / 100.0), 2)
    end;

    if (v_tpl ->> 'type') = 'times' then
      v_times := coalesce((p_payload ->> 'customTimes')::int, (v_tpl ->> 'totalTimes')::int, 10);
      if not v_is_adm and v_times <> coalesce((v_tpl ->> 'totalTimes')::int, 10) then
        raise exception '权限拒绝：员工不能私自修改套餐包含次数，赠送次数需店长操作';
      end if;
      v_new_card_id := 'mc_' || extract(epoch from clock_timestamp())::bigint::text || '_' || substr(md5(random()::text), 1, 4);
      v_mem.cards := jsonb_build_array(
        jsonb_build_object(
          'cardId', v_new_card_id,
          'name', v_tpl ->> 'name',
          'totalTimes', v_times,
          'remainTimes', v_times,
          'totalPrice', v_price,
          'unitPrice', round(v_price / greatest(1, v_times), 2),
          'handFee', coalesce((v_tpl ->> 'handFee')::numeric, 35),
          'openedAt', now()
        )
      ) || v_mem.cards;
      v_title := '办卡：' || (v_tpl ->> 'name') || ' (' || v_times::text || '次)';
      v_items := jsonb_build_array(jsonb_build_object('name', v_tpl ->> 'name', 'qty', 1, 'price', v_price));
      v_snapshot := jsonb_build_object('type', 'open_times_card', 'cardId', v_new_card_id, 'debtDelta', v_debt_delta, 'pointsAdded', floor(v_paid_amount / 10)::int);
    else
      v_credit := round(coalesce((p_payload ->> 'customCredit')::numeric, (v_tpl ->> 'creditAmount')::numeric, v_price), 2);
      if not v_is_adm and v_credit <> round(coalesce((v_tpl ->> 'creditAmount')::numeric, (v_tpl ->> 'price')::numeric), 2) then
        raise exception '权限拒绝：员工不能私自修改储值到账金额，赠送额度需店长操作';
      end if;
      v_mem.balance := round(v_mem.balance + v_credit, 2);
      if v_credit >= 5000 and v_mem.level in ('普通', '白银') then v_mem.level := '黄金'; end if;
      if v_credit >= 10000 then v_mem.level := '黑金'; end if;
      v_title := '储值：' || (v_tpl ->> 'name') || ' (到账¥' || v_credit::text || ')';
      v_items := jsonb_build_array(jsonb_build_object('name', v_tpl ->> 'name', 'qty', 1, 'price', v_price));
      v_snapshot := jsonb_build_object('type', 'open_balance_card', 'creditAdded', v_credit, 'debtDelta', v_debt_delta, 'pointsAdded', floor(v_paid_amount / 10)::int);
    end if;

  -- 分支 3：单次项目收银 / 扣储值余额
  elsif v_order_type = 'single' then
    select el into v_srv
    from jsonb_array_elements(v_cfg.services) el
    where (el ->> 'id') = (p_payload ->> 'serviceId')
       or (el ->> 'name') = (p_payload ->> 'serviceName')
    limit 1;

    if not v_is_adm and v_srv is null then
      raise exception '权限拒绝：员工开单须选择门店标准护理项目';
    end if;

    v_price := round(coalesce((p_payload ->> 'singlePrice')::numeric, (v_srv ->> 'price')::numeric, 0), 2);
    if not v_is_adm and v_price <> round((v_srv ->> 'price')::numeric, 2) then
      raise exception '权限拒绝：员工单次收银须按标准门市价执行，改价需店长操作';
    end if;

    v_commission := case
      when v_is_adm and (p_payload ? 'commissionAmount') then round((p_payload ->> 'commissionAmount')::numeric, 2)
      else round(coalesce((v_srv ->> 'handFee')::numeric, v_price * 0.1), 2)
    end;

    if v_pay_method = '储值卡余额扣款' then
      if v_mem.balance < v_price then
        raise exception '会员储值卡余额不足';
      end if;
      v_mem.balance := round(v_mem.balance - v_price, 2);
      v_sales_amount := 0;
      v_consume_amount := v_price;
      v_paid_amount := 0;
      v_debt_delta := 0;
      v_title := '储值扣款：' || coalesce(v_srv ->> 'name', p_payload ->> 'serviceName', '单次护理');
      v_snapshot := jsonb_build_object('type', 'single_balance', 'balanceDeducted', v_price);
    else
      if v_paid_amount < 0 or v_paid_amount > v_price then
        raise exception '实收金额不合法';
      end if;
      v_sales_amount := v_price;
      v_debt_delta := greatest(0, round(v_price - v_paid_amount, 2));
      v_mem.debt := round(v_mem.debt + v_debt_delta, 2);
      v_title := '护理收银：' || coalesce(v_srv ->> 'name', p_payload ->> 'serviceName', '单次护理');
      v_snapshot := jsonb_build_object('type', 'single_cash', 'debtDelta', v_debt_delta);
    end if;
    v_items := jsonb_build_array(jsonb_build_object('name', coalesce(v_srv ->> 'name', p_payload ->> 'serviceName', '单次护理'), 'qty', 1, 'price', v_price));

  -- 分支 4：卡换卡（涉及旧卡余次清零折算资产变更，仅限店长操作）
  elsif v_order_type = 'swap_card' then
    if not v_is_adm then
      raise exception '权限拒绝：卡换卡资产置换需由店长操作';
    end if;

    select el into v_tpl
    from jsonb_array_elements(v_cfg.card_templates) el
    where (el ->> 'id') = (p_payload ->> 'newTemplateId')
      and (el ->> 'type') = 'times'
    limit 1;
    if v_tpl is null then
      raise exception '请选择有效的目标新次卡套餐';
    end if;

    for v_elem in select value from jsonb_array_elements(v_mem.cards)
    loop
      if (v_elem ->> 'cardId') = (p_payload ->> 'oldCardId') then
        v_old_card := v_elem;
        v_new_cards := v_new_cards || jsonb_build_array(jsonb_set(v_elem, '{remainTimes}', '0'::jsonb));
      else
        v_new_cards := v_new_cards || jsonb_build_array(v_elem);
      end if;
    end loop;
    if v_old_card is null then
      raise exception '未找到顾客原次卡';
    end if;

    v_price := greatest(0, round(coalesce((p_payload ->> 'swapDiffPrice')::numeric, 0), 2));
    v_debt_delta := greatest(0, round(v_price - v_paid_amount, 2));
    v_mem.debt := round(v_mem.debt + v_debt_delta, 2);
    v_sales_amount := v_price;
    v_times := coalesce((v_tpl ->> 'totalTimes')::int, 10);
    v_new_card_id := 'mc_' || extract(epoch from clock_timestamp())::bigint::text || '_' || substr(md5(random()::text), 1, 4);
    v_mem.cards := jsonb_build_array(
      jsonb_build_object(
        'cardId', v_new_card_id,
        'name', v_tpl ->> 'name',
        'totalTimes', v_times,
        'remainTimes', v_times,
        'totalPrice', round((v_tpl ->> 'price')::numeric, 2),
        'unitPrice', round((v_tpl ->> 'price')::numeric / greatest(1, v_times), 2),
        'handFee', coalesce((v_tpl ->> 'handFee')::numeric, 35),
        'openedAt', now()
      )
    ) || v_new_cards;
    v_commission := round(coalesce((p_payload ->> 'commissionAmount')::numeric, v_paid_amount * (v_staff_sales_rate / 100.0)), 2);
    v_title := (v_old_card ->> 'name') || ' -> ' || (v_tpl ->> 'name') || '(卡换卡)';
    v_items := jsonb_build_array(jsonb_build_object('name', v_title, 'qty', 1, 'price', round((v_tpl ->> 'price')::numeric, 2)));
    v_snapshot := jsonb_build_object(
      'type', 'swap_card',
      'oldCardId', v_old_card ->> 'cardId',
      'oldRemain', (v_old_card ->> 'remainTimes')::int,
      'newCardId', v_new_card_id,
      'debtDelta', v_debt_delta
    );

  -- 分支 5：补交尾款
  elsif v_order_type = 'repay_debt' then
    if v_mem.debt <= 0 or v_paid_amount <= 0 then
      raise exception '当前顾客无待还尾款或实收金额无效';
    end if;
    v_paid_amount := least(v_mem.debt, v_paid_amount);
    v_mem.debt := round(v_mem.debt - v_paid_amount, 2);
    v_sales_amount := 0;
    v_debt_delta := -v_paid_amount;
    v_commission := 0;
    v_title := '补交尾款 ¥' || v_paid_amount::text;
    v_items := jsonb_build_array(jsonb_build_object('name', '归还历史挂账/尾款', 'qty', 1, 'price', v_paid_amount));
    v_snapshot := jsonb_build_object('type', 'repay_debt', 'repaid', v_paid_amount);

  else
    raise exception '未知的开单类型: %', v_order_type;
  end if;

  update public.members
  set level = v_mem.level,
      balance = v_mem.balance,
      debt = v_mem.debt,
      points = v_mem.points,
      cards = v_mem.cards,
      last_visit_at = now(),
      updated_at = now()
  where id = v_mem.id;

  select count(*) into v_ord_cnt from public.orders;
  v_order_no := 'YR' || to_char(now(), 'YYYYMMDD') || lpad((v_ord_cnt + 1)::text, 3, '0');

  insert into public.orders (
    id, order_no, member_id, member_name, member_phone,
    order_type, title, items, sales_amount, card_consume_amount, paid_amount, debt_delta,
    pay_method, staff_id, staff_name, staff_user_id, commission_amount,
    companion_count, arrived, checked, status, need_sign, signed, signature_data, remark, undo_snapshot, created_at
  )
  values (
    v_order_id, v_order_no, v_mem.id, v_mem.name, v_mem.phone,
    v_order_type, v_title, v_items, v_sales_amount, v_consume_amount, v_paid_amount, v_debt_delta,
    v_pay_method, v_staff_id, v_staff_name, v_staff_user_id, v_commission,
    greatest(1, coalesce((p_payload ->> 'companionCount')::int, 1)),
    coalesce((p_payload ->> 'arrived')::boolean, true),
    false, '正常', true, false, '', v_remark, v_snapshot, now()
  );

  return jsonb_build_object(
    'id', v_order_id,
    'order_no', v_order_no,
    'member_id', v_mem.id,
    'member_name', v_mem.name,
    'title', v_title,
    'sales_amount', v_sales_amount,
    'card_consume_amount', v_consume_amount,
    'paid_amount', v_paid_amount,
    'commission_amount', v_commission
  );
end;
$$;

-- 6.8 店内当面手写签字存档（仅店长或经手该单的授权开单员工可写入，顾客账号与未绑定账号禁写）
create or replace function public.rpc_sign_order(p_order_id text, p_signature_data text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ord public.orders%rowtype;
begin
  if not (public.is_admin() or public.has_staff_scope('can_bill')) then
    raise exception '权限拒绝：无订单签字存档权限';
  end if;
  if coalesce(btrim(p_signature_data), '') = '' then
    raise exception '签名数据不能为空';
  end if;

  select * into v_ord from public.orders where id = p_order_id for update;
  if not found then
    raise exception '未找到该订单';
  end if;
  if v_ord.status <> '正常' then
    raise exception '已退单单据不可签字';
  end if;
  if not public.is_admin() then
    if v_ord.staff_user_id is distinct from auth.uid() then
      raise exception '权限拒绝：员工仅可为本人经手的未签字单据留存当面签名';
    end if;
    if v_ord.signed = true then
      raise exception '已签字单据禁止员工覆盖修改';
    end if;
  end if;

  update public.orders
  set signed = true,
      signature_data = p_signature_data,
      signed_at = now()
  where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id);
end;
$$;

-- 6.9 店长专属：退单并原路还原卡余额/剩余次数/欠款（员工严禁调用！）
create or replace function public.rpc_void_order(p_order_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ord public.orders%rowtype;
  v_mem public.members%rowtype;
  v_snap jsonb;
  v_new_cards jsonb := '[]'::jsonb;
  v_elem jsonb;
begin
  if not public.is_admin() then
    raise exception '权限拒绝：仅店长可执行退单与资产回退';
  end if;

  select * into v_ord from public.orders where id = p_order_id for update;
  if not found then
    raise exception '未找到订单';
  end if;
  if v_ord.status = '已退单' then
    raise exception '该订单已退单，请勿重复操作';
  end if;

  v_snap := v_ord.undo_snapshot;
  select * into v_mem from public.members where id = v_ord.member_id for update;

  if found and v_snap is not null then
    if (v_snap ->> 'type') = 'consume_card' then
      for v_elem in select value from jsonb_array_elements(v_mem.cards)
      loop
        if (v_elem ->> 'cardId') = (v_snap ->> 'cardId') then
          v_new_cards := v_new_cards || jsonb_build_array(
            jsonb_set(v_elem, '{remainTimes}', to_jsonb(((v_elem ->> 'remainTimes')::int + coalesce((v_snap ->> 'count')::int, 1))))
          );
        else
          v_new_cards := v_new_cards || jsonb_build_array(v_elem);
        end if;
      end loop;
      v_mem.cards := v_new_cards;

    elsif (v_snap ->> 'type') = 'open_times_card' then
      for v_elem in select value from jsonb_array_elements(v_mem.cards)
      loop
        if (v_elem ->> 'cardId') <> (v_snap ->> 'cardId') then
          v_new_cards := v_new_cards || jsonb_build_array(v_elem);
        end if;
      end loop;
      v_mem.cards := v_new_cards;
      v_mem.debt := greatest(0, round(v_mem.debt - coalesce((v_snap ->> 'debtDelta')::numeric, 0), 2));
      v_mem.points := greatest(0, v_mem.points - coalesce((v_snap ->> 'pointsAdded')::int, 0));

    elsif (v_snap ->> 'type') = 'open_balance_card' then
      v_mem.balance := greatest(0, round(v_mem.balance - coalesce((v_snap ->> 'creditAdded')::numeric, 0), 2));
      v_mem.debt := greatest(0, round(v_mem.debt - coalesce((v_snap ->> 'debtDelta')::numeric, 0), 2));
      v_mem.points := greatest(0, v_mem.points - coalesce((v_snap ->> 'pointsAdded')::int, 0));

    elsif (v_snap ->> 'type') = 'single_balance' then
      v_mem.balance := round(v_mem.balance + coalesce((v_snap ->> 'balanceDeducted')::numeric, 0), 2);

    elsif (v_snap ->> 'type') = 'single_cash' then
      v_mem.debt := greatest(0, round(v_mem.debt - coalesce((v_snap ->> 'debtDelta')::numeric, 0), 2));

    elsif (v_snap ->> 'type') = 'swap_card' then
      for v_elem in select value from jsonb_array_elements(v_mem.cards)
      loop
        if (v_elem ->> 'cardId') = (v_snap ->> 'oldCardId') then
          v_new_cards := v_new_cards || jsonb_build_array(
            jsonb_set(v_elem, '{remainTimes}', to_jsonb(coalesce((v_snap ->> 'oldRemain')::int, 0)))
          );
        elsif (v_elem ->> 'cardId') <> (v_snap ->> 'newCardId') then
          v_new_cards := v_new_cards || jsonb_build_array(v_elem);
        end if;
      end loop;
      v_mem.cards := v_new_cards;
      v_mem.debt := greatest(0, round(v_mem.debt - coalesce((v_snap ->> 'debtDelta')::numeric, 0), 2));

    elsif (v_snap ->> 'type') = 'repay_debt' then
      v_mem.debt := round(v_mem.debt + coalesce((v_snap ->> 'repaid')::numeric, 0), 2);
    end if;

    update public.members
    set balance = v_mem.balance,
        debt = v_mem.debt,
        points = v_mem.points,
        cards = v_mem.cards,
        updated_at = now()
    where id = v_mem.id;
  end if;

  update public.orders
  set status = '已退单'
  where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id);
end;
$$;

-- 6.10 店长专属：财务核对盖章
create or replace function public.rpc_toggle_order_check(p_order_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_checked boolean;
begin
  if not public.is_admin() then
    raise exception '权限拒绝：仅店长可执行财务核对盖章';
  end if;

  update public.orders
  set checked = not checked
  where id = p_order_id
  returning checked into v_checked;

  if not found then
    raise exception '未找到订单';
  end if;

  return jsonb_build_object('ok', true, 'checked', v_checked);
end;
$$;

-- 6.11 新增服务小记（店长或授权 can_note 的员工可调用）
create or replace function public.rpc_add_service_note(
  p_member_id text,
  p_service_name text,
  p_public_advice text,
  p_private_note text,
  p_photos jsonb default '[]'::jsonb,
  p_customer_visible_photos boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.user_profiles%rowtype;
  v_mem public.members%rowtype;
  v_note_id text := 'note_' || extract(epoch from clock_timestamp())::bigint::text || '_' || substr(md5(random()::text), 1, 5);
begin
  if not (public.is_admin() or public.has_staff_scope('can_note')) then
    raise exception '权限拒绝：当前账号无编写服务小记权限';
  end if;

  select * into v_mem from public.members where id = p_member_id;
  if not found then
    raise exception '未找到指定顾客';
  end if;
  select * into v_prof from public.user_profiles where user_id = v_uid and active = true;

  insert into public.service_notes (
    id, member_id, member_name, service_name, staff_name, staff_user_id,
    public_advice, private_note, photos, customer_visible_photos, created_at
  )
  values (
    v_note_id,
    v_mem.id,
    v_mem.name,
    coalesce(nullif(btrim(p_service_name), ''), '皮肤管理护理'),
    coalesce(nullif(v_prof.display_name, ''), '店员'),
    v_uid,
    coalesce(p_public_advice, ''),
    coalesce(p_private_note, ''),
    coalesce(p_photos, '[]'::jsonb),
    coalesce(p_customer_visible_photos, true),
    now()
  );

  return jsonb_build_object('ok', true, 'id', v_note_id);
end;
$$;

-- 6.12 登记与更新预约（仅店长或授权 can_appoint 的员工可调用；顾客只读不可写）
create or replace function public.rpc_create_appointment(
  p_member_id text,
  p_member_name text,
  p_member_phone text,
  p_service_name text,
  p_staff_name text,
  p_appoint_date text,
  p_appoint_time text,
  p_remark text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_mem public.members%rowtype;
  v_name text := coalesce(btrim(p_member_name), '');
  v_phone text := coalesce(btrim(p_member_phone), '');
  v_apt_id text := 'apt_' || extract(epoch from clock_timestamp())::bigint::text || '_' || substr(md5(random()::text), 1, 5);
begin
  if not (public.is_admin() or public.has_staff_scope('can_appoint')) then
    raise exception '权限拒绝：当前账号无预约管理权限';
  end if;

  if coalesce(btrim(p_member_id), '') <> '' then
    select * into v_mem from public.members where id = p_member_id;
    if found then
      v_name := v_mem.name;
      v_phone := v_mem.phone; -- 数据库内部填充真实手机号，无需向员工暴露明文号码
    end if;
  end if;

  if v_name = '' or v_phone = '' then
    raise exception '预约顾客姓名与电话不能为空';
  end if;

  insert into public.appointments (
    id, member_id, member_name, member_phone, service_name, staff_name, staff_user_id,
    appoint_date, appoint_time, source, status, remark, created_at
  )
  values (
    v_apt_id,
    coalesce(p_member_id, ''),
    v_name,
    v_phone,
    coalesce(nullif(btrim(p_service_name), ''), '皮肤管理护理'),
    coalesce(nullif(btrim(p_staff_name), ''), '不指定'),
    auth.uid(),
    p_appoint_date,
    p_appoint_time,
    '店员登记',
    '待到店',
    coalesce(p_remark, ''),
    now()
  );

  return jsonb_build_object('ok', true, 'id', v_apt_id);
end;
$$;

create or replace function public.rpc_update_appointment_status(p_appoint_id text, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not (public.is_admin() or public.has_staff_scope('can_appoint')) then
    raise exception '权限拒绝：当前账号无预约状态变更权限';
  end if;
  if p_status not in ('待到店', '已到店开单', '已取消') then
    raise exception '预约状态不合法';
  end if;

  update public.appointments
  set status = p_status
  where id = p_appoint_id;

  if not found then
    raise exception '未找到该预约记录';
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- 严格收回 PUBLIC 与 anon 对所有业务 RPC 的执行权限，仅允许已认证会话调用（内部再做角色校验）
revoke all on function public.rpc_admin_upsert_user_profile(uuid, text, text, text, text, boolean, jsonb) from public, anon;
revoke all on function public.rpc_admin_save_config(text, text, text, text, jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.rpc_create_member(text, text, text, text, text, text, jsonb, text, text, numeric, numeric, jsonb) from public, anon;
revoke all on function public.rpc_update_member_profile(text, text, text, text, jsonb, text, text, boolean) from public, anon;
revoke all on function public.rpc_admin_adjust_member_assets(text, text, text, numeric, numeric, integer, jsonb) from public, anon;
revoke all on function public.rpc_create_order(jsonb) from public, anon;
revoke all on function public.rpc_sign_order(text, text) from public, anon;
revoke all on function public.rpc_void_order(text) from public, anon;
revoke all on function public.rpc_toggle_order_check(text) from public, anon;
revoke all on function public.rpc_add_service_note(text, text, text, text, jsonb, boolean) from public, anon;
revoke all on function public.rpc_create_appointment(text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.rpc_update_appointment_status(text, text) from public, anon;

grant execute on function public.rpc_admin_upsert_user_profile(uuid, text, text, text, text, boolean, jsonb) to authenticated;
grant execute on function public.rpc_admin_save_config(text, text, text, text, jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.rpc_create_member(text, text, text, text, text, text, jsonb, text, text, numeric, numeric, jsonb) to authenticated;
grant execute on function public.rpc_update_member_profile(text, text, text, text, jsonb, text, text, boolean) to authenticated;
grant execute on function public.rpc_admin_adjust_member_assets(text, text, text, numeric, numeric, integer, jsonb) to authenticated;
grant execute on function public.rpc_create_order(jsonb) to authenticated;
grant execute on function public.rpc_sign_order(text, text) to authenticated;
grant execute on function public.rpc_void_order(text) to authenticated;
grant execute on function public.rpc_toggle_order_check(text) to authenticated;
grant execute on function public.rpc_add_service_note(text, text, text, text, jsonb, boolean) to authenticated;
grant execute on function public.rpc_create_appointment(text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.rpc_update_appointment_status(text, text) to authenticated;
