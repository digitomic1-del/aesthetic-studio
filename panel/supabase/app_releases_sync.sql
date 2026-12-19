create extension if not exists pgcrypto;

alter table public.app_releases add column if not exists environment text;
alter table public.app_releases add column if not exists runtime_fingerprint text;
alter table public.app_releases add column if not exists ota_update_id text;
alter table public.app_releases add column if not exists release_type text;
alter table public.app_releases add column if not exists changelog text;
alter table public.app_releases add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='app_releases' and column_name='app_id' and is_nullable='NO'
  ) then
    alter table public.app_releases alter column app_id drop not null;
  end if;
end $$;

update public.app_releases
set environment = case
  when environment in ('developer','end_user') then environment
  when coalesce(is_active, false) = false then 'developer'
  else 'end_user'
end
where environment is null or environment not in ('developer','end_user');

update public.app_releases
set release_type = case
  when lower(coalesce(release_type, '')) in ('apk','ota') then lower(release_type)
  when coalesce(apk_url, '') <> '' then 'apk'
  else 'ota'
end
where release_type is null or lower(release_type) not in ('apk','ota');

update public.app_releases
set changelog = coalesce(nullif(changelog, ''), release_notes, '')
where changelog is null;

alter table public.app_releases alter column environment set default 'end_user';
alter table public.app_releases alter column release_type set default 'apk';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'app_releases_environment_check'
  ) then
    alter table public.app_releases add constraint app_releases_environment_check check (environment in ('developer','end_user'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'app_releases_release_type_check'
  ) then
    alter table public.app_releases add constraint app_releases_release_type_check check (release_type in ('apk','ota'));
  end if;
end $$;

create unique index if not exists app_releases_environment_uidx on public.app_releases(environment);
create index if not exists app_releases_updated_at_idx on public.app_releases(updated_at desc);

alter table public.app_releases enable row level security;

drop policy if exists app_releases_read_auth on public.app_releases;
create policy app_releases_read_auth on public.app_releases for select to authenticated
  using (true);

drop policy if exists app_releases_insert_dev on public.app_releases;
create policy app_releases_insert_dev on public.app_releases for insert to authenticated
  with check (exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role = 'developer'));

drop policy if exists app_releases_update_dev on public.app_releases;
create policy app_releases_update_dev on public.app_releases for update to authenticated
  using (exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role = 'developer'))
  with check (exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role = 'developer'));

create table if not exists public.release_sync_events (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  environment text not null check (environment in ('developer','end_user')),
  version text not null,
  release_type text not null check (release_type in ('apk','ota')),
  ota_update_id text,
  runtime_fingerprint text,
  apk_url text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.release_sync_events enable row level security;

drop policy if exists release_sync_events_read_dev on public.release_sync_events;
create policy release_sync_events_read_dev on public.release_sync_events for select to authenticated
  using (exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role = 'developer'));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname='public' and tablename='app_releases'
  ) then
    alter publication supabase_realtime add table public.app_releases;
  end if;
exception when undefined_object then
  null;
end $$;
