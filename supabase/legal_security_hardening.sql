create extension if not exists pgcrypto;

-- 1) Revocar acceso directo de clientes a tokens MP (solo server/service-role)
revoke all on table public.mercadopago_connections from anon, authenticated;

-- Mantener RLS por defensa en profundidad
alter table public.mercadopago_connections enable row level security;
drop policy if exists "mp_connections_select_own" on public.mercadopago_connections;
drop policy if exists "mp_connections_insert_own" on public.mercadopago_connections;
drop policy if exists "mp_connections_update_own" on public.mercadopago_connections;
drop policy if exists "mp_connections_delete_own" on public.mercadopago_connections;
create policy "mp_connections_select_own" on public.mercadopago_connections for select to authenticated using (auth.uid() = studio_id);
create policy "mp_connections_insert_own" on public.mercadopago_connections for insert to authenticated with check (auth.uid() = studio_id);
create policy "mp_connections_update_own" on public.mercadopago_connections for update to authenticated using (auth.uid() = studio_id) with check (auth.uid() = studio_id);
create policy "mp_connections_delete_own" on public.mercadopago_connections for delete to authenticated using (auth.uid() = studio_id);

-- 2) Funcion de borrado de datos del estudio (invocable por usuario autenticado sobre su propia cuenta)
create or replace function public.delete_studio_account_data(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or auth.uid() <> target_user_id then
    raise exception 'not_authorized';
  end if;

  delete from public.booking_payments where studio_id = target_user_id;
  delete from public.booking_holds where studio_id = target_user_id;
  delete from public.booking_requests where studio_id = target_user_id;
  delete from public.availability_slots where studio_id = target_user_id;
  delete from public.service_media where studio_id = target_user_id;
  delete from public.service_publication where studio_id = target_user_id;
  delete from public.services where studio_id = target_user_id;
  delete from public.studio_public_settings where studio_id = target_user_id;
  delete from public.mercadopago_oauth_states where studio_id = target_user_id;
  delete from public.mercadopago_connections where studio_id = target_user_id;
  delete from public.device_tokens where user_id = target_user_id;
  delete from public.support_reports where user_id = target_user_id;
  delete from public.studio_sync_state where studio_id = target_user_id;
  delete from public.studio_backups where user_id = target_user_id;
  delete from public.profiles where id = target_user_id;
end;
$$;

revoke all on function public.delete_studio_account_data(uuid) from public, anon;
grant execute on function public.delete_studio_account_data(uuid) to authenticated;

-- 3) Asegurar RLS en tablas sensibles (idempotente)
alter table public.booking_requests enable row level security;
alter table public.booking_holds enable row level security;
alter table public.booking_payments enable row level security;
