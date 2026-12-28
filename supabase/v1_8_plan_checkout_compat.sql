-- v1_8_plan_checkout_compat.sql
-- Compatibilidad plan-aware para checkout/webhook MP + membresías app.
-- Idempotente. No borra datos ni toca políticas RLS existentes.

begin;

-- 1) Planes: duración explícita (días) para acreditar acceso por plan.
alter table public.app_plans add column if not exists duration_days integer;
update public.app_plans
set duration_days = case
  when duration_days is not null and duration_days > 0 then duration_days
  when lower(coalesce(code,'')) in ('inicial','estudio','clinica','monthly','mensual') then 30
  else 30
end
where duration_days is null or duration_days <= 0;
alter table public.app_plans alter column duration_days set default 30;
alter table public.app_plans alter column duration_days set not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'app_plans_duration_days_positive') then
    alter table public.app_plans add constraint app_plans_duration_days_positive check (duration_days > 0 and duration_days <= 3650);
  end if;
end $$;

-- 2) Membresías app: campos plan-aware / billing / trial usados por app y webhook.
alter table public.app_memberships add column if not exists plan_code text;
alter table public.app_memberships add column if not exists plan_id uuid;
alter table public.app_memberships add column if not exists plan_name text;
alter table public.app_memberships add column if not exists billing_type text; -- one_time | recurring | manual
alter table public.app_memberships add column if not exists trial_ends_at timestamptz;
alter table public.app_memberships add column if not exists auto_renews boolean not null default false;
alter table public.app_memberships add column if not exists next_billing_at timestamptz;
alter table public.app_memberships add column if not exists discount_percent numeric(6,2) not null default 0;
alter table public.app_memberships add column if not exists max_devices integer;

-- Backfill suave desde plan_type/campos existentes (sin tocar accesos activos).
update public.app_memberships
set plan_code = coalesce(nullif(plan_code,''), nullif(plan_type,''), 'monthly')
where plan_code is null or btrim(plan_code) = '';

update public.app_memberships
set billing_type = coalesce(
  nullif(billing_type,''),
  case
    when lower(coalesce(plan_type,'')) = 'recurring' then 'recurring'
    when lower(coalesce(plan_type,'')) = 'one_time' then 'one_time'
    when mp_preapproval_id is not null then 'recurring'
    when mp_payment_id is not null then 'one_time'
    else null
  end
)
where billing_type is null or btrim(billing_type) = '';

update public.app_memberships m
set plan_id = p.id,
    plan_name = coalesce(m.plan_name, p.name)
from public.app_plans p
where m.plan_id is null
  and lower(coalesce(m.plan_code,'')) = lower(p.code);

-- Normaliza valores inválidos conocidos.
update public.app_memberships
set status = 'pending_payment'
where status is null or btrim(status) = '';

-- Índices útiles.
create index if not exists app_memberships_plan_code_idx on public.app_memberships (plan_code);
create index if not exists app_memberships_plan_id_idx on public.app_memberships (plan_id);
create index if not exists app_memberships_billing_type_idx on public.app_memberships (billing_type);

-- 3) Compatibilidad de registro: mantiene pending_payment por defecto.
-- (La app/panel aplican prueba gratis al crear/acceder según configuración; no forzamos trial en trigger para no romper activación admin 0 días.)
create or replace function public.handle_new_app_membership()
returns trigger language plpgsql security definer set search_path = public as $body$
begin
  insert into public.app_memberships (user_id, email, status, plan_type, plan_code, source, auto_renews)
  values (new.id, coalesce(new.email, ''), 'pending_payment', 'monthly', 'monthly', 'auth_trigger', false)
  on conflict (user_id) do update
    set email = excluded.email,
        updated_at = now();
  return new;
end;
$body$;

drop trigger if exists on_auth_user_created_app_membership on auth.users;
create trigger on_auth_user_created_app_membership
after insert on auth.users
for each row execute procedure public.handle_new_app_membership();

commit;

notify pgrst, 'reload schema';
