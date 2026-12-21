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
