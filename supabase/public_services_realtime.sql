-- Aesthetic Studio: consolidated production SQL (idempotent)
-- Order: apps RLS fix -> memberships -> services admin -> services realtime

begin;

alter table public.apps enable row level security;
alter table public.app_members enable row level security;

create or replace function public.is_app_owner(p_app_id uuid)
returns boolean
language sql stable security definer set search_path = public as $body$
  select exists (select 1 from public.apps a where a.id = p_app_id and a.owner_id = auth.uid());
$body$;

create or replace function public.is_app_member(p_app_id uuid)
returns boolean
language sql stable security definer set search_path = public as $body$
  select public.is_app_owner(p_app_id) or exists (
    select 1 from public.app_members m where m.app_id = p_app_id and m.user_id = auth.uid()
  );
$body$;

grant execute on function public.is_app_owner(uuid) to authenticated, service_role;
grant execute on function public.is_app_member(uuid) to authenticated, service_role;

drop policy if exists apps_select on public.apps;
drop policy if exists "Users can view their own apps" on public.apps;
create policy apps_select on public.apps for select to authenticated using (owner_id = auth.uid());

drop policy if exists apps_insert on public.apps;
drop policy if exists "Users can insert their own apps" on public.apps;
create policy apps_insert on public.apps for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists apps_update on public.apps;
drop policy if exists "Users can update their own apps" on public.apps;
create policy apps_update on public.apps for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists apps_delete on public.apps;
drop policy if exists "Users can delete their own apps" on public.apps;
create policy apps_delete on public.apps for delete to authenticated using (owner_id = auth.uid());

drop policy if exists app_members_select on public.app_members;
create policy app_members_select on public.app_members for select to authenticated
  using (user_id = auth.uid() or public.is_app_owner(app_id));

drop policy if exists app_members_write on public.app_members;
create policy app_members_write on public.app_members for all to authenticated
  using (public.is_app_owner(app_id)) with check (public.is_app_owner(app_id));

drop policy if exists remote_configs_select on public.remote_configs;
create policy remote_configs_select on public.remote_configs for select to authenticated using (public.is_app_member(app_id));
drop policy if exists remote_configs_write on public.remote_configs;
create policy remote_configs_write on public.remote_configs for all to authenticated
  using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));

drop policy if exists app_releases_select on public.app_releases;
create policy app_releases_select on public.app_releases for select to authenticated using (public.is_app_member(app_id));
drop policy if exists app_releases_write on public.app_releases;
create policy app_releases_write on public.app_releases for all to authenticated
  using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));

drop policy if exists device_commands_select on public.device_commands;
create policy device_commands_select on public.device_commands for select to authenticated using (public.is_app_member(app_id));
drop policy if exists device_commands_write on public.device_commands;
create policy device_commands_write on public.device_commands for all to authenticated
  using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));

commit;

create extension if not exists pgcrypto;

create table if not exists public.app_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null default '',
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'active', 'expired', 'disabled', 'free_override')),
  plan_type text not null default 'monthly',
  mp_payment_id text,
  mp_preapproval_id text,
  amount_paid numeric(12,2),
  currency text not null default 'ARS',
  paid_at timestamptz,
  expires_at timestamptz,
  source text not null default 'app',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id)
);

create index if not exists app_memberships_status_idx on public.app_memberships(status, expires_at desc);
create index if not exists app_memberships_email_idx on public.app_memberships(lower(email));

create or replace function public.set_updated_at_generic()
returns trigger language plpgsql as $body$
begin
  new.updated_at = now();
  return new;
end;
$body$;

drop trigger if exists app_memberships_updated_at on public.app_memberships;
create trigger app_memberships_updated_at before update on public.app_memberships
for each row execute function public.set_updated_at_generic();

alter table public.app_memberships enable row level security;

drop policy if exists app_memberships_select_own on public.app_memberships;
create policy app_memberships_select_own on public.app_memberships
for select to authenticated
using (auth.uid() = user_id);

drop policy if exists app_memberships_insert_own on public.app_memberships;
create policy app_memberships_insert_own on public.app_memberships
for insert to authenticated
with check (auth.uid() = user_id);

drop policy if exists app_memberships_update_own on public.app_memberships;
create policy app_memberships_update_own on public.app_memberships
for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create or replace function public.is_panel_developer()
returns boolean language sql stable security definer set search_path = public as $body$
  select exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role = 'developer');
$body$;

create or replace function public.handle_new_panel_user()
returns trigger language plpgsql security definer set search_path = public as $body$
declare
  v_days integer := 0;
  v_role text := 'user';
  v_status text := 'pending_payment';
  v_payment text := 'none';
  v_end timestamptz;
begin
  select coalesce(trial_days, 0) into v_days from public.panel_membership_config where id = 1;
  if lower(coalesce(new.email, '')) = 'digitomic1@gmail.com' then
    v_role := 'developer'; v_status := 'free_override'; v_payment := 'manual'; v_end := null;
  elsif coalesce(v_days, 0) > 0 then
    v_status := 'trial';
    v_end := now() + make_interval(days => v_days);
  else
    v_status := 'pending_payment';
    v_end := now();
  end if;
  if lower(coalesce(new.email, '')) = 'digitomic1@gmail.com' then
    v_role := 'developer'; v_status := 'free_override'; v_payment := 'manual';
  else
    v_end := now() + make_interval(days => v_days);
  end if;
  insert into public.panel_profiles (id, email, role, access_status, payment_type, subscription_start, subscription_end)
  values (new.id, coalesce(new.email,''), v_role, v_status, v_payment, now(), v_end)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$body$;

drop trigger if exists on_auth_user_created_panel on auth.users;
create trigger on_auth_user_created_panel
after insert on auth.users
for each row execute procedure public.handle_new_panel_user();

update public.panel_profiles
set role = 'developer', access_status = 'free_override', payment_type = 'manual', subscription_end = null
where lower(email) = 'digitomic1@gmail.com';


drop policy if exists app_memberships_admin_all on public.app_memberships;
create policy app_memberships_admin_all on public.app_memberships
for all to authenticated
using (public.is_panel_developer())
with check (public.is_panel_developer());

create or replace function public.handle_new_app_membership()
returns trigger language plpgsql security definer set search_path = public as $body$
begin
  insert into public.app_memberships (user_id, email, status, plan_type, source)
  values (new.id, coalesce(new.email, ''), 'pending_payment', 'monthly', 'auth_trigger')
  on conflict (user_id) do update set email = excluded.email;
  return new;
end;
$body$;

drop trigger if exists on_auth_user_created_app_membership on auth.users;
create trigger on_auth_user_created_app_membership
after insert on auth.users
for each row execute procedure public.handle_new_app_membership();

insert into public.app_memberships (user_id, email, status, plan_type, source, created_at, updated_at)
select u.id, coalesce(u.email,''), 'pending_payment', 'monthly', 'backfill', now(), now()
from auth.users u
where not exists (select 1 from public.app_memberships m where m.user_id = u.id);

alter table public.public_services add column if not exists description text not null default '';
alter table public.public_services add column if not exists duration_minutes integer not null default 60;
alter table public.public_services add column if not exists active boolean not null default true;
alter table public.public_services add column if not exists updated_at timestamptz not null default now();

drop trigger if exists public_services_updated_at on public.public_services;
create trigger public_services_updated_at before update on public.public_services
for each row execute function public.set_updated_at_generic();

do $body$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_memberships'
    ) then
      alter publication supabase_realtime add table public.app_memberships;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'public_services'
    ) then
      alter publication supabase_realtime add table public.public_services;
    end if;
  end if;
end
$body$;

grant select, insert, update on public.app_memberships to authenticated;
