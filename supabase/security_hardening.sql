-- Seguridad / anti-abuso / kill-switch (App Command Center + Aesthetic Studio API)
create table if not exists public.panel_security_audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  source text not null default 'panel',
  route text,
  method text,
  ip text,
  user_agent text,
  user_id uuid references auth.users(id) on delete set null,
  email text,
  reason text not null,
  severity text not null default 'warn',
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists panel_security_audit_logs_created_at_idx on public.panel_security_audit_logs (created_at desc);
create index if not exists panel_security_audit_logs_reason_idx on public.panel_security_audit_logs (reason, created_at desc);

create table if not exists public.app_security_config (
  id int primary key default 1 check (id = 1),
  min_supported_version text not null default '1.0.0',
  kill_switch_enabled boolean not null default false,
  kill_switch_message text not null default 'Servicio temporalmente bloqueado por seguridad.',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into public.app_security_config (id) values (1) on conflict (id) do nothing;

alter table public.panel_security_audit_logs enable row level security;
alter table public.app_security_config enable row level security;
drop policy if exists panel_security_audit_logs_dev_select on public.panel_security_audit_logs;
create policy panel_security_audit_logs_dev_select on public.panel_security_audit_logs for select to authenticated
  using (exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role='developer'));
drop policy if exists panel_security_audit_logs_dev_insert on public.panel_security_audit_logs;
create policy panel_security_audit_logs_dev_insert on public.panel_security_audit_logs for insert to authenticated
  with check (exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role='developer'));

drop policy if exists app_security_config_read on public.app_security_config;
create policy app_security_config_read on public.app_security_config for select to authenticated using (true);
drop policy if exists app_security_config_dev_update on public.app_security_config;
create policy app_security_config_dev_update on public.app_security_config for all to authenticated
  using (exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role='developer'))
  with check (exists (select 1 from public.panel_profiles p where p.id = auth.uid() and p.role='developer'));

grant select on public.app_security_config to anon, authenticated;
grant select, insert on public.panel_security_audit_logs to authenticated;
