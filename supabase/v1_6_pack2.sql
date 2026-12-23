-- v1.6 Pack 2 (idempotente) - Ficha técnica + perfil web público
create extension if not exists pgcrypto;

-- Perfil web del estudio (booking_settings)
alter table public.booking_settings add column if not exists address_text text;
alter table public.booking_settings add column if not exists google_maps_url text;
alter table public.booking_settings add column if not exists instagram_url text;
alter table public.booking_settings add column if not exists whatsapp_contact text;
alter table public.booking_settings add column if not exists schedule_summary text;
alter table public.booking_settings add column if not exists bio_description text;

-- RPC pública de perfil booking (agrega campos web)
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
    coalesce(bs.business_name, p.business_name, 'Estudio') as business_name,
    coalesce(bs.logo_url, p.logo_url) as logo_url,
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

-- Ficha técnica / historial de sesiones por clienta
create table if not exists public.client_technical_records (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  client_name text,
  service_name text,
  session_date timestamptz not null default now(),
  technical_notes text,
  allergies_warnings text,
  before_photo_url text,
  after_photo_url text,
  created_at timestamptz not null default now()
);

create index if not exists client_technical_records_owner_client_idx
  on public.client_technical_records(owner, client_id, session_date desc);

alter table public.client_technical_records enable row level security;

drop policy if exists client_technical_records_select_own on public.client_technical_records;
create policy client_technical_records_select_own
  on public.client_technical_records for select to authenticated
  using (owner = auth.uid());

drop policy if exists client_technical_records_insert_own on public.client_technical_records;
create policy client_technical_records_insert_own
  on public.client_technical_records for insert to authenticated
  with check (owner = auth.uid());

drop policy if exists client_technical_records_update_own on public.client_technical_records;
create policy client_technical_records_update_own
  on public.client_technical_records for update to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());

drop policy if exists client_technical_records_delete_own on public.client_technical_records;
create policy client_technical_records_delete_own
  on public.client_technical_records for delete to authenticated
  using (owner = auth.uid());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'client_technical_records'
    ) then
      alter publication supabase_realtime add table public.client_technical_records;
    end if;
  end if;
exception when others then
  null;
end $$;

-- Bucket privado para fotos antes/después (ruta {owner}/*)
insert into storage.buckets (id, name, public)
values ('client-session-photos', 'client-session-photos', false)
on conflict (id) do update set public = excluded.public;

drop policy if exists client_session_photos_select_own on storage.objects;
create policy client_session_photos_select_own
  on storage.objects for select to authenticated
  using (bucket_id = 'client-session-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists client_session_photos_insert_own on storage.objects;
create policy client_session_photos_insert_own
  on storage.objects for insert to authenticated
  with check (bucket_id = 'client-session-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists client_session_photos_update_own on storage.objects;
create policy client_session_photos_update_own
  on storage.objects for update to authenticated
  using (bucket_id = 'client-session-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'client-session-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists client_session_photos_delete_own on storage.objects;
create policy client_session_photos_delete_own
  on storage.objects for delete to authenticated
  using (bucket_id = 'client-session-photos' and (storage.foldername(name))[1] = auth.uid()::text);
