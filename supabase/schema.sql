-- =====================================================================
-- Estudio de Uñas - esquema de la nube (Supabase / PostgreSQL)
-- Pegar completo en: Supabase > SQL Editor > New query > Run
-- Los datos sensibles (finanzas, stock, clientas) NO se suben: quedan en el celular.
-- En la nube solo hay: cuentas, turnos publicados, catálogo público y solicitudes.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Perfiles (1 por administradora) ----------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  business_name text not null check (char_length(business_name) between 2 and 80),
  phone         text check (phone is null or phone ~ '^549[0-9]{10}$'),
  province      text check (province is null or province in (
    'Buenos Aires','Ciudad Autónoma de Buenos Aires','Catamarca','Chaco','Chubut','Córdoba','Corrientes',
    'Entre Ríos','Formosa','Jujuy','La Pampa','La Rioja','Mendoza','Misiones','Neuquén','Río Negro','Salta',
    'San Juan','San Luis','Santa Cruz','Santa Fe','Santiago del Estero','Tierra del Fuego','Tucumán')),
  city          text check (city is null or char_length(city) <= 80),
  slug          text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  created_at    timestamptz not null default now()
);

-- Crea el perfil automáticamente al registrarse (valida y descarta datos inválidos)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  nm text := left(coalesce(nullif(trim(m->>'business_name'), ''), nullif(trim(m->>'full_name'), ''), split_part(coalesce(new.email, 'Estudio'), '@', 1)), 80);
  ph text := m->>'phone';
  pv text := m->>'province';
begin
  if char_length(nm) < 2 then nm := 'Mi estudio'; end if;
  if ph is null or ph !~ '^549[0-9]{10}$' then ph := null; end if;
  insert into public.profiles(id, business_name, phone, province, city)
  values (new.id, nm, ph,
    case when pv in ('Buenos Aires','Ciudad Autónoma de Buenos Aires','Catamarca','Chaco','Chubut','Córdoba','Corrientes','Entre Ríos','Formosa','Jujuy','La Pampa','La Rioja','Mendoza','Misiones','Neuquén','Río Negro','Salta','San Juan','San Luis','Santa Cruz','Santa Fe','Santiago del Estero','Tierra del Fuego','Tucumán') then pv else null end,
    left(nullif(trim(m->>'city'), ''), 80));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Turnos publicados ----------
create table if not exists public.slots (
  id        uuid primary key default gen_random_uuid(),
  owner     uuid not null references public.profiles(id) on delete cascade,
  starts_at timestamptz not null,
  status    text not null default 'open' check (status in ('open','requested','taken','closed')),
  unique (owner, starts_at)
);

-- ---------- Servicios y precios publicados ----------
create table if not exists public.public_services (
  id       uuid primary key default gen_random_uuid(),
  owner    uuid not null references public.profiles(id) on delete cascade,
  local_id integer not null,
  name     text not null check (char_length(name) between 2 and 80),
  price    numeric(12,2) not null check (price >= 0),
  unique (owner, local_id)
);

-- ---------- Catálogo (fotos/videos que la administradora elige mostrar) ----------
create table if not exists public.catalog_items (
  id           uuid primary key default gen_random_uuid(),
  owner        uuid not null references public.profiles(id) on delete cascade,
  service_name text not null check (char_length(service_name) between 2 and 80),
  title        text not null check (char_length(title) between 1 and 80),
  price        numeric(12,2) check (price is null or price >= 0),
  media_path   text not null check (char_length(media_path) <= 200 and media_path like owner::text || '/%'),
  media_type   text not null check (media_type in ('image','video')),
  published    boolean not null default true,
  created_at   timestamptz not null default now()
);

-- ---------- Solicitudes de turno (datos personales de clientas: solo las ve su dueña) ----------
create table if not exists public.appointment_requests (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null references public.profiles(id) on delete cascade,
  slot_id         uuid references public.slots(id) on delete set null,
  slot_starts_at  timestamptz not null,
  client_name     text not null check (char_length(client_name) between 2 and 60),
  contact_type    text not null check (contact_type in ('whatsapp','email')),
  contact_value   text not null check (char_length(contact_value) <= 120),
  services        text[] not null default '{}',
  catalog_title   text check (catalog_title is null or char_length(catalog_title) <= 80),
  notes           text check (notes is null or char_length(notes) <= 300),
  status          text not null default 'pending' check (status in ('pending','accepted','rejected')),
  created_at      timestamptz not null default now()
);
create index if not exists idx_req_owner_status on public.appointment_requests(owner, status);
create index if not exists idx_slots_owner_start on public.slots(owner, starts_at);
create index if not exists idx_catalog_owner on public.catalog_items(owner);

-- Al aceptar/rechazar, el turno queda tomado o vuelve a estar disponible
create or replace function public.sync_slot_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'accepted' then
    update public.slots set status = 'taken' where id = new.slot_id and owner = new.owner;
  elsif new.status = 'rejected' then
    update public.slots set status = 'open' where id = new.slot_id and owner = new.owner and starts_at > now();
  end if;
  return new;
end $$;
drop trigger if exists trg_sync_slot on public.appointment_requests;
create trigger trg_sync_slot after update of status on public.appointment_requests
  for each row when (old.status is distinct from new.status) execute function public.sync_slot_status();

-- Tope de filas por administradora (evita abusos y protege el plan gratuito)
create or replace function public.enforce_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  execute format('select count(*) from %I.%I where owner = $1', tg_table_schema, tg_table_name) into n using new.owner;
  if n >= tg_argv[0]::integer then raise exception 'Límite alcanzado para %', tg_table_name; end if;
  return new;
end $$;
drop trigger if exists lim_slots on public.slots;
create trigger lim_slots before insert on public.slots for each row execute function public.enforce_limit('1500');
drop trigger if exists lim_catalog on public.catalog_items;
create trigger lim_catalog before insert on public.catalog_items for each row execute function public.enforce_limit('300');
drop trigger if exists lim_services on public.public_services;
create trigger lim_services before insert on public.public_services for each row execute function public.enforce_limit('100');

-- Link nuevo (invalida el anterior)
create or replace function public.rotate_slug() returns text
language plpgsql security definer set search_path = public as $$
declare s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
begin
  update public.profiles set slug = s where id = auth.uid();
  return s;
end $$;
revoke all on function public.rotate_slug() from public, anon;
grant execute on function public.rotate_slug() to authenticated;

-- ---------- Límite de intentos (anti-abuso de la página pública) ----------
create table if not exists public.rate_limits (
  key text not null, window_start timestamptz not null, hits integer not null default 0,
  primary key (key, window_start)
);
create or replace function public.rl_hit(p_key text, p_limit integer, p_window_secs integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_secs) * p_window_secs); h integer;
begin
  insert into public.rate_limits(key, window_start, hits) values (p_key, w, 1)
  on conflict (key, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into h;
  if random() < 0.02 then delete from public.rate_limits where window_start < now() - interval '1 day'; end if;
  return h <= p_limit;
end $$;
revoke all on function public.rl_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rl_hit(text, integer, integer) to service_role;

-- ---------- RLS: cada administradora solo ve y toca lo suyo ----------
alter table public.profiles enable row level security;
alter table public.slots enable row level security;
alter table public.public_services enable row level security;
alter table public.catalog_items enable row level security;
alter table public.appointment_requests enable row level security;
alter table public.rate_limits enable row level security;   -- sin políticas: nadie accede salvo service_role

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists slots_all on public.slots;
create policy slots_all on public.slots for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists services_all on public.public_services;
create policy services_all on public.public_services for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists catalog_all on public.catalog_items;
create policy catalog_all on public.catalog_items for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists req_select on public.appointment_requests;
create policy req_select on public.appointment_requests for select to authenticated using (owner = auth.uid());
drop policy if exists req_update on public.appointment_requests;
create policy req_update on public.appointment_requests for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists req_delete on public.appointment_requests;
create policy req_delete on public.appointment_requests for delete to authenticated using (owner = auth.uid());
-- (no hay política de INSERT: las solicitudes solo las crea la función del servidor, tras validar)

-- Permisos mínimos: el público (anon) no toca ninguna tabla; los campos sensibles no son editables
revoke all on public.profiles, public.slots, public.public_services, public.catalog_items, public.appointment_requests, public.rate_limits from anon;
revoke insert, delete on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant update (business_name, phone, province, city) on public.profiles to authenticated;
revoke insert, delete on public.appointment_requests from authenticated;
grant delete on public.appointment_requests to authenticated;
revoke update on public.appointment_requests from authenticated;
grant update (status) on public.appointment_requests to authenticated;

-- ---------- Almacenamiento de fotos/videos del catálogo ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalog', 'catalog', true, 26214400, array['image/jpeg','image/png','image/webp','video/mp4'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists catalog_insert_own on storage.objects;
create policy catalog_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'catalog' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists catalog_update_own on storage.objects;
create policy catalog_update_own on storage.objects for update to authenticated
  using (bucket_id = 'catalog' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists catalog_delete_own on storage.objects;
create policy catalog_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'catalog' and (storage.foldername(name))[1] = auth.uid()::text);
