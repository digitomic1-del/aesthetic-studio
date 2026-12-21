alter table public.profiles enable row level security;
alter table public.slots enable row level security;
alter table public.public_services enable row level security;
alter table public.catalog_items enable row level security;
alter table public.appointment_requests enable row level security;
alter table public.booking_settings enable row level security;
alter table public.user_backups enable row level security;
alter table public.app_memberships enable row level security;

alter table public.user_backups add column if not exists app_version integer not null default 2;
alter table public.appointment_requests add column if not exists reschedule_notified_at timestamptz;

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

drop policy if exists booking_settings_all on public.booking_settings;
create policy booking_settings_all on public.booking_settings for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists user_backups_owner on public.user_backups;
create policy user_backups_owner on public.user_backups for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists app_memberships_select_own on public.app_memberships;
create policy app_memberships_select_own on public.app_memberships for select to authenticated using (user_id = auth.uid());
drop policy if exists app_memberships_insert_own on public.app_memberships;
create policy app_memberships_insert_own on public.app_memberships for insert to authenticated with check (user_id = auth.uid());
drop policy if exists app_memberships_update_own on public.app_memberships;
create policy app_memberships_update_own on public.app_memberships for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists app_memberships_admin_all on public.app_memberships;
create policy app_memberships_admin_all on public.app_memberships for all to authenticated using (public.is_panel_developer()) with check (public.is_panel_developer());

do $$
begin
  if to_regclass('public.mercadopago_connections') is not null then
    execute 'alter table public.mercadopago_connections enable row level security';
    execute 'drop policy if exists mp_connections_select_own on public.mercadopago_connections';
    execute 'create policy mp_connections_select_own on public.mercadopago_connections for select to authenticated using (studio_id = auth.uid())';
    execute 'drop policy if exists mp_connections_insert_own on public.mercadopago_connections';
    execute 'create policy mp_connections_insert_own on public.mercadopago_connections for insert to authenticated with check (studio_id = auth.uid())';
    execute 'drop policy if exists mp_connections_update_own on public.mercadopago_connections';
    execute 'create policy mp_connections_update_own on public.mercadopago_connections for update to authenticated using (studio_id = auth.uid()) with check (studio_id = auth.uid())';
    execute 'drop policy if exists mp_connections_delete_own on public.mercadopago_connections';
    execute 'create policy mp_connections_delete_own on public.mercadopago_connections for delete to authenticated using (studio_id = auth.uid())';
  end if;
end $$;

revoke all on public.profiles, public.slots, public.public_services, public.catalog_items, public.appointment_requests, public.booking_settings, public.user_backups, public.rate_limits from anon;
revoke insert, delete on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant update (business_name, phone, province, city) on public.profiles to authenticated;
revoke insert on public.appointment_requests from authenticated;
revoke update on public.appointment_requests from authenticated;
grant update (status, reschedule_notified_at) on public.appointment_requests to authenticated;
grant select, insert, update, delete on public.slots to authenticated;
grant select, insert, update, delete on public.public_services to authenticated;
grant select, insert, update, delete on public.catalog_items to authenticated;
grant select, insert, update, delete on public.booking_settings to authenticated;
grant select, insert, update, delete on public.user_backups to authenticated;
grant select, insert, update on public.app_memberships to authenticated;

revoke all on function public.mark_reschedule_notified(uuid) from public, anon, authenticated;
grant execute on function public.mark_reschedule_notified(uuid) to service_role;

do $$
declare t text;
begin
  for t in select unnest(array['profiles','slots','public_services','catalog_items','appointment_requests','booking_settings','user_backups','app_memberships']) loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
