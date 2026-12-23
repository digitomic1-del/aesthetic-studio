-- v1.6 Pack 3 (idempotente) - Equipo/comisiones + paquetes prepago
create extension if not exists pgcrypto;

-- Equipo / profesionales
create table if not exists public.studio_staff (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null,
  role_label text,
  commission_percent numeric(5,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists studio_staff_owner_active_idx on public.studio_staff(owner, is_active, name);

alter table public.studio_staff enable row level security;
drop policy if exists studio_staff_select_own on public.studio_staff;
create policy studio_staff_select_own on public.studio_staff for select to authenticated using (owner = auth.uid());
drop policy if exists studio_staff_insert_own on public.studio_staff;
create policy studio_staff_insert_own on public.studio_staff for insert to authenticated with check (owner = auth.uid());
drop policy if exists studio_staff_update_own on public.studio_staff;
create policy studio_staff_update_own on public.studio_staff for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists studio_staff_delete_own on public.studio_staff;
create policy studio_staff_delete_own on public.studio_staff for delete to authenticated using (owner = auth.uid());

-- Campos de staff/comisión en turnos
alter table public.appointment_requests add column if not exists staff_id uuid references public.studio_staff(id) on delete set null;
alter table public.appointment_requests add column if not exists staff_name text;
alter table public.appointment_requests add column if not exists commission_amount numeric(12,2) default 0;

-- Paquetes / cuponeras prepago
create table if not exists public.client_packages (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  client_name text,
  package_name text not null,
  service_name text,
  total_sessions integer not null check (total_sessions > 0),
  used_sessions integer not null default 0,
  price_paid numeric(12,2) default 0,
  status text not null default 'active' check (status in ('active','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists client_packages_owner_client_idx on public.client_packages(owner, client_id, created_at desc);

alter table public.client_packages enable row level security;
drop policy if exists client_packages_select_own on public.client_packages;
create policy client_packages_select_own on public.client_packages for select to authenticated using (owner = auth.uid());
drop policy if exists client_packages_insert_own on public.client_packages;
create policy client_packages_insert_own on public.client_packages for insert to authenticated with check (owner = auth.uid());
drop policy if exists client_packages_update_own on public.client_packages;
create policy client_packages_update_own on public.client_packages for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists client_packages_delete_own on public.client_packages;
create policy client_packages_delete_own on public.client_packages for delete to authenticated using (owner = auth.uid());

-- Realtime
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='studio_staff') then
      alter publication supabase_realtime add table public.studio_staff;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='client_packages') then
      alter publication supabase_realtime add table public.client_packages;
    end if;
  end if;
exception when others then null;
end $$;

-- Perfil público: incluir profesionales activos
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
  booking_fee_enabled boolean,
  address_text text,
  google_maps_url text,
  instagram_url text,
  whatsapp_contact text,
  schedule_summary text,
  bio_description text
)
language sql
security definer
set search_path = public
as $fn$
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
    coalesce(bs.booking_enabled, true) as booking_enabled,
    coalesce((select a.booking_fee_enabled from public.apps a order by a.created_at asc limit 1), false) as booking_fee_enabled,
    bs.address_text,
    bs.google_maps_url,
    bs.instagram_url,
    bs.whatsapp_contact,
    bs.schedule_summary,
    bs.bio_description
  from public.booking_settings bs
  join public.profiles p on p.id = bs.owner
  where (bs.public_slug = p_slug or p.slug = p_slug)
  limit 1;
$fn$;
revoke all on function public.get_public_booking_profile(text) from public;
grant execute on function public.get_public_booking_profile(text) to anon, authenticated;

-- Lista pública de profesionales activos (solo id/nombre/rol)
drop function if exists public.get_public_booking_staff(text);
create or replace function public.get_public_booking_staff(p_slug text)
returns table(id uuid, name text, role_label text)
language sql
security definer
set search_path = public
as $fn$
  select s.id, s.name, s.role_label
  from public.studio_staff s
  join public.booking_settings bs on bs.owner = s.owner
  join public.profiles p on p.id = bs.owner
  where (bs.public_slug = p_slug or p.slug = p_slug)
    and s.is_active = true
  order by s.name asc;
$fn$;
revoke all on function public.get_public_booking_staff(text) from public;
grant execute on function public.get_public_booking_staff(text) to anon, authenticated;
