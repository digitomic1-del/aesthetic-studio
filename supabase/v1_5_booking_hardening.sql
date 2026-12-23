-- v1.5 booking hardening (idempotente, aplicable sobre v1.4 ya desplegado)
-- Impide sobreturnos simultáneos por estudio y horario y valida entradas públicas.

do $$
begin
  if exists (
    select 1 from public.appointment_requests
    where owner is not null and starts_at is not null and status not in ('cancelled', 'rejected')
    group by owner, starts_at
    having count(*) > 1
  ) then
    with ranked as (
      select id,
             row_number() over (partition by owner, starts_at order by created_at asc, id asc) as rn
      from public.appointment_requests
      where owner is not null and starts_at is not null and status not in ('cancelled', 'rejected')
    )
    update public.appointment_requests ar
      set status = 'cancelled',
          approval_status = case
            when ar.deposit_status = 'paid' then 'cancelled_by_client'
            else coalesce(ar.approval_status, 'not_required')
          end,
          updated_at = now()
      from ranked r
      where ar.id = r.id and r.rn > 1;
  end if;
end $$;

create unique index if not exists appointment_requests_owner_starts_at_active_uidx
  on public.appointment_requests (owner, starts_at)
  where status not in ('cancelled', 'rejected');

drop function if exists public.get_client_appointments_by_slug(text, text);
create or replace function public.get_client_appointments_by_slug(p_slug text, p_phone text)
returns table(
  id uuid,
  owner uuid,
  service_name text,
  starts_at timestamptz,
  status text,
  approval_status text,
  deposit_status text,
  deposit_amount numeric,
  booking_code text,
  public_slug text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_owner uuid;
  v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
begin
  if length(v_phone) < 8 or length(v_phone) > 15 then
    return;
  end if;
  select bs.owner into v_owner
  from public.booking_settings bs
  left join public.profiles p on p.id = bs.owner
  where bs.public_slug = p_slug or p.slug = p_slug
  limit 1;
  if v_owner is null then
    return;
  end if;
  return query
  select ar.id, ar.owner, coalesce(ar.service_name, (to_jsonb(ar)->>'services_text')) as service_name,
         coalesce(ar.starts_at, ((to_jsonb(ar)->>'slot_starts_at')::timestamptz)) as starts_at,
         coalesce(ar.status,'pending') as status,
         coalesce(ar.approval_status,'not_required') as approval_status,
         coalesce(ar.deposit_status,'none') as deposit_status,
         coalesce(ar.deposit_amount,0) as deposit_amount,
         ar.booking_code,
         coalesce(ar.public_slug, p_slug) as public_slug,
         ar.created_at
  from public.appointment_requests ar
  where ar.owner = v_owner
    and (
      regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'), ''), '\D', '', 'g') = v_phone
      or right(regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'), ''), '\D', '', 'g'), 8) = right(v_phone, 8)
    )
  order by coalesce(ar.starts_at, ((to_jsonb(ar)->>'slot_starts_at')::timestamptz), ar.created_at) desc
  limit 100;
end;
$fn$;

revoke all on function public.get_client_appointments_by_slug(text, text) from public;
grant execute on function public.get_client_appointments_by_slug(text, text) to anon, authenticated;

drop function if exists public.cancel_client_appointment_by_slug(text, text, text);
create or replace function public.cancel_client_appointment_by_slug(p_slug text, p_phone text, p_booking_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_owner uuid;
  v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  v_row record;
begin
  if length(v_phone) < 8 or length(v_phone) > 15 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_phone');
  end if;
  if upper(btrim(coalesce(p_booking_code,''))) !~ '^(AS-)?[A-Z0-9]{6,8}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  select bs.owner into v_owner from public.booking_settings bs left join public.profiles p on p.id = bs.owner where bs.public_slug = p_slug or p.slug = p_slug limit 1;
  if v_owner is null then return jsonb_build_object('ok', false, 'reason', 'slug_not_found'); end if;
  select * into v_row from public.appointment_requests ar
   where ar.owner = v_owner
     and upper(coalesce(ar.booking_code,'')) = upper(coalesce(p_booking_code,''))
     and (regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'),''), '\D', '', 'g') = v_phone or right(regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'),''), '\D', '', 'g'),8)=right(v_phone,8))
   limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(v_row.status,'') in ('cancelled','completed') then
    return jsonb_build_object('ok', false, 'reason', 'not_cancellable');
  end if;
  update public.appointment_requests
    set status = 'cancelled', approval_status = case when deposit_status = 'paid' then 'cancelled_by_client' else coalesce(approval_status,'not_required') end, updated_at = now()
    where id = v_row.id;
  return jsonb_build_object('ok', true, 'appointment_id', v_row.id, 'deposit_status', coalesce(v_row.deposit_status,'none'));
end;
$fn$;

revoke all on function public.cancel_client_appointment_by_slug(text, text, text) from public;
grant execute on function public.cancel_client_appointment_by_slug(text, text, text) to anon, authenticated;

drop function if exists public.reschedule_client_appointment_by_slug(text, text, text, timestamptz);
create or replace function public.reschedule_client_appointment_by_slug(p_slug text, p_phone text, p_booking_code text, p_new_starts_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_owner uuid;
  v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  v_row record;
begin
  if length(v_phone) < 8 or length(v_phone) > 15 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_phone');
  end if;
  if upper(btrim(coalesce(p_booking_code,''))) !~ '^(AS-)?[A-Z0-9]{6,8}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  if p_new_starts_at is null or p_new_starts_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'invalid_date');
  end if;
  select bs.owner into v_owner from public.booking_settings bs left join public.profiles p on p.id = bs.owner where bs.public_slug = p_slug or p.slug = p_slug limit 1;
  if v_owner is null then return jsonb_build_object('ok', false, 'reason', 'slug_not_found'); end if;
  select * into v_row from public.appointment_requests ar
   where ar.owner = v_owner
     and upper(coalesce(ar.booking_code,'')) = upper(coalesce(p_booking_code,''))
     and (regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'),''), '\D', '', 'g') = v_phone or right(regexp_replace(coalesce(ar.customer_phone, (to_jsonb(ar)->>'contact_value'),''), '\D', '', 'g'),8)=right(v_phone,8))
   limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(v_row.status,'') in ('cancelled','completed') then
    return jsonb_build_object('ok', false, 'reason', 'not_reschedulable');
  end if;
  if exists (
    select 1 from public.appointment_requests
    where owner = v_owner
      and id <> v_row.id
      and starts_at = p_new_starts_at
      and status not in ('cancelled','rejected')
  ) then
    return jsonb_build_object('ok', false, 'reason', 'slot_taken');
  end if;
  begin
    update public.appointment_requests
      set starts_at = p_new_starts_at,
          status = case when deposit_status = 'paid' then 'pending' else coalesce(status,'pending') end,
          approval_status = case when deposit_status = 'paid' then 'pending_approval' else approval_status end,
          updated_at = now()
      where id = v_row.id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'slot_taken');
  end;
  return jsonb_build_object('ok', true, 'appointment_id', v_row.id);
end;
$fn$;

revoke all on function public.reschedule_client_appointment_by_slug(text, text, text, timestamptz) from public;
grant execute on function public.reschedule_client_appointment_by_slug(text, text, text, timestamptz) to anon, authenticated;
