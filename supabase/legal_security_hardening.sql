create extension if not exists pgcrypto;

do $$
begin
  if to_regclass('public.mercadopago_connections') is not null then
    execute 'revoke all on table public.mercadopago_connections from anon, authenticated';
    execute 'alter table public.mercadopago_connections enable row level security';

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'mercadopago_connections'
        and column_name = 'studio_id'
    ) then
      execute 'drop policy if exists "mp_connections_select_own" on public.mercadopago_connections';
      execute 'drop policy if exists "mp_connections_insert_own" on public.mercadopago_connections';
      execute 'drop policy if exists "mp_connections_update_own" on public.mercadopago_connections';
      execute 'drop policy if exists "mp_connections_delete_own" on public.mercadopago_connections';
      execute 'create policy "mp_connections_select_own" on public.mercadopago_connections for select to authenticated using (auth.uid() = studio_id)';
      execute 'create policy "mp_connections_insert_own" on public.mercadopago_connections for insert to authenticated with check (auth.uid() = studio_id)';
      execute 'create policy "mp_connections_update_own" on public.mercadopago_connections for update to authenticated using (auth.uid() = studio_id) with check (auth.uid() = studio_id)';
      execute 'create policy "mp_connections_delete_own" on public.mercadopago_connections for delete to authenticated using (auth.uid() = studio_id)';
    end if;
  end if;
end $$;

create or replace function public.delete_studio_account_data(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_table text;
  v_column text;
begin
  if auth.uid() is null or auth.uid() <> target_user_id then
    raise exception 'not_authorized';
  end if;

  for v_table, v_column in
    select * from (values
      ('booking_payments', 'studio_id'),
      ('booking_holds', 'studio_id'),
      ('booking_requests', 'studio_id'),
      ('availability_slots', 'studio_id'),
      ('service_media', 'studio_id'),
      ('service_publication', 'studio_id'),
      ('services', 'studio_id'),
      ('studio_public_settings', 'studio_id'),
      ('mercadopago_oauth_states', 'studio_id'),
      ('mercadopago_connections', 'studio_id'),
      ('device_tokens', 'user_id'),
      ('support_reports', 'user_id'),
      ('studio_sync_state', 'studio_id'),
      ('studio_backups', 'user_id'),
      ('profiles', 'id')
    ) as t(table_name, column_name)
  loop
    if to_regclass('public.' || v_table) is not null
       and exists (
         select 1 from information_schema.columns
         where table_schema = 'public'
           and table_name = v_table
           and column_name = v_column
       ) then
      execute format('delete from public.%I where %I = $1', v_table, v_column) using target_user_id;
    end if;
  end loop;
end;
$$;

revoke all on function public.delete_studio_account_data(uuid) from public, anon;
grant execute on function public.delete_studio_account_data(uuid) to authenticated;

do $$
declare v_table text;
begin
  foreach v_table in array array['booking_requests', 'booking_holds', 'booking_payments'] loop
    if to_regclass('public.' || v_table) is not null then
      execute format('alter table public.%I enable row level security', v_table);
    end if;
  end loop;
end $$;
