-- v1_7_command_center_pro.sql
-- Command Center PRO: auditoria admin, cobros manuales, tracking sponsor y KPIs unificados.
-- Idempotente. Ejecutar en Supabase SQL Editor / CLI.

create extension if not exists pgcrypto;

-- 1) Auditoria administrativa (solo owner/developer)
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid references auth.users(id) on delete set null,
  action_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs(created_at desc);
create index if not exists admin_audit_logs_target_idx on public.admin_audit_logs(target_user_id, created_at desc);
create index if not exists admin_audit_logs_action_idx on public.admin_audit_logs(action_type, created_at desc);

alter table public.admin_audit_logs enable row level security;

drop policy if exists admin_audit_logs_select_owner on public.admin_audit_logs;
create policy admin_audit_logs_select_owner on public.admin_audit_logs
for select to authenticated
using (public.is_panel_developer());

drop policy if exists admin_audit_logs_insert_owner on public.admin_audit_logs;
create policy admin_audit_logs_insert_owner on public.admin_audit_logs
for insert to authenticated
with check (public.is_panel_developer() and admin_user_id = auth.uid());

drop policy if exists admin_audit_logs_update_owner on public.admin_audit_logs;
create policy admin_audit_logs_update_owner on public.admin_audit_logs
for update to authenticated
using (public.is_panel_developer())
with check (public.is_panel_developer());

drop policy if exists admin_audit_logs_delete_owner on public.admin_audit_logs;
create policy admin_audit_logs_delete_owner on public.admin_audit_logs
for delete to authenticated
using (public.is_panel_developer());

revoke all on public.admin_audit_logs from anon;
grant select, insert, update, delete on public.admin_audit_logs to authenticated;

-- 2) Cobros manuales de suscripcion
create table if not exists public.manual_subscription_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_code text not null default 'manual',
  days_granted integer not null default 30 check (days_granted > 0 and days_granted <= 3650),
  amount_ars numeric(12,2) not null default 0 check (amount_ars >= 0),
  payment_method text not null check (payment_method in ('transferencia','efectivo','cortesia')),
  notes text,
  created_at timestamptz not null default now(),
  recorded_by uuid references auth.users(id) on delete set null
);

create index if not exists manual_subscription_payments_user_idx on public.manual_subscription_payments(user_id, created_at desc);
create index if not exists manual_subscription_payments_created_idx on public.manual_subscription_payments(created_at desc);

alter table public.manual_subscription_payments enable row level security;

drop policy if exists manual_subscription_payments_select_owner on public.manual_subscription_payments;
create policy manual_subscription_payments_select_owner on public.manual_subscription_payments
for select to authenticated
using (public.is_panel_developer());

drop policy if exists manual_subscription_payments_insert_owner on public.manual_subscription_payments;
create policy manual_subscription_payments_insert_owner on public.manual_subscription_payments
for insert to authenticated
with check (public.is_panel_developer() and (recorded_by is null or recorded_by = auth.uid()));

drop policy if exists manual_subscription_payments_update_owner on public.manual_subscription_payments;
create policy manual_subscription_payments_update_owner on public.manual_subscription_payments
for update to authenticated
using (public.is_panel_developer())
with check (public.is_panel_developer());

drop policy if exists manual_subscription_payments_delete_owner on public.manual_subscription_payments;
create policy manual_subscription_payments_delete_owner on public.manual_subscription_payments
for delete to authenticated
using (public.is_panel_developer());

revoke all on public.manual_subscription_payments from anon;
grant select, insert, update, delete on public.manual_subscription_payments to authenticated;

-- Columnas de compatibilidad idempotentes
alter table public.app_memberships add column if not exists trial_ends_at timestamptz;
alter table public.app_memberships add column if not exists auto_renews boolean not null default false;
alter table public.app_memberships add column if not exists next_billing_at timestamptz;
alter table public.app_devices add column if not exists disabled boolean not null default false;

-- 3) Contador de clics de sponsor
alter table public.apps add column if not exists sponsor_clicks integer not null default 0;
update public.apps set sponsor_clicks = 0 where sponsor_clicks is null;
alter table public.apps drop constraint if exists apps_sponsor_clicks_non_negative;
alter table public.apps add constraint apps_sponsor_clicks_non_negative check (sponsor_clicks >= 0);

create or replace function public.track_sponsor_click(p_app_id uuid default null, p_slug text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app_id uuid;
  v_clicks integer;
begin
  if p_app_id is not null then
    select id into v_app_id from public.apps where id = p_app_id limit 1;
  end if;

  if v_app_id is null and coalesce(trim(p_slug), '') <> '' then
    select a.id into v_app_id
    from public.apps a
    join public.booking_settings bs on bs.owner = a.owner_id
    where lower(coalesce(bs.public_slug, '')) = lower(trim(p_slug))
    limit 1;

    if v_app_id is null then
      select a.id into v_app_id
      from public.apps a
      join public.profiles p on p.id = a.owner_id
      where lower(coalesce(p.slug, '')) = lower(trim(p_slug))
      limit 1;
    end if;
  end if;

  if v_app_id is null then
    return 0;
  end if;

  update public.apps
  set sponsor_clicks = coalesce(sponsor_clicks, 0) + 1,
      updated_at = now()
  where id = v_app_id
  returning sponsor_clicks into v_clicks;

  return coalesce(v_clicks, 0);
end;
$$;

revoke all on function public.track_sponsor_click(uuid, text) from public;
grant execute on function public.track_sponsor_click(uuid, text) to anon, authenticated;

-- 4) KPIs unificados Command Center
create or replace function public.get_command_center_stats()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null or not public.is_panel_developer() then
    raise exception 'not_authorized';
  end if;

  select jsonb_build_object(
    'mrr_mp', coalesce((select sum(coalesce(amount_paid, 0)) from public.app_memberships where status in ('active','free_override') and coalesce(amount_paid, 0) > 0), 0),
    'mrr_manual', coalesce((select sum(coalesce(amount_ars, 0)) from public.manual_subscription_payments where created_at >= date_trunc('month', now())), 0),
    'mrr_total', coalesce((select sum(coalesce(amount_paid, 0)) from public.app_memberships where status in ('active','free_override') and coalesce(amount_paid, 0) > 0), 0)
      + coalesce((select sum(coalesce(amount_ars, 0)) from public.manual_subscription_payments where created_at >= date_trunc('month', now())), 0),
    'active_count', coalesce((select count(*) from public.app_memberships where status in ('active','free_override') and (expires_at is null or expires_at > now())), 0),
    'trial_count', coalesce((select count(*) from public.app_memberships where status = 'pending_payment' and trial_ends_at is not null and trial_ends_at > now()), 0),
    'due_soon_count', coalesce((select count(*) from public.app_memberships where status in ('active','pending_payment') and expires_at is not null and expires_at > now() and expires_at <= now() + interval '3 days'), 0),
    'inactive_studios_count', coalesce((
      select count(*) from public.profiles p
      left join lateral (
        select greatest(
          coalesce(p.created_at, 'epoch'::timestamptz),
          coalesce((select max(ar.created_at) from public.appointment_requests ar where ar.owner = p.id), 'epoch'::timestamptz),
          coalesce((select max(ci.created_at) from public.catalog_items ci where ci.owner = p.id), 'epoch'::timestamptz),
          coalesce((select max(bs.updated_at) from public.booking_settings bs where bs.owner = p.id), 'epoch'::timestamptz)
        ) as last_activity
      ) la on true
      where p.created_at < now() - interval '7 days'
        and coalesce(la.last_activity, p.created_at) < now() - interval '7 days'
    ), 0),
    'mobile_devices_count', coalesce((select count(*) from public.app_devices where coalesce(disabled,false) = false and lower(coalesce(device_kind,'mobile')) not in ('web','desktop','pc','mac','windows','linux')), 0),
    'pc_devices_count', coalesce((select count(*) from public.app_devices where coalesce(disabled,false) = false and lower(coalesce(device_kind,'')) in ('web','desktop','pc','mac','windows','linux')), 0),
    'sponsor_clicks_total', coalesce((select sum(coalesce(sponsor_clicks,0)) from public.apps), 0),
    'manual_payments_month_count', coalesce((select count(*) from public.manual_subscription_payments where created_at >= date_trunc('month', now())), 0),
    'mp_payments_month_count', coalesce((select count(*) from public.app_memberships where status in ('active','free_override') and coalesce(amount_paid,0) > 0 and coalesce(paid_at, updated_at, created_at) >= date_trunc('month', now())), 0)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_command_center_stats() from public;
grant execute on function public.get_command_center_stats() to authenticated;

-- 5) Reset contador sponsor (solo owner/developer)
create or replace function public.reset_sponsor_clicks(p_app_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_panel_developer() then
    raise exception 'not_authorized';
  end if;
  update public.apps set sponsor_clicks = 0, updated_at = now() where id = p_app_id;
end;
$$;

revoke all on function public.reset_sponsor_clicks(uuid) from public;
grant execute on function public.reset_sponsor_clicks(uuid) to authenticated;

notify pgrst, 'reload schema';
