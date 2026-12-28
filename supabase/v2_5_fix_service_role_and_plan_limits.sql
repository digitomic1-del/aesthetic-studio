-- v2_5_fix_service_role_and_plan_limits.sql
-- Corrige la deteccion de service_role con los claims JWT actuales de PostgREST,
-- centraliza la resolucion del plan de la membresia (SSOT app_plans) y aplica
-- limites de plan reales en DB. Idempotente. No borra datos.

begin;

-- ============================================================================
-- 1) service_role: PostgREST actual expone request.jwt.claims (JSON), no solo
--    request.jwt.claim.role. Sin esto los triggers/guards y RPCs admin fallan.
-- ============================================================================
create or replace function public.is_service_role_context()
returns boolean
language sql
stable
as $$
  select coalesce(
    case
      when coalesce(current_setting('request.jwt.claims', true), '') ~ '^[[:space:]]*\{'
        then (current_setting('request.jwt.claims', true))::jsonb ->> 'role'
      else null
    end,
    nullif(current_setting('request.jwt.claim.role', true), ''),
    ''
  ) = 'service_role';
$$;

revoke all on function public.is_service_role_context() from public;
grant execute on function public.is_service_role_context() to authenticated, service_role;

-- ============================================================================
-- 2) Resolucion unica del plan de una membresia. app_plans es la SSOT.
--    Plan por id -> plan por code -> compat legacy monthly/mensual -> base.
-- ============================================================================
create or replace function public.resolve_app_membership_plan(p_user_id uuid)
returns public.app_plans
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_mem public.app_memberships%rowtype;
  v_plan public.app_plans%rowtype;
  v_code text := '';
begin
  if p_user_id is not null then
    select * into v_mem from public.app_memberships where user_id = p_user_id limit 1;
  end if;

  if found then
    if v_mem.plan_id is not null then
      select * into v_plan from public.app_plans where id = v_mem.plan_id limit 1;
      if found then
        return v_plan;
      end if;
    end if;

    v_code := lower(btrim(coalesce(v_mem.plan_code, '')));
    if v_code = '' then
      v_code := lower(btrim(coalesce(v_mem.plan_type, '')));
    end if;

    if v_code <> '' then
      select * into v_plan from public.app_plans where lower(btrim(code)) = v_code limit 1;
      if found then
        return v_plan;
      end if;
    end if;

    -- Compatibilidad con membresias legacy (no existe un plan 'monthly').
    -- Equivale al plan pago con agenda online (estudio).
    if v_code in ('monthly', 'mensual', 'legacy_monthly') then
      select * into v_plan from public.app_plans where lower(btrim(code)) = 'estudio' limit 1;
      if found then
        return v_plan;
      end if;
    end if;
  end if;

  select * into v_plan from public.app_plans where is_active = true order by sort_order asc, price asc limit 1;
  return v_plan;
end;
$$;

revoke all on function public.resolve_app_membership_plan(uuid) from public, anon, authenticated;
grant execute on function public.resolve_app_membership_plan(uuid) to service_role;

-- ============================================================================
-- 3) Limites reales en DB (triggers), basados solo en app_plans
--    max_services = 0 o max_monthly_jobs = 0 significan sin limite.
-- ============================================================================
drop trigger if exists lim_services on public.public_services;
drop trigger if exists lim_slots on public.slots;

create or replace function public.enforce_plan_limit_services()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.app_plans%rowtype;
  v_limit integer := 0;
  v_used integer := 0;
begin
  if new.owner is null then
    return new;
  end if;

  -- Un upsert sobre un servicio existente no consume un cupo nuevo.
  if new.local_id is not null and exists (
    select 1 from public.public_services s
    where s.owner = new.owner and s.local_id = new.local_id
  ) then
    return new;
  end if;

  v_plan := public.resolve_app_membership_plan(new.owner);
  if v_plan.id is null then
    return new;
  end if;

  v_limit := coalesce(v_plan.max_services, 0);
  if v_limit <= 0 then
    return new;
  end if;

  select count(*)::integer into v_used from public.public_services where owner = new.owner;
  if v_used >= v_limit then
    raise exception 'plan_limit_reached:services:%', v_limit;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_plan_limit_services on public.public_services;
create trigger trg_plan_limit_services
before insert on public.public_services
for each row execute function public.enforce_plan_limit_services();

create or replace function public.enforce_plan_limit_staff()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.app_plans%rowtype;
  v_limit integer := 1;
  v_used integer := 0;
begin
  if new.owner is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if exists (select 1 from public.studio_staff s where s.id = new.id and s.owner = new.owner) then
      return new;
    end if;
    if coalesce(new.is_active, true) is not true then
      return new;
    end if;
  elsif tg_op = 'UPDATE' then
    if coalesce(new.is_active, true) is not true then
      return new;
    end if;
    if coalesce(old.is_active, true) is true and old.owner = new.owner then
      return new;
    end if;
  else
    return new;
  end if;

  v_plan := public.resolve_app_membership_plan(new.owner);
  if v_plan.id is null then
    return new;
  end if;

  v_limit := greatest(1, coalesce(v_plan.max_staff, 1));
  select count(*)::integer into v_used
  from public.studio_staff s
  where s.owner = new.owner
    and coalesce(s.is_active, true) = true
    and s.id <> new.id;

  if v_used >= v_limit then
    raise exception 'plan_limit_reached:staff:%', v_limit;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_plan_limit_staff on public.studio_staff;
create trigger trg_plan_limit_staff
before insert or update of is_active, owner on public.studio_staff
for each row execute function public.enforce_plan_limit_staff();

create or replace function public.enforce_plan_limit_monthly_jobs()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.app_plans%rowtype;
  v_limit integer := 0;
  v_used integer := 0;
begin
  if new.owner is null then
    return new;
  end if;
  if coalesce(new.status, '') in ('cancelled', 'rejected') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if coalesce(old.status, '') not in ('cancelled', 'rejected') and old.owner = new.owner then
      return new;
    end if;
  end if;

  v_plan := public.resolve_app_membership_plan(new.owner);
  if v_plan.id is null then
    return new;
  end if;

  v_limit := coalesce(v_plan.max_monthly_jobs, 0);
  if v_limit <= 0 then
    return new;
  end if;

  select count(*)::integer into v_used
  from public.appointment_requests r
  where r.owner = new.owner
    and r.id <> new.id
    and coalesce(r.status, '') not in ('cancelled', 'rejected')
    and r.created_at >= date_trunc('month', now());

  if v_used >= v_limit then
    raise exception 'plan_limit_reached:monthly_jobs:%', v_limit;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_plan_limit_monthly_jobs on public.appointment_requests;
create trigger trg_plan_limit_monthly_jobs
before insert or update of status, owner on public.appointment_requests
for each row execute function public.enforce_plan_limit_monthly_jobs();

-- ============================================================================
-- 4) check_app_plan_limit: calcula el uso real en DB, no confia en p_used
--    (solo branches usa p_used porque no existe tabla remota de sucursales).
-- ============================================================================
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
  v_plan public.app_plans%rowtype;
  v_resource text := lower(btrim(coalesce(p_resource, '')));
  v_limit integer := 0;
  v_allowed boolean := true;
  v_reason text := 'ok';
  v_used integer := greatest(0, coalesce(p_used, 0));
begin
  if not public.is_service_role_context() and auth.uid() is distinct from p_user_id then
    raise exception 'forbidden';
  end if;

  v_plan := public.resolve_app_membership_plan(p_user_id);
  if v_plan.id is null then
    return jsonb_build_object('allowed', false, 'reason', 'no_plan', 'resource', v_resource, 'limit', 0, 'used', 0);
  end if;

  if v_resource = 'staff' then
    select count(*)::integer into v_used
    from public.studio_staff s
    where s.owner = p_user_id and coalesce(s.is_active, true) = true;
  elsif v_resource = 'services' then
    select count(*)::integer into v_used
    from public.public_services s
    where s.owner = p_user_id;
  elsif v_resource = 'monthly_jobs' then
    select count(*)::integer into v_used
    from public.appointment_requests r
    where r.owner = p_user_id
      and coalesce(r.status, '') not in ('cancelled', 'rejected')
      and r.created_at >= date_trunc('month', now());
  end if;

  if v_resource = 'advanced_reports' then
    v_allowed := coalesce(v_plan.advanced_reports, false);
    v_reason := case when v_allowed then 'ok' else 'plan_upgrade_required' end;
  else
    case v_resource
      when 'staff' then v_limit := greatest(1, coalesce(v_plan.max_staff, 1));
      when 'branches' then v_limit := greatest(1, coalesce(v_plan.max_branches, 1));
      when 'services' then v_limit := coalesce(v_plan.max_services, 0);
      when 'monthly_jobs' then v_limit := coalesce(v_plan.max_monthly_jobs, 0);
      else
        return jsonb_build_object('allowed', false, 'reason', 'unknown_resource', 'resource', v_resource, 'limit', 0, 'used', v_used);
    end case;

    if v_limit > 0 and v_used >= v_limit then
      v_allowed := false;
      v_reason := 'plan_limit_reached';
    end if;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'reason', v_reason,
    'resource', v_resource,
    'limit', v_limit,
    'used', v_used,
    'plan_code', v_plan.code,
    'plan_name', v_plan.name,
    'plan_id', v_plan.id,
    'ad_free', coalesce(v_plan.ad_free, false)
  );
end;
$$;

revoke all on function public.check_app_plan_limit(uuid, text, integer) from public, anon;
grant execute on function public.check_app_plan_limit(uuid, text, integer) to authenticated, service_role;

-- ============================================================================
-- 5) get_public_booking_profile plan-aware:
--    - booking_enabled exige membresia activa + plan con online_booking_enabled
--    - expone online_booking_enabled para la UI publica
-- ============================================================================
drop function if exists public.get_public_booking_profile(text);

create function public.get_public_booking_profile(p_slug text)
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
  booking_fee_enabled boolean,
  address_text text,
  google_maps_url text,
  instagram_url text,
  whatsapp_contact text,
  schedule_summary text,
  bio_description text,
  online_booking_enabled boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    bs.owner,
    coalesce(bs.public_slug, p.slug) as slug,
    coalesce(p.business_name, 'Estudio') as business_name,
    p.logo_url as logo_url,
    coalesce(bs.deposit_percent, 30) as deposit_percent,
    coalesce(bs.deposit_mode, 'percent') as deposit_mode,
    coalesce(bs.refund_window_hours, 24) as refund_window_hours,
    coalesce(bs.auto_accept_deposits, false) as auto_accept_deposits,
    coalesce(bs.reschedule_enabled, true) as reschedule_enabled,
    coalesce(bs.cancel_enabled, true) as cancel_enabled,
    (
      coalesce(bs.booking_enabled, true)
      and coalesce(plan.online_booking_enabled, true)
      and (
        exists (
          select 1 from public.app_memberships m
          where m.user_id = bs.owner
            and (
              (m.status = 'active' and (m.expires_at is null or m.expires_at > now()))
              or (m.status = 'trial' and (
                (m.trial_ends_at is not null and m.trial_ends_at > now())
                or (m.expires_at is not null and m.expires_at > now())
              ))
              or m.status = 'free_override'
            )
        )
        or exists (
          select 1 from public.panel_profiles pp
          where pp.id = bs.owner and lower(coalesce(pp.role, '')) = 'developer'
        )
      )
    ) as booking_enabled,
    coalesce((select a.booking_fee_enabled from public.apps a order by a.created_at asc limit 1), false) as booking_fee_enabled,
    bs.address_text,
    bs.google_maps_url,
    bs.instagram_url,
    bs.whatsapp_contact,
    bs.schedule_summary,
    bs.bio_description,
    coalesce(plan.online_booking_enabled, false) as online_booking_enabled
  from public.booking_settings bs
  join public.profiles p on p.id = bs.owner
  left join lateral (
    select rp.online_booking_enabled
    from public.resolve_app_membership_plan(bs.owner) rp
  ) plan on true
  where (bs.public_slug = p_slug or p.slug = p_slug)
  limit 1;
$$;

revoke all on function public.get_public_booking_profile(text) from public;
grant execute on function public.get_public_booking_profile(text) to anon, authenticated, service_role;

commit;
