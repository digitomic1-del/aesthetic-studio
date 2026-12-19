-- AppCommand Center - Supabase schema (Fase 1)
-- Ejecutar en SQL Editor de Supabase (proyecto dedicado o separado).

create extension if not exists pgcrypto;

-- ---------- util ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- apps ----------
create table if not exists public.apps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  slug text not null,
  platform text not null default 'android' check (platform in ('android','ios','multiplatform')),
  api_key text not null unique default encode(gen_random_bytes(24), 'hex'),
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug)
);
create index if not exists apps_owner_idx on public.apps(owner_id);
create trigger apps_updated_at before update on public.apps
for each row execute function public.set_updated_at();

-- ---------- admin members (panel users) ----------
create table if not exists public.app_members (
  app_id uuid not null references public.apps(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('owner','admin','viewer')),
  created_at timestamptz not null default now(),
  primary key (app_id, user_id)
);

-- ---------- devices ----------
create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  device_id text not null, -- Android ID / Installation UUID (persistente en cliente)
  role text not null default 'user' check (role in ('user','developer')),
  label text not null default '', -- nombre asignado por admin (ej. "Cliente Juan")
  model text not null default '',
  brand text not null default '',
  os_version text not null default '',
  sdk_int integer,
  app_version text not null default '',
  build_number text not null default '',
  screen text not null default '',
  battery integer,
  network text not null default '',
  is_online boolean not null default false,
  is_blocked boolean not null default false,
  block_message text not null default 'Esta aplicación está temporalmente bloqueada. Contactá al soporte.',
  installed_at timestamptz not null default now(),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_ip text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (app_id, device_id)
);
create index if not exists devices_app_idx on public.devices(app_id);
create index if not exists devices_app_last_seen_idx on public.devices(app_id, last_seen_at desc);
create index if not exists devices_app_role_idx on public.devices(app_id, role);
create index if not exists devices_online_idx on public.devices(app_id, is_online);
create trigger devices_updated_at before update on public.devices
for each row execute function public.set_updated_at();

-- ---------- sessions / heartbeats ----------
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  device_row_id uuid not null references public.devices(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_heartbeat_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer not null default 0,
  app_version text not null default '',
  screen text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists sessions_app_idx on public.sessions(app_id, started_at desc);
create index if not exists sessions_device_idx on public.sessions(device_row_id, started_at desc);

-- ---------- screen/usage events ----------
create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  app_id uuid not null references public.apps(id) on delete cascade,
  device_row_id uuid not null references public.devices(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  event_type text not null check (event_type in ('open','screen','heartbeat','background','foreground','custom')),
  screen text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists usage_events_app_idx on public.usage_events(app_id, created_at desc);
create index if not exists usage_events_device_idx on public.usage_events(device_row_id, created_at desc);

-- ---------- crash logs ----------
create table if not exists public.crash_logs (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  device_row_id uuid references public.devices(id) on delete set null,
  device_id text not null default '',
  app_version text not null default '',
  severity text not null default 'error' check (severity in ('fatal','error','warn','info')),
  message text not null,
  stacktrace text not null default '',
  screen text not null default '',
  context jsonb not null default '{}'::jsonb,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists crash_logs_app_idx on public.crash_logs(app_id, created_at desc);
create index if not exists crash_logs_device_idx on public.crash_logs(device_row_id, created_at desc);
create index if not exists crash_logs_resolved_idx on public.crash_logs(app_id, resolved);

-- ---------- remote config (per app) ----------
create table if not exists public.remote_configs (
  app_id uuid primary key references public.apps(id) on delete cascade,
  config jsonb not null default '{}'::jsonb, -- variables dinámicas
  maintenance_mode boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
create trigger remote_configs_updated_at before update on public.remote_configs
for each row execute function public.set_updated_at();

-- ---------- app releases / OTA manager ----------
create table if not exists public.app_releases (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  version text not null, -- ej. 1.0.4
  build_number integer,
  apk_url text not null default '',
  release_notes text not null default '',
  force_update boolean not null default false,
  is_active boolean not null default true,
  min_supported_version text not null default '',
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists app_releases_app_idx on public.app_releases(app_id, created_at desc);

-- ---------- device commands / in-app messages ----------
create table if not exists public.device_commands (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  device_row_id uuid references public.devices(id) on delete cascade, -- null = broadcast a todos
  command_type text not null check (command_type in ('message','refresh_config','force_update','unblock','block')),
  title text not null default '',
  body text not null default '',
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','delivered','ack','expired')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  ack_at timestamptz
);
create index if not exists device_commands_device_idx on public.device_commands(device_row_id, created_at desc);
create index if not exists device_commands_app_idx on public.device_commands(app_id, created_at desc);

-- ---------- helper: is panel member ----------
create or replace function public.is_app_owner(p_app_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.apps a where a.id = p_app_id and a.owner_id = auth.uid());
$$;

create or replace function public.is_app_member(p_app_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_app_owner(p_app_id) or exists (
    select 1 from public.app_members m where m.app_id = p_app_id and m.user_id = auth.uid()
  );
$$;

grant execute on function public.is_app_owner(uuid) to authenticated;
grant execute on function public.is_app_member(uuid) to authenticated;

-- ---------- RLS ----------
alter table public.apps enable row level security;
alter table public.app_members enable row level security;
alter table public.devices enable row level security;
alter table public.sessions enable row level security;
alter table public.usage_events enable row level security;
alter table public.crash_logs enable row level security;
alter table public.remote_configs enable row level security;
alter table public.app_releases enable row level security;
alter table public.device_commands enable row level security;

-- apps
drop policy if exists apps_select on public.apps;
create policy apps_select on public.apps for select to authenticated
  using (owner_id = auth.uid());
drop policy if exists apps_insert on public.apps;
create policy apps_insert on public.apps for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists apps_update on public.apps;
create policy apps_update on public.apps for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists apps_delete on public.apps;
create policy apps_delete on public.apps for delete to authenticated using (owner_id = auth.uid());

-- app_members
drop policy if exists app_members_select on public.app_members;
create policy app_members_select on public.app_members for select to authenticated using (public.is_app_member(app_id));
drop policy if exists app_members_write on public.app_members;
create policy app_members_write on public.app_members for all to authenticated
  using (public.is_app_owner(app_id))
  with check (public.is_app_owner(app_id));

-- devices (panel members manage; device writes go through SECURITY DEFINER RPC with api_key)
drop policy if exists devices_select on public.devices;
create policy devices_select on public.devices for select to authenticated using (public.is_app_member(app_id));
drop policy if exists devices_update on public.devices;
create policy devices_update on public.devices for update to authenticated using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));
drop policy if exists devices_delete on public.devices;
create policy devices_delete on public.devices for delete to authenticated using (public.is_app_member(app_id));

-- sessions / events / crashes: panel read; device insert via RPC
drop policy if exists sessions_select on public.sessions;
create policy sessions_select on public.sessions for select to authenticated using (public.is_app_member(app_id));
drop policy if exists usage_events_select on public.usage_events;
create policy usage_events_select on public.usage_events for select to authenticated using (public.is_app_member(app_id));
drop policy if exists crash_logs_select on public.crash_logs;
create policy crash_logs_select on public.crash_logs for select to authenticated using (public.is_app_member(app_id));
drop policy if exists crash_logs_update on public.crash_logs;
create policy crash_logs_update on public.crash_logs for update to authenticated using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));

-- remote_configs
drop policy if exists remote_configs_select on public.remote_configs;
create policy remote_configs_select on public.remote_configs for select to authenticated using (public.is_app_member(app_id));
drop policy if exists remote_configs_write on public.remote_configs;
create policy remote_configs_write on public.remote_configs for all to authenticated
  using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));

-- app_releases
drop policy if exists app_releases_select on public.app_releases;
create policy app_releases_select on public.app_releases for select to authenticated using (public.is_app_member(app_id));
drop policy if exists app_releases_write on public.app_releases;
create policy app_releases_write on public.app_releases for all to authenticated
  using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));

-- device_commands
drop policy if exists device_commands_select on public.device_commands;
create policy device_commands_select on public.device_commands for select to authenticated using (public.is_app_member(app_id));
drop policy if exists device_commands_write on public.device_commands;
create policy device_commands_write on public.device_commands for all to authenticated
  using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));

-- ---------- RPC: device bootstrap/heartbeat (called with api_key, no user auth) ----------
create or replace function public.device_heartbeat(
  p_api_key text,
  p_device_id text,
  p_role text default 'user',
  p_model text default '',
  p_brand text default '',
  p_os_version text default '',
  p_sdk_int integer default null,
  p_app_version text default '',
  p_build_number text default '',
  p_screen text default '',
  p_battery integer default null,
  p_network text default '',
  p_session_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_app public.apps%rowtype;
  v_device public.devices%rowtype;
  v_session_id uuid;
  v_release record;
  v_config jsonb;
  v_command record;
begin
  select * into v_app from public.apps where api_key = p_api_key limit 1;
  if v_app.id is null then
    raise exception 'invalid api key';
  end if;
  if p_device_id is null or length(trim(p_device_id)) < 8 then
    raise exception 'invalid device_id';
  end if;
  if p_role not in ('user','developer') then p_role := 'user'; end if;

  insert into public.devices (
    app_id, device_id, role, model, brand, os_version, sdk_int, app_version, build_number,
    screen, battery, network, is_online, last_seen_at, metadata
  ) values (
    v_app.id, trim(p_device_id), p_role, coalesce(p_model,''), coalesce(p_brand,''), coalesce(p_os_version,''),
    p_sdk_int, coalesce(p_app_version,''), coalesce(p_build_number,''), coalesce(p_screen,''),
    p_battery, coalesce(p_network,''), true, now(), coalesce(p_metadata,'{}'::jsonb)
  )
  on conflict (app_id, device_id) do update set
    role = case when public.devices.role = 'developer' then 'developer' else excluded.role end, -- no permitir auto-escalado
    model = excluded.model,
    brand = excluded.brand,
    os_version = excluded.os_version,
    sdk_int = excluded.sdk_int,
    app_version = excluded.app_version,
    build_number = excluded.build_number,
    screen = excluded.screen,
    battery = excluded.battery,
    network = excluded.network,
    is_online = true,
    last_seen_at = now(),
    metadata = public.devices.metadata || excluded.metadata,
    updated_at = now()
  returning * into v_device;

  -- session
  if p_session_id is not null and exists (select 1 from public.sessions s where s.id = p_session_id and s.device_row_id = v_device.id) then
    v_session_id := p_session_id;
    update public.sessions set last_heartbeat_at = now(), duration_seconds = greatest(0, extract(epoch from (now() - started_at))::int), screen = coalesce(p_screen, screen), app_version = coalesce(p_app_version, app_version) where id = v_session_id;
  else
    insert into public.sessions (app_id, device_row_id, app_version, screen)
    values (v_app.id, v_device.id, coalesce(p_app_version,''), coalesce(p_screen,''))
    returning id into v_session_id;
  end if;

  insert into public.usage_events (app_id, device_row_id, session_id, event_type, screen, payload)
  values (v_app.id, v_device.id, v_session_id, 'heartbeat', coalesce(p_screen,''), jsonb_build_object('app_version', p_app_version));

  select version, apk_url, release_notes, force_update, min_supported_version
    into v_release
    from public.app_releases
    where app_id = v_app.id and is_active = true and published_at is not null
    order by published_at desc, created_at desc limit 1;

  select config into v_config from public.remote_configs where app_id = v_app.id;

  select id, command_type, title, body, payload into v_command
    from public.device_commands
    where app_id = v_app.id and (device_row_id = v_device.id or device_row_id is null)
      and status = 'pending'
    order by created_at desc limit 1;

  return jsonb_build_object(
    'ok', true,
    'device_row_id', v_device.id,
    'session_id', v_session_id,
    'is_blocked', v_device.is_blocked,
    'block_message', v_device.block_message,
    'role', v_device.role,
    'latest_release', case when v_release.version is null then null else jsonb_build_object(
      'version', v_release.version,
      'apk_url', v_release.apk_url,
      'release_notes', v_release.release_notes,
      'force_update', v_release.force_update,
      'min_supported_version', v_release.min_supported_version
    ) end,
    'remote_config', coalesce(v_config, '{}'::jsonb),
    'pending_command', case when v_command.id is null then null else jsonb_build_object(
      'id', v_command.id,
      'type', v_command.command_type,
      'title', v_command.title,
      'body', v_command.body,
      'payload', v_command.payload
    ) end,
    'server_time', now()
  );
end;
$$;

create or replace function public.device_event(
  p_api_key text,
  p_device_id text,
  p_session_id uuid default null,
  p_event_type text default 'custom',
  p_screen text default '',
  p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_app_id uuid; v_device_row_id uuid;
begin
  select id into v_app_id from public.apps where api_key = p_api_key limit 1;
  if v_app_id is null then raise exception 'invalid api key'; end if;
  select id into v_device_row_id from public.devices where app_id = v_app_id and device_id = p_device_id limit 1;
  if v_device_row_id is null then raise exception 'unknown device'; end if;
  if p_event_type not in ('open','screen','heartbeat','background','foreground','custom') then p_event_type := 'custom'; end if;
  insert into public.usage_events (app_id, device_row_id, session_id, event_type, screen, payload)
  values (v_app_id, v_device_row_id, p_session_id, p_event_type, coalesce(p_screen,''), coalesce(p_payload,'{}'::jsonb));
  update public.devices set last_seen_at = now(), is_online = true, screen = case when coalesce(p_screen,'') <> '' then p_screen else screen end where id = v_device_row_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.device_log_crash(
  p_api_key text,
  p_device_id text,
  p_app_version text default '',
  p_severity text default 'error',
  p_message text default '',
  p_stacktrace text default '',
  p_screen text default '',
  p_context jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_app_id uuid; v_device_row_id uuid; v_id uuid;
begin
  select id into v_app_id from public.apps where api_key = p_api_key limit 1;
  if v_app_id is null then raise exception 'invalid api key'; end if;
  select id into v_device_row_id from public.devices where app_id = v_app_id and device_id = p_device_id limit 1;
  if p_severity not in ('fatal','error','warn','info') then p_severity := 'error'; end if;
  insert into public.crash_logs (app_id, device_row_id, device_id, app_version, severity, message, stacktrace, screen, context)
  values (v_app_id, v_device_row_id, p_device_id, coalesce(p_app_version,''), p_severity, coalesce(p_message,'(sin mensaje)'), coalesce(p_stacktrace,''), coalesce(p_screen,''), coalesce(p_context,'{}'::jsonb))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.device_ack_command(p_api_key text, p_device_id text, p_command_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_app_id uuid; v_device_row_id uuid;
begin
  select id into v_app_id from public.apps where api_key = p_api_key limit 1;
  if v_app_id is null then raise exception 'invalid api key'; end if;
  select id into v_device_row_id from public.devices where app_id = v_app_id and device_id = p_device_id limit 1;
  update public.device_commands set status = 'ack', ack_at = now()
    where id = p_command_id and app_id = v_app_id and (device_row_id = v_device_row_id or device_row_id is null);
  return jsonb_build_object('ok', true);
end;
$$;

-- Grants: only anon/authenticated can call device RPCs (by api_key) and authenticated panel reads via RLS.
grant usage on schema public to anon, authenticated;
grant execute on function public.device_heartbeat(text,text,text,text,text,text,integer,text,text,text,integer,text,uuid,jsonb) to anon, authenticated;
grant execute on function public.device_event(text,text,uuid,text,text,jsonb) to anon, authenticated;
grant execute on function public.device_log_crash(text,text,text,text,text,text,text,jsonb) to anon, authenticated;
grant execute on function public.device_ack_command(text,text,uuid) to anon, authenticated;

-- Realtime
do $$ begin
  alter publication supabase_realtime add table public.devices;
exception when duplicate_object then null; when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.device_commands;
exception when duplicate_object then null; when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.crash_logs;
exception when duplicate_object then null; when others then null; end $$;

-- Storage bucket for APKs (optional, create via dashboard if needed)
-- insert into storage.buckets (id, name, public) values ('apk-releases','apk-releases', true) on conflict do nothing;
-- pc_commands: órdenes de voz/dictado hacia PC (AppCommand Center)
create table if not exists public.pc_commands (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  device_id text,
  device_row_id uuid references public.devices(id) on delete set null,
  command_text text not null,
  action_type text not null default 'voice_task',
  status text not null default 'pending' check (status in ('pending','running','completed','failed','cancelled')),
  result_log text,
  created_at timestamptz not null default now(),
  executed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists pc_commands_app_idx on public.pc_commands(app_id, created_at desc);
create index if not exists pc_commands_status_idx on public.pc_commands(status, created_at asc);

drop trigger if exists pc_commands_updated_at on public.pc_commands;
create trigger pc_commands_updated_at before update on public.pc_commands
for each row execute function public.set_updated_at();

alter table public.pc_commands enable row level security;

drop policy if exists pc_commands_select on public.pc_commands;
create policy pc_commands_select on public.pc_commands for select to authenticated
  using (public.is_app_member(app_id));
drop policy if exists pc_commands_insert on public.pc_commands;
create policy pc_commands_insert on public.pc_commands for insert to authenticated
  with check (public.is_app_member(app_id));
drop policy if exists pc_commands_update on public.pc_commands;
create policy pc_commands_update on public.pc_commands for update to authenticated
  using (public.is_app_member(app_id)) with check (public.is_app_member(app_id));
drop policy if exists pc_commands_delete on public.pc_commands;
create policy pc_commands_delete on public.pc_commands for delete to authenticated
  using (public.is_app_member(app_id));

-- RPC para que el SDK (dispositivo developer) envíe comandos por voz
create or replace function public.device_send_pc_command(
  p_api_key text,
  p_device_id text,
  p_command_text text,
  p_action_type text default 'voice_task'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_app_id uuid; v_device_row_id uuid; v_role text; v_id uuid;
begin
  select id into v_app_id from public.apps where api_key = p_api_key limit 1;
  if v_app_id is null then raise exception 'invalid api key'; end if;
  select id, role into v_device_row_id, v_role from public.devices where app_id = v_app_id and device_id = p_device_id limit 1;
  if v_device_row_id is null then raise exception 'unknown device'; end if;
  if v_role <> 'developer' then raise exception 'only developer devices can send pc commands'; end if;
  if p_command_text is null or length(trim(p_command_text)) < 2 then raise exception 'command_text required'; end if;
  insert into public.pc_commands (app_id, device_id, device_row_id, command_text, action_type, status)
  values (v_app_id, p_device_id, v_device_row_id, left(trim(p_command_text), 4000), coalesce(nullif(trim(p_action_type),''), 'voice_task'), 'pending')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'status', 'pending');
end;
$$;

grant execute on function public.device_send_pc_command(text,text,text,text) to anon, authenticated;

do $$ begin
  alter publication supabase_realtime add table public.pc_commands;
exception when duplicate_object then null; when others then null; end $$;

