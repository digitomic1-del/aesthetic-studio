-- v1_9_trial_default_zero.sql
-- Alinea defaults de prueba gratis a 0 (SSOT en config global) y evita trials ocultos.
-- Idempotente y seguro: no borra datos.

begin;

alter table if exists public.apps alter column free_trial_days set default 0;
update public.apps set free_trial_days = 0 where free_trial_days is null or free_trial_days < 0;

alter table if exists public.panel_membership_config alter column trial_days set default 0;
update public.panel_membership_config set trial_days = 0 where trial_days is null or trial_days < 0;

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
  insert into public.panel_profiles (id, email, role, access_status, payment_type, subscription_start, subscription_end)
  values (new.id, coalesce(new.email,''), v_role, v_status, v_payment, now(), v_end)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$body$;

commit;

notify pgrst, 'reload schema';
