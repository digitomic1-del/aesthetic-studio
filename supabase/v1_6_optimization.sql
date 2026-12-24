-- Optimización v1.6: planes oficiales y limpieza de registros operativos

insert into public.app_plans (code, name, price, currency, max_devices, online_booking_enabled, features, is_active, sort_order)
values
  ('inicial', 'Plan Inicial', 16000, 'ARS', 1, false, '["Agenda básica","1 dispositivo","Clientes y ficha técnica"]'::jsonb, true, 10),
  ('estudio', 'Plan Estudio', 28000, 'ARS', 2, true, '["Agenda completa","Turnos online","Hasta 2 dispositivos","Recordatorios automáticos"]'::jsonb, true, 20),
  ('clinica', 'Plan Clínica', 45000, 'ARS', 4, true, '["Todo lo de Estudio","Turnos online con seña","Hasta 4 dispositivos","Equipo y múltiples usuarias"]'::jsonb, true, 30)
on conflict (code) do update set
  name = excluded.name,
  price = excluded.price,
  currency = excluded.currency,
  max_devices = excluded.max_devices,
  online_booking_enabled = excluded.online_booking_enabled,
  features = excluded.features,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order,
  updated_at = now();

create index if not exists idx_appointment_requests_cleanup
  on public.appointment_requests (status, (coalesce(updated_at, created_at)))
  where status in ('cancelled', 'rejected');

create index if not exists idx_app_devices_last_seen
  on public.app_devices (last_seen_at);

create or replace function public.cleanup_old_operational_records()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_requests integer;
  v_devices integer;
begin
  delete from public.appointment_requests
  where status in ('cancelled', 'rejected')
    and coalesce(updated_at, created_at) < now() - interval '90 days';
  get diagnostics v_requests = row_count;

  delete from public.app_devices
  where last_seen_at < now() - interval '60 days';
  get diagnostics v_devices = row_count;

  return jsonb_build_object(
    'deleted_appointment_requests', v_requests,
    'deleted_app_devices', v_devices,
    'run_at', now()
  );
end;
$$;

revoke all on function public.cleanup_old_operational_records() from public, anon, authenticated;
grant execute on function public.cleanup_old_operational_records() to service_role;
