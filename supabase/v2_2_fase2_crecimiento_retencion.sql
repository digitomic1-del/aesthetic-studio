-- v2_2_fase2_crecimiento_retencion.sql
-- FASE 2: Motor de Crecimiento, Sponsors Segmentados y Retención Automática.
-- Idempotente. No borra datos ni rompe RLS/triggers de FASE 1.
-- SSOT: app_plans define capacidades/límites; apps define sponsors/referidos/retención.

begin;

-- ============================================================================
-- 0) CREACIÓN DE TABLAS (DDL BASE)
-- ============================================================================
create table if not exists public.official_providers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null,
  rubro text not null default '',
  description text not null default '',
  phone text not null default '',
  whatsapp_url text not null default '',
  web_url text not null default '',
  is_active boolean not null default true,
  sort_order integer not null default 0
);

create table if not exists public.app_referral_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.app_referrals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  code text not null,
  referrer_user_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'rewarded', 'ineligible')),
  reward_days integer not null default 0,
  reward_payment_id text,
  rewarded_at timestamptz
);

create table if not exists public.app_onboarding (
  user_id uuid primary key references auth.users(id) on delete cascade,
  step_services boolean not null default false,
  step_schedule boolean not null default false,
  step_booking_link boolean not null default false,
  dismissed boolean not null default false,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 1) ALTER TABLES & COLUMNAS (IF NOT EXISTS)
-- ============================================================================
alter table public.app_plans add column if not exists code text;
alter table public.app_plans add column if not exists name text;
alter table public.app_plans add column if not exists sort_order integer;
alter table public.app_plans add column if not exists is_active boolean;
alter table public.app_plans add column if not exists max_staff integer;
alter table public.app_plans add column if not exists max_branches integer;
alter table public.app_plans add column if not exists max_services integer;
alter table public.app_plans add column if not exists max_monthly_jobs integer;
alter table public.app_plans add column if not exists advanced_reports boolean;
alter table public.app_plans add column if not exists ad_free boolean;

alter table public.apps add column if not exists referral_require_first_payment boolean;
alter table public.apps add column if not exists referral_share_text text;
alter table public.apps add column if not exists official_providers_enabled boolean;
alter table public.apps add column if not exists sponsor_show_in_supplies boolean;
alter table public.apps add column if not exists sponsor_show_for_trial boolean;
alter table public.apps add column if not exists sponsor_show_for_base_plan boolean;
alter table public.apps add column if not exists onboarding_enabled boolean;
alter table public.apps add column if not exists expiry_warning_days integer;
alter table public.apps add column if not exists service_min_days integer;
alter table public.apps add column if not exists service_max_days integer;
alter table public.apps add column if not exists service_message_template text;

alter table public.app_memberships add column if not exists renewal_failed_at timestamptz;
alter table public.app_checkout_attempts add column if not exists referral_code text;

alter table public.app_referral_codes add column if not exists code text;
alter table public.app_referrals add column if not exists code text;

-- ============================================================================
-- 2) BACKFILL Y RESTRICCIONES DE DATOS
-- ============================================================================
update public.app_plans set
  max_staff = case when lower(coalesce(code, name, '')) like '%clinica%' or lower(coalesce(code, name, '')) like '%clínica%' then 10 when lower(coalesce(code, name, '')) like '%estudio%' then 3 else 1 end,
  max_branches = case when lower(coalesce(code, name, '')) like '%clinica%' or lower(coalesce(code, name, '')) like '%clínica%' then 3 else 1 end,
  max_services = case when lower(coalesce(code, name, '')) like '%inicial%' then 10 when lower(coalesce(code, name, '')) like '%estudio%' then 30 else 0 end,
  max_monthly_jobs = 0,
  advanced_reports = (lower(coalesce(code, name, '')) like '%clinica%' or lower(coalesce(code, name, '')) like '%clínica%'),
  ad_free = (lower(coalesce(code, name, '')) like '%clinica%' or lower(coalesce(code, name, '')) like '%clínica%')
where max_staff is null or max_branches is null or max_services is null
   or max_monthly_jobs is null or advanced_reports is null or ad_free is null;

alter table public.app_plans alter column max_staff set default 1;
alter table public.app_plans alter column max_branches set default 1;
alter table public.app_plans alter column max_services set default 20;
alter table public.app_plans alter column max_monthly_jobs set default 0;
alter table public.app_plans alter column advanced_reports set default false;
alter table public.app_plans alter column ad_free set default false;

alter table public.app_plans alter column max_staff set not null;
alter table public.app_plans alter column max_branches set not null;
alter table public.app_plans alter column max_services set not null;
alter table public.app_plans alter column max_monthly_jobs set not null;
alter table public.app_plans alter column advanced_reports set not null;
alter table public.app_plans alter column ad_free set not null;

do $$
begin
  alter table public.app_plans drop constraint if exists app_plans_fase2_limits_non_negative;
  alter table public.app_plans add constraint app_plans_fase2_limits_non_negative
    check (max_staff >= 1 and max_staff <= 1000 and max_branches >= 1 and max_branches <= 100
      and max_services >= 0 and max_services <= 10000 and max_monthly_jobs >= 0 and max_monthly_jobs <= 1000000);
exception when duplicate_object then null;
end $$;

update public.apps set
  referral_require_first_payment = coalesce(referral_require_first_payment, true),
  referral_share_text = coalesce(nullif(referral_share_text, ''),
    'Probá mi estudio con este código y sumamos días de membresía cuando se active: {code} {link}'),
  official_providers_enabled = coalesce(official_providers_enabled, true),
  sponsor_show_in_supplies = coalesce(sponsor_show_in_supplies, true),
  sponsor_show_for_trial = coalesce(sponsor_show_for_trial, true),
  sponsor_show_for_base_plan = coalesce(sponsor_show_for_base_plan, true),
  onboarding_enabled = coalesce(onboarding_enabled, true),
  expiry_warning_days = coalesce(expiry_warning_days, 3),
  service_min_days = coalesce(service_min_days, 18),
  service_max_days = coalesce(service_max_days, 21),
  service_message_template = coalesce(nullif(service_message_template, ''),
    'Hola {cliente}! Hace tiempo no te veo ✨ ¿Querés reservar tu próximo turno? {link}')
where referral_require_first_payment is null or referral_share_text is null
   or official_providers_enabled is null or sponsor_show_in_supplies is null
   or sponsor_show_for_trial is null or sponsor_show_for_base_plan is null
   or onboarding_enabled is null or expiry_warning_days is null
   or service_min_days is null or service_max_days is null or service_message_template is null;

alter table public.apps alter column referral_require_first_payment set default true;
alter table public.apps alter column referral_share_text set default 'Probá mi estudio con este código y sumamos días de membresía cuando se active: {code} {link}';
alter table public.apps alter column official_providers_enabled set default true;
alter table public.apps alter column sponsor_show_in_supplies set default true;
alter table public.apps alter column sponsor_show_for_trial set default true;
alter table public.apps alter column sponsor_show_for_base_plan set default true;
alter table public.apps alter column onboarding_enabled set default true;
alter table public.apps alter column expiry_warning_days set default 3;
alter table public.apps alter column service_min_days set default 18;
alter table public.apps alter column service_max_days set default 21;
alter table public.apps alter column service_message_template set default 'Hola {cliente}! Hace tiempo no te veo ✨ ¿Querés reservar tu próximo turno? {link}';

do $$
begin
  alter table public.apps drop constraint if exists apps_fase2_retention_windows_valid;
  alter table public.apps add constraint apps_fase2_retention_windows_valid
    check (expiry_warning_days >= 0 and expiry_warning_days <= 60
      and service_min_days >= 1 and service_min_days <= 365
      and service_max_days >= service_min_days and service_max_days <= 365);
exception when duplicate_object then null;
end $$;

-- ============================================================================
-- 3) FUNCIONES AUXILIARES DE RLS Y TRIGGERS
-- ============================================================================
create or replace function public.guard_own_row_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role_context() then
    return new;
  end if;
  if auth.uid() is null or new.user_id <> auth.uid() then
    raise exception 'forbidden_own_row';
  end if;
  return new;
end $$;

create or replace function public.guard_official_providers_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role_context() or public.is_panel_admin_role() then
    return coalesce(new, old);
  end if;
  raise exception 'forbidden_admin_write';
end $$;

-- ============================================================================
-- 4) ÍNDICES, RLS Y TRIGGERS EN TABLAS
-- ============================================================================
create index if not exists official_providers_active_idx on public.official_providers (sort_order, name) where is_active;
alter table public.official_providers enable row level security;

drop policy if exists official_providers_public_read on public.official_providers;
create policy official_providers_public_read
on public.official_providers for select
to anon, authenticated
using (is_active = true);

drop policy if exists official_providers_admin_all on public.official_providers;
create policy official_providers_admin_all
on public.official_providers for all
to authenticated
using (public.is_panel_admin_role())
with check (public.is_panel_admin_role());

drop trigger if exists guard_official_providers_write on public.official_providers;
create trigger guard_official_providers_write
before insert or update or delete on public.official_providers
for each row execute function public.guard_official_providers_write();

create index if not exists app_referral_codes_code_idx on public.app_referral_codes (code);
alter table public.app_referral_codes enable row level security;

drop policy if exists app_referral_codes_own_read on public.app_referral_codes;
create policy app_referral_codes_own_read
on public.app_referral_codes for select
to authenticated
using (user_id = auth.uid() or public.is_panel_admin_role());

drop policy if exists app_referral_codes_admin_all on public.app_referral_codes;
create policy app_referral_codes_admin_all
on public.app_referral_codes for all
to authenticated
using (public.is_panel_admin_role())
with check (public.is_panel_admin_role());

create index if not exists app_referrals_referrer_idx on public.app_referrals (referrer_user_id, created_at desc);
create index if not exists app_referrals_code_idx on public.app_referrals (code);
alter table public.app_referrals enable row level security;

drop policy if exists app_referrals_own_read on public.app_referrals;
create policy app_referrals_own_read
on public.app_referrals for select
to authenticated
using (referrer_user_id = auth.uid() or referred_user_id = auth.uid() or public.is_panel_admin_role());

alter table public.app_onboarding enable row level security;

drop policy if exists app_onboarding_own_all on public.app_onboarding;
create policy app_onboarding_own_all
on public.app_onboarding for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop trigger if exists guard_app_onboarding_own on public.app_onboarding;
create trigger guard_app_onboarding_own
before insert or update on public.app_onboarding
for each row execute function public.guard_own_row_write();

-- ============================================================================
-- 5) RPCs FASE 2
-- ============================================================================
create or replace function public.ensure_app_referral_code(p_user_id uuid default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := coalesce(p_user_id, auth.uid());
  v_code text;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;
  if p_user_id is not null and p_user_id <> auth.uid() and not public.is_service_role_context() then
    raise exception 'forbidden';
  end if;

  select code into v_code from public.app_referral_codes where user_id = v_uid;
  if found then
    return v_code;
  end if;

  while v_attempt < 8 loop
    v_code := 'EST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    begin
      insert into public.app_referral_codes (user_id, code) values (v_uid, v_code);
      return v_code;
    exception when unique_violation then
      v_attempt := v_attempt + 1;
    end;
  end loop;
  raise exception 'could_not_generate_referral_code';
end $$;

create or replace function public.record_app_referral_signup(p_referred_user_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_referrer uuid;
  v_ref public.app_referrals%rowtype;
  v_cfg public.apps%rowtype;
begin
  if not public.is_service_role_context() then
    raise exception 'service_role_required';
  end if;
  if v_code = '' or p_referred_user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;

  select user_id into v_referrer from public.app_referral_codes where code = v_code;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown_code');
  end if;
  if v_referrer = p_referred_user_id then
    return jsonb_build_object('ok', false, 'reason', 'self_referral');
  end if;

  select * into v_ref from public.app_referrals where referred_user_id = p_referred_user_id;
  if found then
    return jsonb_build_object('ok', true, 'already_exists', true, 'referrer_user_id', v_ref.referrer_user_id, 'code', v_ref.code, 'status', v_ref.status);
  end if;

  select * into v_cfg from public.apps order by created_at asc limit 1;
  if not found or not coalesce(v_cfg.referral_enabled, false) or coalesce(v_cfg.referral_reward_days, 0) <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'referrals_disabled');
  end if;

  insert into public.app_referrals (code, referrer_user_id, referred_user_id, status)
  values (v_code, v_referrer, p_referred_user_id, 'pending')
  returning * into v_ref;

  insert into public.app_membership_events (user_id, email, event_type, status, source, note, metadata)
  select p_referred_user_id, lower(u.email), 'referral_signup', 'pending', 'app_access',
    'Referido atribuido; recompensa condicionada al primer pago aprobado',
    jsonb_build_object('referral_id', v_ref.id, 'referrer_user_id', v_referrer, 'code', v_code)
  from auth.users u where u.id = p_referred_user_id
  and not exists (
    select 1 from public.app_membership_events e
    where e.user_id = p_referred_user_id and e.event_type = 'referral_signup'
      and e.metadata->>'referral_id' = v_ref.id::text
  );

  return jsonb_build_object('ok', true, 'already_exists', false, 'referral_id', v_ref.id, 'referrer_user_id', v_referrer, 'code', v_code, 'status', 'pending');
end $$;

create or replace function public.grant_referral_reward_on_first_payment(
  p_referred_user_id uuid,
  p_payment_id text,
  p_event_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg public.apps%rowtype;
  v_ref public.app_referrals%rowtype;
  v_days integer;
  v_prior_payments integer;
  v_mem public.app_memberships%rowtype;
  v_new_end timestamptz;
  v_dedupe text;
  v_email text;
begin
  if not public.is_service_role_context() then
    raise exception 'service_role_required';
  end if;

  select * into v_cfg from public.apps order by created_at asc limit 1;
  if not found or not coalesce(v_cfg.referral_enabled, false) then
    return jsonb_build_object('ok', true, 'rewarded', false, 'reason', 'referrals_disabled');
  end if;
  v_days := greatest(0, floor(coalesce(v_cfg.referral_reward_days, 0))::integer);
  if v_days = 0 then
    return jsonb_build_object('ok', true, 'rewarded', false, 'reason', 'reward_zero');
  end if;

  select * into v_ref from public.app_referrals
  where referred_user_id = p_referred_user_id and status = 'pending'
  for update;
  if not found then
    return jsonb_build_object('ok', true, 'rewarded', false, 'reason', 'no_pending_referral');
  end if;

  if coalesce(v_cfg.referral_require_first_payment, true) then
    select count(*) into v_prior_payments from public.panel_payment_logs
    where user_id = p_referred_user_id
      and lower(coalesce(status, '')) = 'approved'
      and coalesce(mp_transaction_id, '') <> coalesce(p_payment_id, '');
    if v_prior_payments > 0 then
      return jsonb_build_object('ok', true, 'rewarded', false, 'reason', 'not_first_payment', 'referral_id', v_ref.id);
    end if;
  end if;

  select * into v_mem from public.app_memberships where user_id = v_ref.referrer_user_id for update;
  if not found or v_mem.status not in ('active', 'trial', 'free_override') then
    return jsonb_build_object('ok', true, 'rewarded', false, 'reason', 'referrer_not_active', 'referral_id', v_ref.id);
  end if;

  v_new_end := greatest(coalesce(v_mem.expires_at, now()), now()) + make_interval(days => v_days);

  update public.app_referrals
  set status = 'rewarded', reward_days = v_days, reward_payment_id = p_payment_id, rewarded_at = now()
  where id = v_ref.id and status = 'pending';
  if not found then
    return jsonb_build_object('ok', true, 'rewarded', false, 'reason', 'already_processed', 'referral_id', v_ref.id);
  end if;

  update public.app_memberships
  set expires_at = v_new_end, updated_at = now()
  where user_id = v_ref.referrer_user_id;

  update public.panel_profiles
  set subscription_end = v_new_end, updated_at = now()
  where id = v_ref.referrer_user_id and subscription_end is not null;

  v_dedupe := coalesce(nullif(p_event_key, ''), 'referral_reward:' || v_ref.id::text || ':' || coalesce(p_payment_id, ''));
  select lower(email) into v_email from auth.users where id = v_ref.referrer_user_id;

  insert into public.app_membership_events (user_id, email, event_type, status, plan_code, plan_name, source, note, metadata)
  select v_ref.referrer_user_id, v_email, 'referral_reward_granted', v_mem.status,
    v_mem.plan_code, v_mem.plan_name, 'mp_webhook',
    'Referido verificado: +' || v_days || ' días por primer pago aprobado',
    jsonb_build_object(
      'referral_id', v_ref.id, 'referred_user_id', p_referred_user_id,
      'payment_id', p_payment_id, 'reward_days', v_days,
      'previous_expires_at', v_mem.expires_at, 'new_expires_at', v_new_end,
      'dedupe_key', v_dedupe
    )
  where not exists (
    select 1 from public.app_membership_events e
    where e.event_type = 'referral_reward_granted'
      and e.metadata->>'dedupe_key' = v_dedupe
  );

  return jsonb_build_object('ok', true, 'rewarded', true, 'referral_id', v_ref.id,
    'referrer_user_id', v_ref.referrer_user_id, 'reward_days', v_days, 'new_expires_at', v_new_end);
end $$;

create or replace function public.check_app_plan_limit(
  p_user_id uuid,
  p_resource text,
  p_used integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mem public.app_memberships%rowtype;
  v_plan public.app_plans%rowtype;
  v_limit integer := 0;
  v_allowed boolean := true;
  v_reason text := 'ok';
  v_used integer := greatest(0, coalesce(p_used, 0));
begin
  if not public.is_service_role_context() and auth.uid() <> p_user_id then
    raise exception 'forbidden';
  end if;

  select * into v_mem from public.app_memberships where user_id = p_user_id;
  if not found then
    select * into v_plan from public.app_plans where is_active order by sort_order asc limit 1;
  elsif v_mem.plan_id is not null then
    select * into v_plan from public.app_plans where id = v_mem.plan_id;
  end if;
  if not found and v_mem.plan_code <> '' then
    select * into v_plan from public.app_plans where code = v_mem.plan_code;
  end if;
  if not found then
    select * into v_plan from public.app_plans where is_active order by sort_order asc limit 1;
  end if;

  if lower(coalesce(p_resource, '')) = 'advanced_reports' then
    v_allowed := coalesce(v_plan.advanced_reports, false);
    v_reason := case when v_allowed then 'ok' else 'plan_upgrade_required' end;
  else
    case lower(coalesce(p_resource, ''))
      when 'staff' then v_limit := coalesce(v_plan.max_staff, 1);
      when 'branches' then v_limit := coalesce(v_plan.max_branches, 1);
      when 'services' then v_limit := coalesce(v_plan.max_services, 20);
      when 'monthly_jobs' then v_limit := coalesce(v_plan.max_monthly_jobs, 0);
      else
        v_allowed := false;
        v_reason := 'unknown_resource';
        return jsonb_build_object('allowed', false, 'reason', v_reason, 'resource', p_resource, 'limit', 0, 'used', v_used);
    end case;
    if v_limit > 0 and v_used >= v_limit then
      v_allowed := false;
      v_reason := 'plan_limit_reached';
    end if;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed, 'reason', v_reason, 'resource', lower(p_resource),
    'limit', v_limit, 'used', v_used,
    'plan_code', v_plan.code, 'plan_name', v_plan.name, 'ad_free', coalesce(v_plan.ad_free, false)
  );
end $$;

create or replace function public.get_fase2_commercial_stats()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg public.apps%rowtype;
begin
  if not public.is_service_role_context() and not public.is_panel_admin_role() then
    raise exception 'forbidden';
  end if;

  select * into v_cfg from public.apps order by created_at asc limit 1;

  return jsonb_build_object(
    'referral_codes', (select count(*) from public.app_referral_codes),
    'referrals_pending', (select count(*) from public.app_referrals where status = 'pending'),
    'referrals_rewarded', (select count(*) from public.app_referrals where status = 'rewarded'),
    'referral_days_granted', (select coalesce(sum(reward_days), 0) from public.app_referrals where status = 'rewarded'),
    'official_providers_active', (select count(*) from public.official_providers where is_active),
    'ad_free_active_memberships', (
      select count(*) from public.app_memberships m
      join public.app_plans p on p.id = m.plan_id
      where coalesce(p.ad_free, false) and m.status = 'active'
    ),
    'onboarding_completed', (select count(*) from public.app_onboarding where completed_at is not null),
    'onboarding_dismissed', (select count(*) from public.app_onboarding where dismissed and completed_at is null),
    'expiry_warning_days', coalesce(v_cfg.expiry_warning_days, 3),
    'service_window_days', jsonb_build_array(coalesce(v_cfg.service_min_days, 18), coalesce(v_cfg.service_max_days, 21)),
    'generated_at', now()
  );
end $$;

-- ============================================================================
-- 6) GRANTS Y REALTIME PUBLICATIONS
-- ============================================================================
revoke all on public.official_providers, public.app_referral_codes, public.app_referrals, public.app_onboarding from public;
grant select on public.official_providers to anon, authenticated;
grant select on public.app_referral_codes, public.app_referrals, public.app_onboarding to authenticated;
grant all on public.official_providers, public.app_referral_codes, public.app_referrals, public.app_onboarding to service_role;

revoke all on function public.ensure_app_referral_code(uuid) from public;
grant execute on function public.ensure_app_referral_code(uuid) to authenticated, service_role;

revoke all on function public.record_app_referral_signup(uuid, text) from public;
grant execute on function public.record_app_referral_signup(uuid, text) to service_role;

revoke all on function public.grant_referral_reward_on_first_payment(uuid, text, text) from public;
grant execute on function public.grant_referral_reward_on_first_payment(uuid, text, text) to service_role;

revoke all on function public.check_app_plan_limit(uuid, text, integer) from public;
grant execute on function public.check_app_plan_limit(uuid, text, integer) to authenticated, service_role;

revoke all on function public.get_fase2_commercial_stats() from public;
grant execute on function public.get_fase2_commercial_stats() to service_role, authenticated;

do $$
begin
  alter publication supabase_realtime add table public.official_providers;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.app_referral_codes;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.app_referrals;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.app_onboarding;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

commit;
notify pgrst, 'reload schema';
