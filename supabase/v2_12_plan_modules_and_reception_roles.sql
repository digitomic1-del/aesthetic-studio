-- v2_12_plan_modules_and_reception_roles.sql
-- FASE 9:
-- 1) Interruptores de modulos por plan en app_plans (SSOT) con defaults para inicial / estudio / clinica.
-- 2) Proteccion anti-borrado accidental: FK ON DELETE RESTRICT + trigger BEFORE DELETE que considera
--    membresias (plan_id, plan_code, legacy monthly), intentos de pago, pagos manuales y eventos historicos.
-- 3) Fallback seguro en resolve_app_membership_plan(): usuarios con membresia existente nunca degradan a inicial.
-- 4) RPC get_my_plan_entitlements() para el cliente autenticado (incluye planes archivados vinculados y owner_pin_set).
-- 5) PIN del Dueno Zero-Trust (bcrypt via extensions.pgcrypto) en public.owner_pins sin SELECT directo a clientes.
-- 6) check_app_plan_limit extendido para verificar switches de modulos ademas de limites numericos.
-- Idempotente. No borra datos, no toca webhooks MP ni OAuth.

begin;

-- ============================================================================
-- 1) Columnas de modulos por plan en app_plans
-- ============================================================================
alter table public.app_plans add column if not exists staff_roles_enabled boolean not null default false;
alter table public.app_plans add column if not exists technical_sheets_enabled boolean not null default true;
alter table public.app_plans add column if not exists digital_consents_enabled boolean not null default false;
alter table public.app_plans add column if not exists gift_cards_enabled boolean not null default false;
alter table public.app_plans add column if not exists session_packages_enabled boolean not null default false;
alter table public.app_plans add column if not exists stock_alerts_enabled boolean not null default false;
alter table public.app_plans add column if not exists ai_assistant_enabled boolean not null default false;
alter table public.app_plans add column if not exists referrals_enabled boolean not null default true;

-- Defaults especificos por plan comercial conocido (inicial / estudio / clinica)
update public.app_plans
set staff_roles_enabled = false,
    technical_sheets_enabled = true,
    digital_consents_enabled = false,
    gift_cards_enabled = false,
    session_packages_enabled = false,
    stock_alerts_enabled = false,
    ai_assistant_enabled = false,
    referrals_enabled = true
where lower(btrim(code)) = 'inicial';

update public.app_plans
set staff_roles_enabled = true,
    technical_sheets_enabled = true,
    digital_consents_enabled = true,
    gift_cards_enabled = true,
    session_packages_enabled = true,
    stock_alerts_enabled = true,
    ai_assistant_enabled = false,
    referrals_enabled = true
where lower(btrim(code)) = 'estudio';

update public.app_plans
set staff_roles_enabled = true,
    technical_sheets_enabled = true,
    digital_consents_enabled = true,
    gift_cards_enabled = true,
    session_packages_enabled = true,
    stock_alerts_enabled = true,
    ai_assistant_enabled = true,
    referrals_enabled = true,
    online_booking_enabled = true,
    advanced_reports = true,
    ad_free = true
where lower(btrim(code)) = 'clinica';

comment on column public.app_plans.staff_roles_enabled is 'Habilita switch Modo Dueno / Modo Recepcion con PIN (tambien activo si max_staff > 1).';
comment on column public.app_plans.technical_sheets_enabled is 'Ficha tecnica detallada de la clienta.';
comment on column public.app_plans.digital_consents_enabled is 'Consentimientos informados firmados.';
comment on column public.app_plans.gift_cards_enabled is 'Tarjetas regalo / gift cards del estudio.';
comment on column public.app_plans.session_packages_enabled is 'Paquetes de sesiones prepagos.';
comment on column public.app_plans.stock_alerts_enabled is 'Alertas de stock bajo y valorizacion de inventario.';
comment on column public.app_plans.ai_assistant_enabled is 'Asistente IA del estudio (/api/app/ai-assistant).';
comment on column public.app_plans.referrals_enabled is 'Programa de referidos habilitado para este plan.';

-- ============================================================================
-- 2) Proteccion anti-borrado: FKs ON DELETE RESTRICT + trigger global de vinculos
-- ============================================================================
update public.app_checkout_attempts ca
set plan_id = null
where ca.plan_id is not null
  and not exists (select 1 from public.app_plans p where p.id = ca.plan_id);

do $$
declare
  cname text;
begin
  for cname in
    select conname from pg_constraint
    where conrelid = 'public.app_memberships'::regclass
      and contype = 'f'
      and confrelid = 'public.app_plans'::regclass
  loop
    execute format('alter table public.app_memberships drop constraint %I', cname);
  end loop;

  for cname in
    select conname from pg_constraint
    where conrelid = 'public.app_checkout_attempts'::regclass
      and contype = 'f'
      and confrelid = 'public.app_plans'::regclass
  loop
    execute format('alter table public.app_checkout_attempts drop constraint %I', cname);
  end loop;
end;
$$;

alter table public.app_memberships
  add constraint app_memberships_plan_id_fkey
  foreign key (plan_id) references public.app_plans(id)
  on delete restrict;

alter table public.app_checkout_attempts
  add constraint app_checkout_attempts_plan_id_fkey
  foreign key (plan_id) references public.app_plans(id)
  on delete restrict;

create or replace function public.plan_linked_summary(p_plan_id uuid, p_plan_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text := lower(btrim(coalesce(p_plan_code, '')));
  v_members integer := 0;
  v_active_members integer := 0;
  v_auto_renew integer := 0;
  v_checkout integer := 0;
  v_manual integer := 0;
  v_events integer := 0;
  v_total integer := 0;
begin
  select count(*)::integer,
         count(*) filter (where lower(coalesce(status, '')) in ('active', 'trial', 'free_override') and (expires_at is null or expires_at > now()))::integer,
         count(*) filter (where coalesce(auto_renews, false) = true or mp_preapproval_id is not null)::integer
    into v_members, v_active_members, v_auto_renew
  from public.app_memberships m
  where (p_plan_id is not null and m.plan_id = p_plan_id)
     or (m.plan_id is null and v_code <> '' and (
           lower(btrim(coalesce(m.plan_code, ''))) = v_code
           or lower(btrim(coalesce(m.plan_type, ''))) = v_code
           or (v_code = 'estudio' and lower(btrim(coalesce(nullif(m.plan_code, ''), m.plan_type, ''))) in ('monthly', 'mensual', 'legacy_monthly', 'recurring'))
         ));

  if p_plan_id is not null then
    select count(*)::integer into v_checkout
    from public.app_checkout_attempts ca
    where ca.plan_id = p_plan_id or (ca.plan_id is null and v_code <> '' and lower(btrim(coalesce(ca.plan_code, ''))) = v_code);
  else
    select count(*)::integer into v_checkout
    from public.app_checkout_attempts ca
    where v_code <> '' and lower(btrim(coalesce(ca.plan_code, ''))) = v_code;
  end if;

  select count(*)::integer into v_manual
  from public.manual_subscription_payments mp
  where v_code <> '' and lower(btrim(coalesce(mp.plan_code, ''))) = v_code;

  select count(*)::integer into v_events
  from public.app_membership_events ev
  where v_code <> '' and lower(btrim(coalesce(ev.plan_code, ''))) = v_code;

  v_total := v_members + v_checkout + v_manual + v_events;

  return jsonb_build_object(
    'plan_id', p_plan_id,
    'plan_code', p_plan_code,
    'members', v_members,
    'active_members', v_active_members,
    'auto_renew', v_auto_renew,
    'checkout_attempts', v_checkout,
    'manual_payments', v_manual,
    'historical_events', v_events,
    'has_links', (v_total > 0),
    'total_links', v_total,
    'can_delete_physical', (v_total = 0)
  );
end;
$$;

revoke all on function public.plan_linked_summary(uuid, text) from public, anon, authenticated;
grant execute on function public.plan_linked_summary(uuid, text) to service_role;

create or replace function public.prevent_linked_app_plan_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_summary jsonb;
begin
  v_summary := public.plan_linked_summary(old.id, old.code);
  if coalesce((v_summary ->> 'has_links')::boolean, true) then
    raise exception 'plan_has_linked_records: No se puede eliminar fisicamente el plan "%". Tiene % membresias (% activas), % intentos de checkout, % pagos manuales y % eventos historicos vinculados. Usa Archivar (is_active = false).',
      old.code,
      (v_summary ->> 'members')::integer,
      (v_summary ->> 'active_members')::integer,
      (v_summary ->> 'checkout_attempts')::integer,
      (v_summary ->> 'manual_payments')::integer,
      (v_summary ->> 'historical_events')::integer
      using errcode = '23503';
  end if;
  return old;
end;
$$;

revoke all on function public.prevent_linked_app_plan_delete() from public, anon, authenticated;

drop trigger if exists trg_prevent_linked_app_plan_delete on public.app_plans;
create trigger trg_prevent_linked_app_plan_delete
before delete on public.app_plans
for each row execute function public.prevent_linked_app_plan_delete();

-- ============================================================================
-- 3) resolve_app_membership_plan endurecido:
--    plan_id (incluye archivados) -> code/type (incluye archivados) -> legacy monthly=estudio
--    -> fallback seguro para membresias existentes (estudio / online_booking activo), nunca baja a inicial
--    -> solo usuarios sin fila de membresia usan el primer plan activo.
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
  v_has_mem boolean := false;
  v_plan public.app_plans%rowtype;
  v_code text := '';
begin
  if p_user_id is not null then
    select * into v_mem from public.app_memberships m where m.user_id = p_user_id order by m.created_at desc nulls last limit 1;
    v_has_mem := found;
  end if;

  if v_has_mem then
    if v_mem.plan_id is not null then
      select * into v_plan from public.app_plans p where p.id = v_mem.plan_id limit 1;
      if found then
        return v_plan;
      end if;
    end if;

    v_code := lower(btrim(coalesce(nullif(v_mem.plan_code, ''), v_mem.plan_type, '')));
    if v_code <> '' then
      select * into v_plan from public.app_plans p where lower(btrim(p.code)) = v_code order by p.is_active desc nulls last limit 1;
      if found then
        return v_plan;
      end if;
    end if;

    if v_code in ('monthly', 'mensual', 'legacy_monthly', 'recurring', 'subscription') then
      select * into v_plan from public.app_plans p where lower(btrim(p.code)) = 'estudio' limit 1;
      if found then
        return v_plan;
      end if;
    end if;
  end if;

  if v_has_mem then
    select * into v_plan from public.app_plans p where lower(btrim(p.code)) = 'estudio' limit 1;
    if not found then
      select * into v_plan from public.app_plans p where p.is_active = true and coalesce(p.online_booking_enabled, false) = true order by coalesce(p.price, 0) asc, p.sort_order asc limit 1;
    end if;
    if not found then
      select * into v_plan from public.app_plans p where p.is_active = true order by p.sort_order asc, coalesce(p.price, 0) asc limit 1;
    end if;
    raise warning 'resolve_app_membership_plan: membresia de % con plan_code "%" no matcheo; fallback seguro a plan "%"', p_user_id, v_code, coalesce(v_plan.code, 'none');
    return v_plan;
  end if;

  select * into v_plan from public.app_plans p where p.is_active = true order by p.sort_order asc, coalesce(p.price, 0) asc limit 1;
  return v_plan;
end;
$$;

revoke all on function public.resolve_app_membership_plan(uuid) from public, anon, authenticated;
grant execute on function public.resolve_app_membership_plan(uuid) to service_role;

-- ============================================================================
-- 4) PIN del Dueno Zero-Trust (bcrypt via pgcrypto, nunca expone hash a clientes)
-- ============================================================================
create table if not exists public.owner_pins (
  owner uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.owner_pins enable row level security;
-- Sin policies para anon/authenticated: solo accesible via RPC SECURITY DEFINER o service_role.
revoke all on table public.owner_pins from public, anon, authenticated;
grant all on table public.owner_pins to service_role;

create or replace function public.set_owner_pin(p_current_pin text default null, p_new_pin text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_locked timestamptz;
  v_new text := coalesce(p_new_pin, '');
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'unauthorized', 'message', 'Sesion no valida.');
  end if;

  if v_new !~ '^[0-9]{4,6}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_pin_format', 'message', 'El PIN debe tener entre 4 y 6 digitos numericos.');
  end if;

  select op.pin_hash, op.locked_until into v_hash, v_locked
  from public.owner_pins op
  where op.owner = v_uid
  for update;

  if v_hash is not null then
    if v_locked is not null and v_locked > now() then
      return jsonb_build_object('ok', false, 'error', 'pin_locked', 'message', 'Demasiados intentos fallidos. Espera 30 segundos y volve a intentar.', 'locked_until', v_locked);
    end if;
    if coalesce(p_current_pin, '') = '' or extensions.crypt(p_current_pin, v_hash) <> v_hash then
      update public.owner_pins op
      set failed_attempts = op.failed_attempts + 1,
          locked_until = case when op.failed_attempts + 1 >= 5 then now() + interval '30 seconds' else null end,
          updated_at = now()
      where op.owner = v_uid;
      return jsonb_build_object('ok', false, 'error', 'wrong_current_pin', 'message', 'El PIN actual ingresado no es correcto.');
    end if;
  end if;

  insert into public.owner_pins (owner, pin_hash, failed_attempts, locked_until, updated_at)
  values (v_uid, extensions.crypt(v_new, extensions.gen_salt('bf', 10)), 0, null, now())
  on conflict (owner) do update
    set pin_hash = excluded.pin_hash,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now();

  return jsonb_build_object('ok', true, 'owner_pin_set', true);
end;
$$;

create or replace function public.verify_owner_pin(p_pin text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_fails integer := 0;
  v_locked timestamptz;
begin
  if v_uid is null then
    return false;
  end if;

  select op.pin_hash, op.failed_attempts, op.locked_until
    into v_hash, v_fails, v_locked
  from public.owner_pins op
  where op.owner = v_uid
  for update;

  if not found or v_hash is null then
    return false;
  end if;

  if v_locked is not null and v_locked > now() then
    return false;
  end if;

  if coalesce(p_pin, '') ~ '^[0-9]{4,6}$' and extensions.crypt(p_pin, v_hash) = v_hash then
    update public.owner_pins op
    set failed_attempts = 0, locked_until = null, updated_at = now()
    where op.owner = v_uid;
    return true;
  end if;

  update public.owner_pins op
  set failed_attempts = v_fails + 1,
      locked_until = case when v_fails + 1 >= 5 then now() + interval '30 seconds' else null end,
      updated_at = now()
  where op.owner = v_uid;

  return false;
end;
$$;

revoke all on function public.set_owner_pin(text, text) from public, anon;
grant execute on function public.set_owner_pin(text, text) to authenticated, service_role;

revoke all on function public.verify_owner_pin(text) from public, anon;
grant execute on function public.verify_owner_pin(text) to authenticated, service_role;

-- ============================================================================
-- 5) Entitlements del usuario autenticado (incluye plan archivado vinculado)
-- ============================================================================
create or replace function public.get_my_plan_entitlements()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_plan public.app_plans%rowtype;
  v_pin_set boolean := false;
  v_mem jsonb := '{}'::jsonb;
  v_base jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  v_plan := public.resolve_app_membership_plan(v_uid);

  select exists (select 1 from public.owner_pins op where op.owner = v_uid) into v_pin_set;

  select coalesce(row_to_json(sub)::jsonb, '{}'::jsonb) into v_mem
  from (
    select m.status, m.plan_id, m.plan_code, m.plan_type, m.expires_at, m.auto_renews
    from public.app_memberships m
    where m.user_id = v_uid
    order by m.created_at desc nulls last
    limit 1
  ) sub;

  if v_plan.id is not null then
    v_base := to_jsonb(v_plan);
  else
    v_base := jsonb_build_object(
      'id', null, 'code', 'base', 'name', 'Base', 'is_active', true,
      'max_staff', 1, 'max_branches', 1, 'max_services', 0, 'max_monthly_jobs', 0,
      'online_booking_enabled', false, 'advanced_reports', false, 'ad_free', false,
      'staff_roles_enabled', false, 'technical_sheets_enabled', true,
      'digital_consents_enabled', false, 'gift_cards_enabled', false,
      'session_packages_enabled', false, 'stock_alerts_enabled', false,
      'ai_assistant_enabled', false, 'referrals_enabled', true
    );
  end if;

  return v_base || jsonb_build_object(
    'owner_pin_set', v_pin_set,
    'staff_roles_available', (coalesce(v_plan.staff_roles_enabled, false) or coalesce(v_plan.max_staff, 1) > 1),
    'membership', v_mem
  );
end;
$$;

revoke all on function public.get_my_plan_entitlements() from public, anon;
grant execute on function public.get_my_plan_entitlements() to authenticated, service_role;

-- ============================================================================
-- 6) check_app_plan_limit: soporta switches de modulos ademas de limites numericos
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

  if v_resource in ('advanced_reports', 'online_booking', 'staff_roles', 'technical_sheets', 'digital_consents', 'gift_cards', 'session_packages', 'stock_alerts', 'ai_assistant', 'referrals') then
    v_allowed := case v_resource
      when 'advanced_reports' then coalesce(v_plan.advanced_reports, false)
      when 'online_booking' then coalesce(v_plan.online_booking_enabled, false)
      when 'staff_roles' then (coalesce(v_plan.staff_roles_enabled, false) or coalesce(v_plan.max_staff, 1) > 1)
      when 'technical_sheets' then coalesce(v_plan.technical_sheets_enabled, true)
      when 'digital_consents' then coalesce(v_plan.digital_consents_enabled, false)
      when 'gift_cards' then coalesce(v_plan.gift_cards_enabled, false)
      when 'session_packages' then coalesce(v_plan.session_packages_enabled, false)
      when 'stock_alerts' then coalesce(v_plan.stock_alerts_enabled, false)
      when 'ai_assistant' then coalesce(v_plan.ai_assistant_enabled, false)
      when 'referrals' then coalesce(v_plan.referrals_enabled, true)
      else false
    end;
    v_limit := case when v_allowed then 1 else 0 end;
    v_reason := case when v_allowed then 'ok' else 'plan_upgrade_required' end;
  else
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

commit;
