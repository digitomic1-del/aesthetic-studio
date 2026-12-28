-- v2_3_fase3_operacion_estudio.sql
-- FASE 3: Operación Avanzada del Estudio, Portal de Reservas y Optimización de Infraestructura.
-- Idempotente. Estrictamente ordenado: tablas -> alter tables -> restricciones -> funciones/triggers -> índices/RLS -> RPCs.
-- Respeta FASE 1 y FASE 2.

begin;

-- ============================================================================
-- 0) CREACIÓN DE TABLAS (DDL BASE)
-- ============================================================================
create table if not exists public.supplies (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null,
  cost numeric(12,2) not null default 0,
  uses_total numeric(12,2) not null default 1,
  stock numeric(12,2) not null default 0,
  min_stock numeric(12,2) not null default 2,
  expires_at date
);

create table if not exists public.studio_waitlist (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner uuid not null references auth.users(id) on delete cascade,
  client_name text not null,
  client_phone text not null,
  target_date date not null,
  service_name text not null default '',
  status text not null default 'pending' check (status in ('pending', 'notified', 'booked', 'cancelled')),
  notes text not null default ''
);

create table if not exists public.client_tech_profiles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  owner uuid not null references auth.users(id) on delete cascade,
  client_id bigint not null,
  before_photo_uri text,
  after_photo_uri text,
  polish_brand text not null default '',
  polish_shade text not null default '',
  structure_length text not null default '',
  allergies text not null default '',
  notes text not null default '',
  unique(owner, client_id)
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner uuid not null references auth.users(id) on delete cascade,
  actor_email text,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb
);

create table if not exists public.gift_cards (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner uuid not null references auth.users(id) on delete cascade,
  code text not null unique,
  amount numeric(12,2) not null default 0,
  currency text not null default 'ARS',
  sender_name text not null default '',
  recipient_name text not null default '',
  is_redeemed boolean not null default false,
  redeemed_at timestamptz,
  expires_at timestamptz
);

create table if not exists public.client_surveys (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner uuid not null references auth.users(id) on delete cascade,
  client_name text not null default '',
  client_phone text not null default '',
  rating integer not null check (rating >= 1 and rating <= 5),
  comment text not null default '',
  service_name text not null default ''
);

-- ============================================================================
-- 1) ALTER TABLES & COLUMNAS (IF NOT EXISTS)
-- ============================================================================
alter table public.apps add column if not exists deposit_enabled boolean default false;
alter table public.apps add column if not exists deposit_percent numeric(5,2) default 50.00;
alter table public.apps add column if not exists deposit_fixed_amount numeric(12,2) default 0;
alter table public.apps add column if not exists brand_primary_color text default '#ec4899';
alter table public.apps add column if not exists brand_secondary_color text default '#fbcfe8';

alter table public.appointment_requests add column if not exists deposit_paid boolean not null default false;
alter table public.appointment_requests add column if not exists deposit_amount numeric(12,2) default 0;
alter table public.appointment_requests add column if not exists mp_preference_id text;
alter table public.appointment_requests add column if not exists reference_photo_url text;
alter table public.appointment_requests add column if not exists deleted_at timestamptz;

alter table public.studio_staff add column if not exists role text not null default 'manicurist' check (role in ('owner', 'manager', 'manicurist'));
alter table public.studio_staff add column if not exists pin_code text;
alter table public.studio_staff add column if not exists email text;

alter table public.supplies add column if not exists expires_at date;
alter table public.supplies add column if not exists min_stock numeric(12,2) not null default 2;

alter table public.client_packages add column if not exists total_sessions integer not null default 1;
alter table public.client_packages add column if not exists used_sessions integer not null default 0;

alter table public.public_services add column if not exists cost numeric(12,2) not null default 0;
alter table public.public_services add column if not exists estimated_minutes integer not null default 60;

-- ============================================================================
-- 2) FUNCIONES AUXILIARES, TRIGGERS Y RESTRICCIONES TRANSACCIONALES
-- ============================================================================
create or replace function public.check_appointment_overlap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conflict integer;
  v_duration integer;
begin
  if new.status in ('cancelled', 'rejected') then
    return new;
  end if;

  select coalesce(estimated_minutes, 60) into v_duration
  from public.public_services
  where owner = new.owner and lower(name) = lower(new.service_name)
  limit 1;
  if not found then v_duration := 60; end if;

  select count(*) into v_conflict
  from public.appointment_requests
  where owner = new.owner
    and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
    and status not in ('cancelled', 'rejected')
    and deleted_at is null
    and (staff_id is null or new.staff_id is null or staff_id = new.staff_id)
    and starts_at < (new.starts_at + make_interval(mins => v_duration))
    and (starts_at + make_interval(mins => v_duration)) > new.starts_at;

  if v_conflict > 0 then
    raise exception 'overlap_appointment_conflict';
  end if;
  return new;
end $$;

drop trigger if exists trg_prevent_appointment_overlap on public.appointment_requests;
create trigger trg_prevent_appointment_overlap
before insert or update on public.appointment_requests
for each row execute function public.check_appointment_overlap();

-- ============================================================================
-- 3) ÍNDICES Y POLÍTICAS RLS
-- ============================================================================
create index if not exists supplies_owner_idx on public.supplies (owner, name);
create index if not exists studio_waitlist_owner_date_idx on public.studio_waitlist (owner, target_date, status);
create index if not exists client_tech_profiles_owner_client_idx on public.client_tech_profiles (owner, client_id);
create index if not exists audit_logs_owner_created_idx on public.audit_logs (owner, created_at desc);
create index if not exists gift_cards_code_idx on public.gift_cards (code);
create index if not exists client_surveys_owner_idx on public.client_surveys (owner, created_at desc);

alter table public.supplies enable row level security;
alter table public.studio_waitlist enable row level security;
alter table public.client_tech_profiles enable row level security;
alter table public.audit_logs enable row level security;
alter table public.gift_cards enable row level security;
alter table public.client_surveys enable row level security;

drop policy if exists supplies_all on public.supplies;
create policy supplies_all on public.supplies for all to authenticated
using (owner = auth.uid() or exists (select 1 from public.studio_staff s where s.owner = owner and s.email = auth.email()));

drop policy if exists studio_waitlist_all on public.studio_waitlist;
create policy studio_waitlist_all on public.studio_waitlist for all to authenticated
using (owner = auth.uid() or exists (select 1 from public.studio_staff s where s.owner = owner and s.email = auth.email()));

drop policy if exists client_tech_profiles_all on public.client_tech_profiles;
create policy client_tech_profiles_all on public.client_tech_profiles for all to authenticated
using (owner = auth.uid() or exists (select 1 from public.studio_staff s where s.owner = owner and s.email = auth.email()));

drop policy if exists audit_logs_owner_all on public.audit_logs;
create policy audit_logs_owner_all on public.audit_logs for all to authenticated
using (owner = auth.uid());

drop policy if exists gift_cards_all on public.gift_cards;
create policy gift_cards_all on public.gift_cards for all to authenticated
using (owner = auth.uid());

drop policy if exists client_surveys_all on public.client_surveys;
create policy client_surveys_all on public.client_surveys for all to authenticated
using (owner = auth.uid());

-- ============================================================================
-- 4) RPCs DE NEGOCIO FASE 3
-- ============================================================================
create or replace function public.log_audit_action(
  p_owner uuid,
  p_action text,
  p_target_type text,
  p_target_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (owner, actor_email, action, target_type, target_id, details)
  values (p_owner, auth.email(), p_action, p_target_type, p_target_id, p_details);
end $$;

create or replace function public.redeem_gift_card(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_gc public.gift_cards%rowtype;
begin
  select * into v_gc from public.gift_cards where upper(code) = upper(btrim(p_code)) for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_gc.is_redeemed then
    return jsonb_build_object('ok', false, 'reason', 'already_redeemed');
  end if;
  if v_gc.expires_at is not null and v_gc.expires_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  update public.gift_cards set is_redeemed = true, redeemed_at = now() where id = v_gc.id;
  return jsonb_build_object('ok', true, 'amount', v_gc.amount, 'currency', v_gc.currency, 'recipient_name', v_gc.recipient_name);
end $$;

-- ============================================================================
-- 5) GRANTS Y REALTIME
-- ============================================================================
revoke all on public.supplies, public.studio_waitlist, public.client_tech_profiles, public.audit_logs, public.gift_cards, public.client_surveys from public;
grant all on public.supplies, public.studio_waitlist, public.client_tech_profiles, public.audit_logs, public.gift_cards, public.client_surveys to authenticated, service_role;
grant select on public.gift_cards to anon;

revoke all on function public.log_audit_action(uuid, text, text, text, jsonb) from public;
grant execute on function public.log_audit_action(uuid, text, text, text, jsonb) to authenticated, service_role;

revoke all on function public.redeem_gift_card(text) from public;
grant execute on function public.redeem_gift_card(text) to anon, authenticated, service_role;

do $$
begin
  alter publication supabase_realtime add table public.supplies;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.studio_waitlist;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.client_tech_profiles;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.gift_cards;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

commit;
notify pgrst, 'reload schema';
