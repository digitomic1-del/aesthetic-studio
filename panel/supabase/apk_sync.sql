create extension if not exists pgcrypto;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('apk-releases', 'apk-releases', true, 209715200, array['application/vnd.android.package-archive','application/zip','application/octet-stream'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.app_releases add column if not exists storage_path text not null default '';
alter table public.app_releases add column if not exists file_size bigint;
alter table public.app_releases add column if not exists checksum text not null default '';
alter table public.app_releases add column if not exists uploaded_by uuid references auth.users(id);
alter table public.app_releases add column if not exists platform text not null default 'android';

create table if not exists public.integration_sync_runs (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid references auth.users(id),
  reason text not null default '',
  platforms text[] not null default '{}',
  status text not null default 'dispatched' check (status in ('dispatched','queued','in_progress','success','failed','cancelled')),
  workflow_url text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists integration_sync_runs_created_idx on public.integration_sync_runs(created_at desc);

drop trigger if exists integration_sync_runs_updated_at on public.integration_sync_runs;
create trigger integration_sync_runs_updated_at before update on public.integration_sync_runs
for each row execute function public.set_updated_at();

alter table public.integration_sync_runs enable row level security;

drop policy if exists integration_sync_runs_select_dev on public.integration_sync_runs;
create policy integration_sync_runs_select_dev on public.integration_sync_runs for select to authenticated
  using (public.is_panel_developer());

drop policy if exists integration_sync_runs_insert_dev on public.integration_sync_runs;
create policy integration_sync_runs_insert_dev on public.integration_sync_runs for insert to authenticated
  with check (public.is_panel_developer());

drop policy if exists integration_sync_runs_update_dev on public.integration_sync_runs;
create policy integration_sync_runs_update_dev on public.integration_sync_runs for update to authenticated
  using (public.is_panel_developer()) with check (public.is_panel_developer());

grant select, insert, update on public.integration_sync_runs to authenticated;
grant usage on schema public to authenticated;
