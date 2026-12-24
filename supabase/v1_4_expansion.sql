-- v1.4 expansion (idempotente)
create extension if not exists pgcrypto;

create or replace function public.set_updated_at_generic()
returns trigger
language plpgsql
as $fn$
begin
  new.updated_at = now();
  return new;
end;
$fn$;

-- apps config (app_memberships owner lives in public.apps)
alter table public.apps add column if not exists free_trial_enabled boolean not null default false;
alter table public.apps add column if not exists free_trial_days integer not null default 7;
alter table public.apps add column if not exists max_mobile_devices integer not null default 1;
alter table public.apps add column if not exists max_pc_devices integer not null default 0;
alter table public.apps add column if not exists referral_reward_days integer not null default 0;
alter table public.apps add column if not exists referral_reward_percent numeric(6,2) not null default 0;
alter table public.apps add column if not exists referral_enabled boolean not null default true;
alter table public.apps add column if not exists sponsor_enabled boolean not null default false;
alter table public.apps add column if not exists sponsor_show_in_app boolean not null default false;
alter table public.apps add column if not exists sponsor_show_in_booking boolean not null default false;
alter table public.apps add column if not exists sponsor_title text;
alter table public.apps add column if not exists sponsor_rubro text;
alter table public.apps add column if not exists sponsor_cta_type text;
alter table public.apps add column if not exists sponsor_cta_text text;
alter table public.apps add column if not exists sponsor_url text;
alter table public.apps add column if not exists booking_fee_enabled boolean not null default false;
alter table public.apps add column if not exists booking_fee_percent numeric(6,2) not null default 0;
alter table public.apps add column if not exists support_email text;
alter table public.apps add column if not exists support_whatsapp text;
alter table public.apps add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'apps_max_mobile_devices_non_negative') then
    alter table public.apps add constraint apps_max_mobile_devices_non_negative check (max_mobile_devices >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'apps_max_pc_devices_non_negative') then
    alter table public.apps add constraint apps_max_pc_devices_non_negative check (max_pc_devices >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'apps_free_trial_days_non_negative') then
    alter table public.apps add constraint apps_free_trial_days_non_negative check (free_trial_days >= 0);
  end if;
end $$;

-- plans
create table if not exists public.app_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  price numeric(12,2) not null default 0,
  currency text not null default 'ARS',
  max_devices integer not null default 1,
  online_booking_enabled boolean not null default false,
  features jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_app_plans_updated_at on public.app_plans;
create trigger trg_app_plans_updated_at before update on public.app_plans
for each row execute function public.set_updated_at_generic();

alter table public.app_plans enable row level security;
drop policy if exists app_plans_public_select on public.app_plans;
create policy app_plans_public_select on public.app_plans for select using (is_active = true);
drop policy if exists app_plans_owner_all on public.app_plans;
create policy app_plans_owner_all on public.app_plans for all to authenticated
using (exists (select 1 from public.apps a where a.owner_id = auth.uid()))
with check (exists (select 1 from public.apps a where a.owner_id = auth.uid()));

insert into public.app_plans (code, name, price, currency, max_devices, online_booking_enabled, features, is_active, sort_order)
values
  ('inicial', 'Inicial', 15000, 'ARS', 1, false, '["agenda basica"]'::jsonb, true, 10),
  ('estudio', 'Estudio', 25000, 'ARS', 2, true, '["agenda","turnos online"]'::jsonb, true, 20),
  ('clinica', 'Clínica', 40000, 'ARS', 4, true, '["agenda","turnos online","equipo"]'::jsonb, true, 30)
on conflict (code) do update set
  name = excluded.name,
  price = excluded.price,
  currency = excluded.currency,
  max_devices = excluded.max_devices,
  online_booking_enabled = excluded.online_booking_enabled,
  features = excluded.features,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order,
  updated_at = now();



-- anti double booking: a single owner cannot have two active requests for the same starts_at
do 
begin
  if exists (
    select 1 from public.appointment_requests
    where owner is not null and starts_at is not null and status not in ('cancelled', 'rejected')
    group by owner, starts_at
    having count(*) > 1
  ) then
    with ranked as (
      select id,
             row_number() over (partition by owner, starts_at order by created_at asc, id asc) as rn
      from public.appointment_requests
      where owner is not null and starts_at is not null and status not in ('cancelled', 'rejected')
    )
    update public.appointment_requests ar
      set status = 'cancelled',
          approval_status = case
            when ar.deposit_status = 'paid' then 'cancelled_by_client'
            else coalesce(ar.approval_status, 'not_required')
          end,
          updated_at = now()
      from ranked r
      where ar.id = r.id and r.rn > 1;
  end if;
end ;

create unique index if not exists appointment_requests_owner_starts_at_active_uidx
  on public.appointment_requests (owner, starts_at)
  where status not in ('cancelled', 'rejected');
-- helper: referral reward application (idempotent)
create or replace function public.grant_referral_reward(p_referred_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_ref record;
  v_cfg record;
  v_referrer_membership record;
  v_referred_membership record;
  v_days integer := 0;
  v_pct numeric := 0;
  v_now timestamptz := now();
  v_base timestamptz;
begin
  if p_referred_user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'missing_user');
  end if;
  select * into v_ref from public.app_referrals where referred_user_id = p_referred_user_id limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_referral');
  end if;
  if v_ref.status = 'rewarded' then
    return jsonb_build_object('ok', true, 'reason', 'already_rewarded');
  end if;

  select * into v_cfg from public.apps order by created_at asc limit 1;
  select * into v_referrer_membership from public.app_memberships where user_id = v_ref.referrer_user_id limit 1;
  select * into v_referred_membership from public.app_memberships where user_id = v_ref.referred_user_id limit 1;

  v_days := greatest(0, coalesce(v_ref.reward_days, 0), coalesce(v_cfg.referral_reward_days, 0));
  v_pct := greatest(0, coalesce(v_ref.reward_percent, 0), coalesce(v_cfg.referral_reward_percent, 0));

  if v_days > 0 and v_referrer_membership.user_id is not null then
    v_base := coalesce(v_referrer_membership.expires_at, v_now);
    if v_base < v_now then v_base := v_now; end if;
    update public.app_memberships
      set expires_at = v_base + make_interval(days => v_days),
          status = case when status in ('pending_payment','expired') then 'active' else status end,
          updated_at = v_now
      where user_id = v_ref.referrer_user_id;
  end if;

  if v_pct > 0 and v_referred_membership.user_id is not null then
    update public.app_memberships
      set discount_percent = greatest(coalesce(discount_percent,0), v_pct),
          updated_at = v_now
      where user_id = v_ref.referred_user_id;
  end if;

  update public.app_referrals
    set status = 'rewarded', reward_days = v_days, reward_percent = v_pct, rewarded_at = v_now, updated_at = v_now
    where id = v_ref.id;

  return jsonb_build_object('ok', true, 'reward_days', v_days, 'reward_percent', v_pct);
end;
$fn$;

revoke all on function public.grant_referral_reward(uuid) from public;
revoke all on function public.grant_referral_reward(uuid) from anon;
revoke all on function public.grant_referral_reward(uuid) from authenticated;
grant execute on function public.grant_referral_reward(uuid) to service_role;

-- device register RPC (called by app)
drop function if exists public.register_app_device(text, text, text, text, text);
create or replace function public.register_app_device(
  p_device_id text,
  p_device_kind text default 'mobile',
  p_label text default null,
  p_platform text default null,
  p_app_version text default null
)
returns table(ok boolean, reason text, max_devices integer, current_count integer)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_uid uuid := auth.uid();
  v_membership record;
  v_plan record;
  v_kind text := case when lower(coalesce(p_device_kind,'mobile')) = 'pc' then 'pc' else 'mobile' end;
  v_limit integer := 1;
  v_count integer := 0;
  v_existing uuid;
begin
  if v_uid is null then
    return query select false, 'unauthorized'::text, 0, 0;
    return;
  end if;
  if coalesce(btrim(p_device_id),'') = '' then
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

  if v_membership.plan_id is not null then
    select * into v_plan from public.app_plans where id = v_membership.plan_id;
  elsif v_membership.plan_code is not null then
    select * into v_plan from public.app_plans where code = v_membership.plan_code;
  end if;

  v_limit := greatest(1, coalesce(v_membership.max_devices, v_plan.max_devices, 1));
  if v_kind = 'pc' then
    -- for now PC shares same cap; owner config may extend via max_devices/plan
    v_limit := greatest(1, coalesce(v_membership.max_devices, v_plan.max_devices, 1));
  end if;

  select id into v_existing from public.app_devices where user_id = v_uid and device_id = p_device_id limit 1;
  if v_existing is not null then
    update public.app_devices
      set device_kind = v_kind,
          label = coalesce(nullif(btrim(p_label),''), label),
          platform = coalesce(nullif(btrim(p_platform),''), platform),
          app_version = coalesce(nullif(btrim(p_app_version),''), app_version),
          membership_id = coalesce(v_membership.id, membership_id),
          last_seen_at = now(),
          updated_at = now()
      where id = v_existing;
    select count(*)::int into v_count from public.app_devices where user_id = v_uid;
    return query select true, 'ok'::text, v_limit, v_count;
    return;
  end if;

  select count(*)::int into v_count from public.app_devices where user_id = v_uid;
  if v_count >= v_limit then
    return query select false, 'device_limit_reached'::text, v_limit, v_count;
    return;
  end if;

  insert into public.app_devices(user_id, membership_id, device_id, device_kind, label, platform, app_version, last_seen_at)
  values (v_uid, v_membership.id, p_device_id, v_kind, nullif(btrim(p_label),''), nullif(btrim(p_platform),''), nullif(btrim(p_app_version),''), now());

  select count(*)::int into v_count from public.app_devices where user_id = v_uid;
  return query select true, 'registered'::text, v_limit, v_count;
end;
$fn$;

revoke all on function public.register_app_device(text, text, text, text, text) from public;
grant execute on function public.register_app_device(text, text, text, text, text) to authenticated;

-- public booking profile by slug
drop function if exists public.get_public_booking_profile(text);
create or replace function public.get_public_booking_profile(p_slug text)
returns table(
  owner uuid,
  slug text,
  business_name text,
  logo_url text,
  deposit_percent numeric,
  deposit_mode text,
  refund_window_hours integer,
  auto_accept_deposits boolean,
  reschedule_enabled boolean,
  cancel_enabled boolean,
  booking_enabled boolean,
  booking_fee_enabled boolean
)
language sql
security definer
set search_path = public
as $fn$
  select
    bs.owner,
    coalesce(bs.public_slug, p.slug) as slug,
    coalesce(nullif(btrim(p.business_name),''), nullif(btrim(to_jsonb(p)->>'full_name'),''), nullif(btrim(to_jsonb(p)->>'name'),''), 'Estudio') as business_name,
    (to_jsonb(p)->>'logo_url') as logo_url,
    coalesce(bs.deposit_percent, 30) as deposit_percent,
    coalesce(bs.deposit_mode, 'percent') as deposit_mode,
    coalesce(bs.refund_window_hours, 24) as refund_window_hours,
    coalesce(bs.auto_accept_deposits, false) as auto_accept_deposits,
    coalesce(bs.reschedule_enabled, true) as reschedule_enabled,
    coalesce(bs.cancel_enabled, true) as cancel_enabled,
    coalesce(bs.booking_enabled, true) as booking_enabled,
    coalesce((select a.booking_fee_enabled from public.apps a order by a.created_at asc limit 1), false) as booking_fee_enabled
  from public.booking_settings bs
  join public.profiles p on p.id = bs.owner
  
  where (bs.public_slug = p_slug or p.slug = p_slug)
  limit 1;
$fn$;

revoke all on function public.get_public_booking_profile(text) from public;
grant execute on function public.get_public_booking_profile(text) to anon, authenticated;


-- client appointments by slug + phone
drop function if exists public.get_client_appointments_by_slug(text, text);
create or replace function public.get_client_appointments_by_slug(p_slug text, p_phone text)
returns table(
  id uuid,
  owner uuid,
  service_name text,
  starts_at timestamptz,
  status text,
  approval_status text,
  deposit_status text,
  deposit_amount numeric,
  booking_code text,
  public_slug text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_owner uuid;
  v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
begin
  if length(v_phone) < 8 or length(v_phone) > 15 then
    return;
  end if;
  select bs.owner into v_owner
  from public.booking_settings bs
  left join public.profiles p on p.id = bs.owner
  where bs.public_slug = p_slug or p.slug = p_slug
  limit 1;
  if v_owner is null then
    return;
  end if;
  return query
  select ar.id, ar.owner, coalesce(ar.service_name, (to_jsonb(ar)->>'services_text')) as service_name,
         coalesce(ar.starts_at, ((to_jsonb(ar)->>'slot_starts_at')::timestamptz)) as starts_at,
         coalesce(ar.status,'pending') as status,
         coalesce(ar.approval_status,'not_required') as approval_status,
         coalesce(ar.deposit_status,'none') as deposit_status,
         coalesce(ar.deposit_amount,0) as deposit_amount,
         ar.booking_code,
         coalesce(ar.public_slug, p_slug) as public_slug,
         ar.created_at
  from public.appointment_requests ar
  where ar.owner = v_owner
    and (
      regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'), ''), '\D', '', 'g') = v_phone
      or right(regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'), ''), '\D', '', 'g'), 8) = right(v_phone, 8)
    )
  order by coalesce(ar.starts_at, ((to_jsonb(ar)->>'slot_starts_at')::timestamptz), ar.created_at) desc
  limit 100;
end;
$fn$;

revoke all on function public.get_client_appointments_by_slug(text, text) from public;
grant execute on function public.get_client_appointments_by_slug(text, text) to anon, authenticated;

-- cancel by slug + code/phone
drop function if exists public.cancel_client_appointment_by_slug(text, text, text);
create or replace function public.cancel_client_appointment_by_slug(p_slug text, p_phone text, p_booking_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_owner uuid;
  v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  v_row record;
begin
  if length(v_phone) < 8 or length(v_phone) > 15 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_phone');
  end if;
  if upper(btrim(coalesce(p_booking_code,''))) !~ '^(AS-)?[A-Z0-9]{6,8}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  select bs.owner into v_owner from public.booking_settings bs left join public.profiles p on p.id = bs.owner where bs.public_slug = p_slug or p.slug = p_slug limit 1;
  if v_owner is null then return jsonb_build_object('ok', false, 'reason', 'slug_not_found'); end if;
  select * into v_row from public.appointment_requests ar
   where ar.owner = v_owner
     and upper(coalesce(ar.booking_code,'')) = upper(coalesce(p_booking_code,''))
     and (regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'),''), '\D', '', 'g') = v_phone or right(regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'),''), '\D', '', 'g'),8)=right(v_phone,8))
   limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(v_row.status,'') in ('cancelled','completed') then
    return jsonb_build_object('ok', false, 'reason', 'not_cancellable');
  end if;
  update public.appointment_requests
    set status = 'cancelled', approval_status = case when deposit_status = 'paid' then 'cancelled_by_client' else coalesce(approval_status,'not_required') end, updated_at = now()
    where id = v_row.id;
  return jsonb_build_object('ok', true, 'appointment_id', v_row.id, 'deposit_status', coalesce(v_row.deposit_status,'none'));
end;
$fn$;

revoke all on function public.cancel_client_appointment_by_slug(text, text, text) from public;
grant execute on function public.cancel_client_appointment_by_slug(text, text, text) to anon, authenticated;

-- reschedule by slug + code/phone
drop function if exists public.reschedule_client_appointment_by_slug(text, text, text, timestamptz);
create or replace function public.reschedule_client_appointment_by_slug(p_slug text, p_phone text, p_booking_code text, p_new_starts_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_owner uuid;
  v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  v_row record;
begin
  if length(v_phone) < 8 or length(v_phone) > 15 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_phone');
  end if;
  if upper(btrim(coalesce(p_booking_code,''))) !~ '^(AS-)?[A-Z0-9]{6,8}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  if p_new_starts_at is null or p_new_starts_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'invalid_date');
  end if;
  select bs.owner into v_owner from public.booking_settings bs left join public.profiles p on p.id = bs.owner where bs.public_slug = p_slug or p.slug = p_slug limit 1;
  if v_owner is null then return jsonb_build_object('ok', false, 'reason', 'slug_not_found'); end if;
  select * into v_row from public.appointment_requests ar
   where ar.owner = v_owner
     and upper(coalesce(ar.booking_code,'')) = upper(coalesce(p_booking_code,''))
     and (regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'),''), '\D', '', 'g') = v_phone or right(regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'),''), '\D', '', 'g'),8)=right(v_phone,8))
   limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(v_row.status,'') in ('cancelled','completed') then
    return jsonb_build_object('ok', false, 'reason', 'not_reschedulable');
  end if;
  if exists (
    select 1 from public.appointment_requests
    where owner = v_owner
      and id <> v_row.id
      and starts_at = p_new_starts_at
      and status not in ('cancelled','rejected')
  ) then
    return jsonb_build_object('ok', false, 'reason', 'slot_taken');
  end if;
  begin
    update public.appointment_requests
      set starts_at = p_new_starts_at,
          status = case when deposit_status = 'paid' then 'pending' else coalesce(status,'pending') end,
          approval_status = case when deposit_status = 'paid' then 'pending_approval' else approval_status end,
          updated_at = now()
      where id = v_row.id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'slot_taken');
  end;
  return jsonb_build_object('ok', true, 'appointment_id', v_row.id);
end;
$fn$;

revoke all on function public.reschedule_client_appointment_by_slug(text, text, text, timestamptz) from public;
grant execute on function public.reschedule_client_appointment_by_slug(text, text, text, timestamptz) to anon, authenticated;

-- realtime/publication best effort
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='app_devices'
    ) then execute 'alter publication supabase_realtime add table public.app_devices'; end if;
    if not exists (
      select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='app_plans'
    ) then execute 'alter publication supabase_realtime add table public.app_plans'; end if;
    if not exists (
      select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='appointment_requests'
    ) then execute 'alter publication supabase_realtime add table public.appointment_requests'; end if;
  end if;
end $$;

grant select on public.app_plans to anon, authenticated;
grant select, insert, update, delete on public.app_devices to authenticated;
grant select on public.app_referrals to authenticated;

-- keep existing appointment_requests policies untouched; owner RLS should already exist in base schema.
