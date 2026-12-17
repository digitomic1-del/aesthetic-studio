-- AppCommand Center - RBAC + Membresías + Mercado Pago
-- Ejecutar en SQL Editor de Supabase.
-- IMPORTANTE: no toca public.profiles (perfil de negocio de Aesthetic Studio).

create extension if not exists pgcrypto;

-- ---------- panel user profiles / roles / trial ----------
create table if not exists public.panel_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  role text not null default 'user' check (role in ('developer','user')),
  access_status text not null default 'trial' check (access_status in ('trial','active_paid','free_override','disabled')),
  payment_type text not null default 'none' check (payment_type in ('none','one_time','recurring','manual')),
  subscription_start timestamptz not null default now(),
  subscription_end timestamptz,
  mp_payment_id text,
  mp_preapproval_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists panel_profiles_role_idx on public.panel_profiles(role);
create index if not exists panel_profiles_access_idx on public.panel_profiles(access_status, subscription_end desc);
create index if not exists panel_profiles_email_idx on public.panel_profiles(lower(email));

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists panel_profiles_updated_at on public.panel_profiles;
create trigger panel_profiles_updated_at before update on public.panel_profiles
for each row execute function public.set_updated_at();

-- ---------- membership config ----------
create table if not exists public.panel_membership_config (
  id integer primary key default 1 check (id = 1),
  price numeric(12,2) not null default 15000 check (price >= 0),
  currency text not null default 'ARS',
  billing_cycle_days integer not null default 30 check (billing_cycle_days between 1 and 365),
  trial_days integer not null default 7 check (trial_days between 0 and 365),
  allow_one_time_payment boolean not null default true,
  allow_recurring_subscription boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
insert into public.panel_membership_config (id) values (1) on conflict (id) do nothing;
drop trigger if exists panel_membership_config_updated_at on public.panel_membership_config;
create trigger panel_membership_config_updated_at before update on public.panel_membership_config
for each row execute function public.set_updated_at();

-- ---------- payment logs ----------
create table if not exists public.panel_payment_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.panel_profiles(id) on delete set null,
  user_email text not null default '',
  payment_type text not null check (payment_type in ('one_time','recurring')),
  amount numeric(12,2) not null default 0,
  currency text not null default 'ARS',
  status text not null check (status in ('approved','pending','rejected','cancelled')),
  mp_transaction_id text not null,
  payment_date timestamptz not null default now(),
  valid_until timestamptz,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (mp_transaction_id)
);
create index if not exists panel_payment_logs_user_idx on public.panel_payment_logs(user_id, created_at desc);
create index if not exists panel_payment_logs_status_idx on public.panel_payment_logs(status, created_at desc);

-- ---------- RLS ----------
alter table public.panel_profiles enable row level security;
alter table public.panel_membership_config enable row level security;
alter table public.panel_payment_logs enable row level security;

create or replace function public.is_panel_developer()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role = 'developer');
$$;

drop policy if exists panel_profiles_select_own on public.panel_profiles;
create policy panel_profiles_select_own on public.panel_profiles for select to authenticated
  using (id = auth.uid() or public.is_panel_developer());
drop policy if exists panel_profiles_update_own on public.panel_profiles;
create policy panel_profiles_update_own on public.panel_profiles for update to authenticated
  using (id = auth.uid() or public.is_panel_developer())
  with check (id = auth.uid() or public.is_panel_developer());
drop policy if exists panel_profiles_insert_own on public.panel_profiles;
create policy panel_profiles_insert_own on public.panel_profiles for insert to authenticated
  with check (id = auth.uid() or public.is_panel_developer());

drop policy if exists panel_membership_config_select on public.panel_membership_config;
create policy panel_membership_config_select on public.panel_membership_config for select to authenticated using (true);
drop policy if exists panel_membership_config_write on public.panel_membership_config;
create policy panel_membership_config_write on public.panel_membership_config for all to authenticated
  using (public.is_panel_developer()) with check (public.is_panel_developer());

drop policy if exists panel_payment_logs_select on public.panel_payment_logs;
create policy panel_payment_logs_select on public.panel_payment_logs for select to authenticated
  using (user_id = auth.uid() or public.is_panel_developer());
drop policy if exists panel_payment_logs_insert_dev on public.panel_payment_logs;
create policy panel_payment_logs_insert_dev on public.panel_payment_logs for insert to authenticated
  with check (public.is_panel_developer());

-- ---------- bootstrap profile on auth signup ----------
create or replace function public.handle_new_panel_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_days integer := 7;
  v_role text := 'user';
  v_status text := 'trial';
  v_payment text := 'none';
  v_end timestamptz;
  v_has_developer boolean;
begin
  select coalesce(trial_days, 7) into v_days from public.panel_membership_config where id = 1;
  select exists(select 1 from public.panel_profiles where role = 'developer') into v_has_developer;
  if not v_has_developer then
    v_role := 'developer'; v_status := 'free_override'; v_payment := 'manual'; v_end := null;
  else
    v_end := now() + make_interval(days => v_days);
  end if;
  insert into public.panel_profiles (id, email, role, access_status, payment_type, subscription_start, subscription_end)
  values (new.id, coalesce(new.email,''), v_role, v_status, v_payment, now(), v_end)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_panel on auth.users;
create trigger on_auth_user_created_panel
after insert on auth.users
for each row execute procedure public.handle_new_panel_user();

-- backfill existing auth users (first gets developer override if none exists)
insert into public.panel_profiles (id, email, role, access_status, payment_type, subscription_start, subscription_end)
select u.id, coalesce(u.email,''), 'user', 'trial', 'none', now(), now() + interval '7 days'
from auth.users u
where not exists (select 1 from public.panel_profiles p where p.id = u.id);

do $$
declare v_dev uuid;
begin
  select id into v_dev from public.panel_profiles where role='developer' order by created_at asc limit 1;
  if v_dev is null then
    select id into v_dev from public.panel_profiles order by created_at asc limit 1;
    if v_dev is not null then
      update public.panel_profiles set role='developer', access_status='free_override', payment_type='manual', subscription_end=null where id=v_dev;
    end if;
  end if;
end $$;

grant usage on schema public to authenticated;
grant select, insert, update on public.panel_profiles to authenticated;
grant select, insert, update on public.panel_membership_config to authenticated;
grant select on public.panel_payment_logs to authenticated;
