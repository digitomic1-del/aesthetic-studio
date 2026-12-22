-- Backfill membresías faltantes (fail-closed): crea filas pending_payment para usuarios existentes sin app_memberships.
-- Idempotente. Ejecutar en Supabase SQL Editor / CLI con rol privilegiado.

begin;

insert into public.app_memberships (user_id, email, status, plan_type, source, created_at, updated_at)
select
  u.id,
  coalesce(u.email, ''),
  'pending_payment',
  'monthly',
  'backfill_existing_user',
  now(),
  now()
from auth.users u
left join public.app_memberships m on m.user_id = u.id
where m.user_id is null;

commit;

-- Verificación
select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from public.app_memberships) as membership_rows,
  (select count(*) from auth.users u left join public.app_memberships m on m.user_id = u.id where m.user_id is null) as missing_rows;
