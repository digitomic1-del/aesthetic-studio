-- v2_1_fase1_blindaje_saas.sql
-- FASE 1: zero-trust RLS/triggers, webhooks MP idempotentes + cola de reproceso,
-- rate-limit distribuido, dispositivos/sesiones, OTA obligatoria, cupones,
-- planes multi-periodo y monitor de salud.
-- Idempotente. No borra datos ni rompe politicas/RLS/triggers existentes.

create extension if not exists pgcrypto;

begin;

-- ============================================================================
-- 0) Helpers de rol (sin modificar is_panel_developer ni is_app_owner)
-- ============================================================================
create or replace function public.is_service_role_context()
returns boolean language sql stable as $$
  select coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role';
$$;

create or replace function public.is_panel_admin_role()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.panel_profiles p
    where p.id = auth.uid() and lower(coalesce(p.role, '')) in ('developer', 'owner', 'admin')
  );
$$;

revoke all on function public.is_service_role_context() from public;
grant execute on function public.is_service_role_context() to authenticated, service_role;
revoke all on function public.is_panel_admin_role() from public;
grant execute on function public.is_panel_admin_role() to authenticated, service_role;

-- ============================================================================
-- 1) Zero-trust: campos sensibles y mutaciones cliente bloqueadas
-- ============================================================================
alter table public.app_memberships add column if not exists last_verified_at timestamptz;
alter table public.app_memberships add column if not exists last_verified_device_id text;
alter table public.app_memberships add column if not exists verified_app_version text;
alter table public.app_memberships add column if not exists coupon_code text;
alter table public.app_memberships add column if not exists coupon_discount numeric(12,2) not null default 0;

create index if not exists app_memberships_last_verified_at_idx on public.app_memberships (last_verified_at desc);

-- El cliente solo puede LEER su membresia; todas las escrituras pasan por service_role
-- (/api/app/access, /api/app/checkout, /api/mp/webhook) o por acciones admin.
drop policy if exists app_memberships_insert_own on public.app_memberships;
drop policy if exists app_memberships_update_own on public.app_memberships;
drop policy if exists app_memberships_delete_own on public.app_memberships;

revoke insert, update, delete on public.app_memberships from authenticated;
grant select on public.app_memberships to authenticated;

create or replace function public.guard_app_memberships_write()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service_role_context() then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    raise exception 'app_memberships_client_insert_forbidden';
  end if;
  if public.is_panel_developer() then
    return new;
  end if;
  raise exception 'app_memberships_client_update_forbidden';
end;
$$;

drop trigger if exists guard_app_memberships_write on public.app_memberships;
create trigger guard_app_memberships_write
before insert or update on public.app_memberships
for each row execute function public.guard_app_memberships_write();

-- Defensa en profundidad: un cliente autenticado no puede auto-activarse en panel_profiles.
create or replace function public.guard_panel_profiles_access_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service_role_context() or tg_op = 'INSERT' then
    return new;
  end if;
  if new.access_status is distinct from old.access_status
     or new.subscription_end is distinct from old.subscription_end
     or new.role is distinct from old.role
     or new.payment_type is distinct from old.payment_type then
    raise exception 'panel_profiles_access_fields_forbidden';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_panel_profiles_access_fields on public.panel_profiles;
create trigger guard_panel_profiles_access_fields
before update on public.panel_profiles
for each row execute function public.guard_panel_profiles_access_fields();

-- Devices: las altas/bajas pasan por register_app_device (SECURITY DEFINER) o service_role.
alter table public.app_devices add column if not exists session_token_hash text;
alter table public.app_devices add column if not exists blocked_reason text;
alter table public.app_devices add column if not exists first_seen_at timestamptz not null default now();
alter table public.app_devices add column if not exists disabled boolean not null default false;
create index if not exists app_devices_session_token_hash_idx on public.app_devices (session_token_hash);

revoke insert, update, delete on public.app_devices from authenticated;
grant select on public.app_devices to authenticated;

create or replace function public.guard_app_devices_write()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_service_role_context() or public.is_panel_developer() then
    return coalesce(new, old);
  end if;
  raise exception 'app_devices_client_write_forbidden';
end;
$$;

drop trigger if exists guard_app_devices_write on public.app_devices;
create trigger guard_app_devices_write
before insert or update or delete on public.app_devices
for each row execute function public.guard_app_devices_write();

-- Releases: solo desarrolladores/owners pueden publicar o alterar APKs.
drop policy if exists app_releases_write on public.app_releases;
create policy app_releases_write on public.app_releases for all to authenticated
using (public.is_panel_developer())
with check (public.is_panel_developer());

-- ============================================================================
-- 2) Configuracion operativa (SSOT: parametros, no precios ni dias hardcodeados)
-- ============================================================================
alter table public.app_security_config add column if not exists mandatory_min_version text;
alter table public.app_security_config add column if not exists mandatory_update_url text;
alter table public.app_security_config add column if not exists mandatory_update_message text;
alter table public.app_security_config add column if not exists offline_grace_hours integer not null default 72;
alter table public.app_security_config add column if not exists rate_limit_access_per_min integer not null default 60;
alter table public.app_security_config add column if not exists rate_limit_checkout_per_min integer not null default 10;
alter table public.app_security_config add column if not exists webhook_retry_max integer not null default 5;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'app_security_config_offline_grace_non_negative') then
    alter table public.app_security_config add constraint app_security_config_offline_grace_non_negative check (offline_grace_hours >= 1 and offline_grace_hours <= 720);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'app_security_config_rate_access_positive') then
    alter table public.app_security_config add constraint app_security_config_rate_access_positive check (rate_limit_access_per_min > 0 and rate_limit_access_per_min <= 1000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'app_security_config_rate_checkout_positive') then
    alter table public.app_security_config add constraint app_security_config_rate_checkout_positive check (rate_limit_checkout_per_min > 0 and rate_limit_checkout_per_min <= 200);
  end if;
end $$;

-- Planes multi-periodo: duration_days sigue siendo la fuente unica de verdad.
alter table public.app_plans add column if not exists billing_period text not null default 'monthly';
alter table public.app_plans add column if not exists is_featured boolean not null default false;
alter table public.app_plans add column if not exists badge text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'app_plans_billing_period_valid') then
    alter table public.app_plans add constraint app_plans_billing_period_valid
      check (billing_period in ('one_time', 'daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'annual', 'lifetime'));
  end if;
end $$;

update public.app_plans p
set billing_period = case
  when p.duration_days = 1 then 'daily'
  when p.duration_days between 7 and 13 then 'weekly'
  when p.duration_days between 80 and 100 then 'quarterly'
  when p.duration_days between 170 and 200 then 'semiannual'
  when p.duration_days between 350 and 380 then 'annual'
  when p.duration_days >= 1000 then 'lifetime'
  else 'monthly'
end
where p.billing_period = 'monthly' and p.duration_days is not null and p.duration_days <> 30;

-- OTA obligatoria por release (ademas del flag force_update historico).
alter table public.app_releases add column if not exists is_mandatory boolean not null default false;
alter table public.app_releases add column if not exists min_supported_version text;
alter table public.app_releases add column if not exists force_update boolean not null default false;

-- ============================================================================
-- 3) Rate-limit distribuido (atomico en DB, multi-instancia)
-- ============================================================================
create table if not exists public.app_rate_limits (
  bucket_key text primary key,
  hits integer not null default 0,
  reset_at timestamptz not null
);
create index if not exists app_rate_limits_reset_at_idx on public.app_rate_limits (reset_at);
alter table public.app_rate_limits enable row level security;
revoke all on public.app_rate_limits from anon, authenticated;

create or replace function public.consume_app_rate_limit(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table(ok boolean, remaining integer, retry_after_seconds integer)
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_reset timestamptz;
  v_hits integer;
begin
  if p_bucket_key is null or btrim(p_bucket_key) = '' or p_limit is null or p_limit <= 0 then
    return query select true, coalesce(p_limit, 0), 0;
    return;
  end if;
  insert into public.app_rate_limits as r (bucket_key, hits, reset_at)
  values (p_bucket_key, 1, v_now + make_interval(secs => greatest(1, coalesce(p_window_seconds, 60))))
  on conflict (bucket_key) do update
    set hits = case when r.reset_at <= v_now then 1 else r.hits + 1 end,
        reset_at = case when r.reset_at <= v_now then v_now + make_interval(secs => greatest(1, coalesce(p_window_seconds, 60))) else r.reset_at end
  returning r.hits, r.reset_at into v_hits, v_reset;

  if v_hits > p_limit then
    return query select false, 0, greatest(1, ceil(extract(epoch from (v_reset - v_now)))::int);
  else
    return query select true, p_limit - v_hits, 0;
  end if;
end;
$$;

revoke all on function public.consume_app_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_app_rate_limit(text, integer, integer) to service_role;

-- ============================================================================
-- 4) Idempotencia de webhooks MP + cola de fallos/reproceso
-- ============================================================================
create table if not exists public.mp_webhook_events (
  id bigint generated always as identity primary key,
  event_key text not null unique,
  topic text not null default '',
  resource_id text not null default '',
  mp_id text,
  status text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  result jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  last_error text
);
create index if not exists mp_webhook_events_received_at_idx on public.mp_webhook_events (received_at desc);
create index if not exists mp_webhook_events_topic_idx on public.mp_webhook_events (topic, received_at desc);
alter table public.mp_webhook_events enable row level security;
revoke all on public.mp_webhook_events from anon, authenticated;

drop policy if exists mp_webhook_events_dev_select on public.mp_webhook_events;
create policy mp_webhook_events_dev_select on public.mp_webhook_events for select to authenticated
using (public.is_panel_admin_role());

create table if not exists public.mp_webhook_failures (
  id uuid primary key default gen_random_uuid(),
  event_key text not null,
  topic text not null default '',
  resource_id text not null default '',
  payload jsonb not null default '{}'::jsonb,
  error text,
  attempts integer not null default 0,
  resolved_at timestamptz,
  resolved_result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mp_webhook_failures_unresolved_idx on public.mp_webhook_failures (created_at desc) where resolved_at is null;
create index if not exists mp_webhook_failures_event_key_idx on public.mp_webhook_failures (event_key);
alter table public.mp_webhook_failures enable row level security;
revoke all on public.mp_webhook_failures from anon, authenticated;

drop policy if exists mp_webhook_failures_dev_select on public.mp_webhook_failures;
create policy mp_webhook_failures_dev_select on public.mp_webhook_failures for select to authenticated
using (public.is_panel_admin_role());

drop policy if exists mp_webhook_failures_dev_delete on public.mp_webhook_failures;
create policy mp_webhook_failures_dev_delete on public.mp_webhook_failures for delete to authenticated
using (public.is_panel_admin_role());

create or replace function public.claim_mp_webhook_event(
  p_event_key text,
  p_topic text,
  p_resource_id text,
  p_mp_id text default null,
  p_status text default null
)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_inserted boolean := false;
begin
  insert into public.mp_webhook_events (event_key, topic, resource_id, mp_id, status)
  values (p_event_key, coalesce(p_topic, ''), coalesce(p_resource_id, ''), p_mp_id, p_status)
  on conflict (event_key) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted then
    update public.mp_webhook_events set attempts = attempts + 1 where event_key = p_event_key;
    return true;
  end if;
  return false;
end;
$$;

create or replace function public.complete_mp_webhook_event(
  p_event_key text,
  p_result jsonb default '{}'::jsonb,
  p_error text default null
)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.mp_webhook_events
  set processed_at = case when p_error is null then now() else null end,
      result = coalesce(p_result, '{}'::jsonb),
      last_error = p_error
  where event_key = p_event_key;
end;
$$;

create or replace function public.record_mp_webhook_failure(
  p_event_key text,
  p_topic text,
  p_resource_id text,
  p_payload jsonb,
  p_error text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  insert into public.mp_webhook_failures (event_key, topic, resource_id, payload, error, attempts)
  values (p_event_key, coalesce(p_topic, ''), coalesce(p_resource_id, ''), coalesce(p_payload, '{}'::jsonb), left(coalesce(p_error, 'unknown'), 1000), 1)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.resolve_mp_webhook_failure(
  p_failure_id uuid,
  p_result jsonb default '{}'::jsonb
)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.mp_webhook_failures
  set resolved_at = now(), resolved_result = coalesce(p_result, '{}'::jsonb), updated_at = now()
  where id = p_failure_id;
end;
$$;

revoke all on function public.claim_mp_webhook_event(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.complete_mp_webhook_event(text, jsonb, text) from public, anon, authenticated;
revoke all on function public.record_mp_webhook_failure(text, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.resolve_mp_webhook_failure(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.claim_mp_webhook_event(text, text, text, text, text) to service_role;
grant execute on function public.complete_mp_webhook_event(text, jsonb, text) to service_role;
grant execute on function public.record_mp_webhook_failure(text, text, text, jsonb, text) to service_role;
grant execute on function public.resolve_mp_webhook_failure(uuid, jsonb) to service_role;

-- ============================================================================
-- 5) Cupones (descuento sobre precio de app_plans; nunca precio paralelo)
-- ============================================================================
create table if not exists public.app_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text,
  discount_percent numeric(6,2) not null default 0 check (discount_percent >= 0 and discount_percent <= 100),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  bonus_days integer not null default 0 check (bonus_days >= 0 and bonus_days <= 365),
  applies_to_plan_code text,
  max_uses integer,
  used_count integer not null default 0 check (used_count >= 0),
  valid_from timestamptz,
  valid_until timestamptz,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists app_coupons_active_idx on public.app_coupons (is_active, code);
alter table public.app_coupons enable row level security;
revoke all on public.app_coupons from anon, authenticated;

drop policy if exists app_coupons_dev_select on public.app_coupons;
create policy app_coupons_dev_select on public.app_coupons for select to authenticated
using (public.is_panel_admin_role());

create or replace function public.validate_app_coupon(p_code text, p_plan_code text default null)
returns table(ok boolean, reason text, code text, discount_percent numeric(6,2), discount_amount numeric(12,2), bonus_days integer, coupon_id uuid)
language plpgsql security definer set search_path = public as $$
declare
  v record;
  v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if v_code = '' then
    return query select false, 'missing_code', null::text, 0::numeric, 0::numeric, 0, null::uuid;
    return;
  end if;
  select * into v from public.app_coupons where upper(code) = v_code limit 1;
  if not found then
    return query select false, 'not_found', v_code, 0::numeric, 0::numeric, 0, null::uuid;
    return;
  end if;
  if not v.is_active then
    return query select false, 'inactive', v_code, 0::numeric, 0::numeric, 0, null::uuid;
    return;
  end if;
  if v.valid_from is not null and v.valid_from > now() then
    return query select false, 'not_started', v_code, 0::numeric, 0::numeric, 0, null::uuid;
    return;
  end if;
  if v.valid_until is not null and v.valid_until < now() then
    return query select false, 'expired', v_code, 0::numeric, 0::numeric, 0, null::uuid;
    return;
  end if;
  if v.max_uses is not null and coalesce(v.used_count, 0) >= v.max_uses then
    return query select false, 'max_uses_reached', v_code, 0::numeric, 0::numeric, 0, null::uuid;
    return;
  end if;
  if v.applies_to_plan_code is not null and p_plan_code is not null
     and lower(v.applies_to_plan_code) <> lower(p_plan_code) then
    return query select false, 'plan_mismatch', v_code, 0::numeric, 0::numeric, 0, null::uuid;
    return;
  end if;
  return query select true, 'ok', upper(v.code), coalesce(v.discount_percent, 0), coalesce(v.discount_amount, 0), coalesce(v.bonus_days, 0), v.id;
end;
$$;

create or replace function public.redeem_app_coupon(
  p_code text,
  p_user_id uuid,
  p_mp_id text default null
)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v record;
begin
  select * into v from public.app_coupons where upper(code) = upper(btrim(coalesce(p_code, ''))) for update;
  if not found or not v.is_active then
    return false;
  end if;
  if v.max_uses is not null and coalesce(v.used_count, 0) >= v.max_uses then
    return false;
  end if;
  if exists (
    select 1 from public.app_checkout_attempts
    where upper(coalesce(coupon_code, '')) = upper(v.code) and user_id = p_user_id and status = 'approved'
  ) then
    return true;
  end if;
  update public.app_coupons set used_count = coalesce(used_count, 0) + 1, updated_at = now() where id = v.id;
  return true;
end;
$$;

revoke all on function public.validate_app_coupon(text, text) from public;
grant execute on function public.validate_app_coupon(text, text) to anon, authenticated, service_role;
revoke all on function public.redeem_app_coupon(text, uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_app_coupon(text, uuid, text) to service_role;

-- ============================================================================
-- 6) Carrito abandonado / funnel de checkout
-- ============================================================================
create table if not exists public.app_checkout_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_code text,
  plan_id uuid,
  billing_type text not null default 'one_time',
  coupon_code text,
  amount numeric(12,2) not null default 0,
  currency text not null default 'ARS',
  mp_ref text,
  status text not null default 'initiated' check (status in ('initiated', 'approved', 'abandoned', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  converted_at timestamptz
);
create index if not exists app_checkout_attempts_user_idx on public.app_checkout_attempts (user_id, created_at desc);
create index if not exists app_checkout_attempts_status_idx on public.app_checkout_attempts (status, created_at desc);
create index if not exists app_checkout_attempts_mp_ref_idx on public.app_checkout_attempts (mp_ref);
alter table public.app_checkout_attempts enable row level security;
revoke all on public.app_checkout_attempts from anon, authenticated;

drop policy if exists app_checkout_attempts_dev_select on public.app_checkout_attempts;
create policy app_checkout_attempts_dev_select on public.app_checkout_attempts for select to authenticated
using (public.is_panel_admin_role());

create or replace function public.expire_abandoned_checkouts(p_minutes integer default 30)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_count integer := 0;
begin
  update public.app_checkout_attempts
  set status = 'abandoned', updated_at = now()
  where status = 'initiated'
    and created_at < now() - make_interval(mins => greatest(1, coalesce(p_minutes, 30)));
  get diagnostics v_count = row_count;
  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.expire_abandoned_checkouts(integer) from public, anon, authenticated;
grant execute on function public.expire_abandoned_checkouts(integer) to service_role;

-- ============================================================================
-- 7) Monitor de salud del ecosistema
-- ============================================================================
create table if not exists public.app_system_health (
  id int primary key default 1 check (id = 1),
  status text not null default 'unknown',
  checked_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.app_system_health enable row level security;
revoke all on public.app_system_health from anon, authenticated;

drop policy if exists app_system_health_dev_select on public.app_system_health;
create policy app_system_health_dev_select on public.app_system_health for select to authenticated
using (public.is_panel_admin_role());

create or replace function public.get_fase1_health()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_failed integer;
  v_last_webhook timestamptz;
  v_config record;
  v_status text;
begin
  if not public.is_service_role_context() and (v_uid is null or not public.is_panel_admin_role()) then
    raise exception 'not_authorized';
  end if;

  select * into v_config from public.app_security_config where id = 1;
  select count(*)::int into v_failed from public.mp_webhook_failures where resolved_at is null;
  select max(received_at) into v_last_webhook from public.mp_webhook_events;

  v_status := case
    when coalesce(v_config.kill_switch_enabled, false) then 'kill_switch'
    when v_failed > 0 and v_last_webhook is not null and v_last_webhook < now() - interval '1 hour' then 'degraded'
    when v_failed > 0 then 'warning'
    else 'healthy'
  end;

  return jsonb_build_object(
    'status', v_status,
    'checked_at', now(),
    'webhook_failures_unresolved', coalesce(v_failed, 0),
    'last_webhook_at', v_last_webhook,
    'last_webhook_event', (select event_key from public.mp_webhook_events order by received_at desc limit 1),
    'mandatory_min_version', v_config.mandatory_min_version,
    'min_supported_version', v_config.min_supported_version,
    'kill_switch_enabled', coalesce(v_config.kill_switch_enabled, false),
    'offline_grace_hours', coalesce(v_config.offline_grace_hours, 72),
    'rate_limit_access_per_min', coalesce(v_config.rate_limit_access_per_min, 60),
    'rate_limit_checkout_per_min', coalesce(v_config.rate_limit_checkout_per_min, 10),
    'coupons_active', (select count(*) from public.app_coupons where is_active = true),
    'active_plans', (select count(*) from public.app_plans where is_active = true),
    'active_devices', (select count(*) from public.app_devices where coalesce(disabled, false) = false)
  );
end;
$$;

revoke all on function public.get_fase1_health() from public;
grant execute on function public.get_fase1_health() to authenticated, service_role;

create or replace function public.get_fase1_commercial_stats()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if not public.is_service_role_context() and (v_uid is null or not public.is_panel_admin_role()) then
    raise exception 'not_authorized';
  end if;
  return jsonb_build_object(
    'checkouts_initiated', (select count(*) from public.app_checkout_attempts where status = 'initiated'),
    'checkouts_abandoned', (select count(*) from public.app_checkout_attempts where status = 'abandoned'),
    'checkouts_approved', (select count(*) from public.app_checkout_attempts where status = 'approved'),
    'revenue_approved', coalesce((select sum(amount) from public.app_checkout_attempts where status = 'approved'), 0),
    'coupons_count', (select count(*) from public.app_coupons),
    'coupons_uses', coalesce((select sum(used_count) from public.app_coupons), 0),
    'webhook_events_processed', (select count(*) from public.mp_webhook_events where processed_at is not null),
    'webhook_duplicates_blocked', (select count(*) from public.mp_webhook_events where processed_at is null and attempts > 1),
    'webhook_failures_open', (select count(*) from public.mp_webhook_failures where resolved_at is null),
    'rate_limited_requests_24h', (select count(*) from public.panel_security_audit_logs where reason = 'rate_limited' and created_at >= now() - interval '24 hours')
  );
end;
$$;

revoke all on function public.get_fase1_commercial_stats() from public;
grant execute on function public.get_fase1_commercial_stats() to authenticated, service_role;

-- ============================================================================
-- 8) register_app_device: control real de dispositivos/sesion segun plan
-- ============================================================================
drop function if exists public.register_app_device(text, text, text, text, text);

create or replace function public.register_app_device(
  p_device_id text,
  p_device_kind text default 'mobile',
  p_label text default null,
  p_platform text default null,
  p_app_version text default null,
  p_user_id uuid default null
)
returns table(ok boolean, reason text, max_devices integer, current_count integer)
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := coalesce(p_user_id, auth.uid());
  v_membership record;
  v_plan record;
  v_apps record;
  v_kind text := case when lower(coalesce(p_device_kind, 'mobile')) = 'pc' then 'pc' else 'mobile' end;
  v_limit integer := 1;
  v_count integer := 0;
  v_existing record;
  v_allowed boolean := false;
begin
  if p_user_id is not null and not public.is_service_role_context() then
    return query select false, 'unauthorized'::text, 0, 0;
    return;
  end if;
  if v_uid is null then
    return query select false, 'unauthorized'::text, 0, 0;
    return;
  end if;
  if coalesce(btrim(p_device_id), '') = '' then
    return query select false, 'missing_device_id'::text, 0, 0;
    return;
  end if;

  select * into v_membership from public.app_memberships where user_id = v_uid limit 1;
  if not found then
    insert into public.app_memberships(user_id, email, status, plan_type)
    select v_uid, u.email, 'pending_payment', 'one_time' from auth.users u where u.id = v_uid
    on conflict (user_id) do nothing;
    select * into v_membership from public.app_memberships where user_id = v_uid limit 1;
  end if;

  v_allowed := (
    public.is_panel_developer()
    or v_membership.status = 'free_override'
    or (v_membership.status = 'active' and (v_membership.expires_at is null or v_membership.expires_at > now()))
    or (v_membership.status = 'trial' and v_membership.trial_ends_at is not null and v_membership.trial_ends_at > now())
    or (v_membership.status = 'trial' and v_membership.expires_at is not null and v_membership.expires_at > now())
  );
  if not v_allowed then
    return query select false, 'membership_inactive'::text, 0, 0;
    return;
  end if;

  if v_membership.plan_id is not null then
    select * into v_plan from public.app_plans where id = v_membership.plan_id;
  elsif v_membership.plan_code is not null then
    select * into v_plan from public.app_plans where code = v_membership.plan_code;
  end if;
  select * into v_apps from public.apps order by created_at asc limit 1;

  v_limit := greatest(1, coalesce(v_membership.max_devices, v_plan.max_devices, (coalesce(v_apps.max_mobile_devices, 1) + coalesce(v_apps.max_pc_devices, 0)), 1));

  select * into v_existing from public.app_devices where user_id = v_uid and device_id = p_device_id limit 1;
  if v_existing.id is not null then
    if coalesce(v_existing.disabled, false) then
      return query select false, 'device_blocked'::text, v_limit, (select count(*)::int from public.app_devices where user_id = v_uid and coalesce(disabled, false) = false);
      return;
    end if;
    update public.app_devices
      set device_kind = v_kind,
          label = coalesce(nullif(btrim(p_label), ''), label),
          platform = coalesce(nullif(btrim(p_platform), ''), platform),
          app_version = coalesce(nullif(btrim(p_app_version), ''), app_version),
          membership_id = coalesce(v_membership.id, membership_id),
          last_seen_at = now(),
          updated_at = now()
      where id = v_existing.id;
    select count(*)::int into v_count from public.app_devices where user_id = v_uid and coalesce(disabled, false) = false;
    return query select true, 'ok'::text, v_limit, v_count;
    return;
  end if;

  select count(*)::int into v_count from public.app_devices where user_id = v_uid and coalesce(disabled, false) = false;
  if v_count >= v_limit then
    return query select false, 'device_limit_reached'::text, v_limit, v_count;
    return;
  end if;

  insert into public.app_devices(user_id, membership_id, device_id, device_kind, label, platform, app_version, last_seen_at, first_seen_at)
  values (v_uid, v_membership.id, p_device_id, v_kind, nullif(btrim(p_label), ''), nullif(btrim(p_platform), ''), nullif(btrim(p_app_version), ''), now(), now());

  select count(*)::int into v_count from public.app_devices where user_id = v_uid and coalesce(disabled, false) = false;
  return query select true, 'registered'::text, v_limit, v_count;
end;
$$;

revoke all on function public.register_app_device(text, text, text, text, text, uuid) from public;
grant execute on function public.register_app_device(text, text, text, text, text, uuid) to authenticated, service_role;

-- ============================================================================
-- 9) Realtime publication (best effort, sin duplicados)
-- ============================================================================
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'app_memberships', 'app_devices', 'app_coupons', 'mp_webhook_failures',
      'mp_webhook_events', 'app_checkout_attempts', 'app_security_config'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

commit;

notify pgrst, 'reload schema';
