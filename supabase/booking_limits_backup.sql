begin;

alter table public.booking_settings add column if not exists reschedule_limit integer not null default 1;
alter table public.booking_settings drop constraint if exists booking_settings_reschedule_limit_check;
alter table public.booking_settings add constraint booking_settings_reschedule_limit_check check (reschedule_limit between 0 and 10);

alter table public.appointment_requests add column if not exists last_rescheduled_at timestamptz;
alter table public.appointment_requests add column if not exists reschedule_notified_at timestamptz;
create index if not exists idx_req_reschedule_notify on public.appointment_requests(status, last_rescheduled_at) where reschedule_notified_at is null;

create table if not exists public.user_backups (
  owner uuid primary key references public.profiles(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  schema_version integer not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.user_backups enable row level security;
drop policy if exists user_backups_owner on public.user_backups;
create policy user_backups_owner on public.user_backups for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
revoke all on public.user_backups from anon;
grant select, insert, update, delete on public.user_backups to authenticated;

drop function if exists public.get_manage_booking(uuid);
create function public.get_manage_booking(p_token uuid)
returns table (id uuid, owner uuid, slot_id uuid, slot_starts_at timestamptz,
               client_name text, contact_type text, contact_value text,
               services text[], notes text, status text, business_name text,
               deposit_required boolean, deposit_amount numeric, deposit_details text,
               cancellation_hours integer, reschedule_count integer, reschedule_limit integer)
language plpgsql security definer set search_path = public as $$
begin
  return query
  select r.id, r.owner, r.slot_id, r.slot_starts_at, r.client_name, r.contact_type,
    r.contact_value, r.services, r.notes, r.status, p.business_name,
    s.deposit_required,
    case when s.deposit_required then s.deposit_amount else null end,
    case when s.deposit_required then s.deposit_details else null end,
    s.cancellation_hours,
    coalesce(r.reschedule_count, 0),
    coalesce(s.reschedule_limit, 1)
  from public.appointment_requests r
  join public.profiles p on p.id = r.owner
  left join public.booking_settings s on s.owner = r.owner
  where r.manage_token = p_token and r.status in ('pending','accepted');
end $$;
revoke all on function public.get_manage_booking(uuid) from public, anon, authenticated;
grant execute on function public.get_manage_booking(uuid) to service_role;

drop function if exists public.reschedule_booking_by_token(uuid, uuid);
create function public.reschedule_booking_by_token(p_token uuid, p_slot uuid)
returns table (ok boolean, message text, starts_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v record; target record; lim integer;
begin
  select r.*, coalesce(s.reschedule_limit, 1) as reschedule_limit into v
    from public.appointment_requests r
    left join public.booking_settings s on s.owner = r.owner
    where r.manage_token = p_token and r.status in ('pending','accepted');
  if not found then
    return query select false, 'Enlace inválido.', null::timestamptz; return;
  end if;
  if v.slot_starts_at <= now() then
    return query select false, 'El turno ya paso.', null::timestamptz; return;
  end if;
  lim := coalesce(v.reschedule_limit, 1);
  if coalesce(v.reschedule_count, 0) >= lim then
    return query select false, 'Ya alcanzaste el limite de reprogramaciones para este turno.', null::timestamptz; return;
  end if;
  select s.* into target from public.slots s
    where s.id = p_slot and s.owner = v.owner and s.status = 'open' and s.starts_at > now();
  if not found then
    return query select false, 'Ese horario ya no esta disponible.', null::timestamptz; return;
  end if;
  if v.slot_id is not null then
    update public.slots set status = 'open', request_expires_at = null where id = v.slot_id and owner = v.owner;
  end if;
  update public.slots set status = case when v.status = 'accepted' then 'taken' else 'requested' end,
    request_expires_at = case when v.status = 'accepted' then null else now() + interval '24 hours' end
    where id = target.id;
  update public.appointment_requests
    set slot_id = target.id, slot_starts_at = target.starts_at,
        reschedule_count = coalesce(reschedule_count,0) + 1,
        last_rescheduled_at = now(),
        reschedule_notified_at = null,
        reminder_sent_at = null,
        status = case when status = 'accepted' then 'accepted' else 'pending' end
    where id = v.id;
  return query select true, 'Turno reprogramado.', target.starts_at;
end $$;
revoke all on function public.reschedule_booking_by_token(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reschedule_booking_by_token(uuid, uuid) to service_role;

create or replace function public.mark_reschedule_notified(p_req uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.appointment_requests
     set reschedule_notified_at = now()
   where id = p_req
     and (owner = auth.uid() or auth.role() = 'service_role')
     and reschedule_notified_at is null;
  return found;
end $$;
revoke all on function public.mark_reschedule_notified(uuid) from public, anon;
grant execute on function public.mark_reschedule_notified(uuid) to authenticated, service_role;

drop function if exists public.public_booking_settings(text);
create function public.public_booking_settings(p_slug text)
returns table (slot_minutes integer, deposit_required boolean, deposit_amount numeric,
               deposit_details text, cancellation_hours integer, reminder_hours integer, deposit_provider text, reschedule_limit integer)
language plpgsql security definer set search_path = public as $$
begin
  return query
  select s.slot_minutes, s.deposit_required,
    case when s.deposit_required then s.deposit_amount else null end,
    case when s.deposit_required then s.deposit_details else null end,
    s.cancellation_hours, s.reminder_hours,
    case when s.deposit_required then coalesce(s.deposit_provider, 'manual') else 'manual' end,
    coalesce(s.reschedule_limit, 1)
  from public.booking_settings s join public.profiles p on p.id = s.owner
  where p.slug = p_slug;
end $$;
revoke all on function public.public_booking_settings(text) from public, anon, authenticated;
grant execute on function public.public_booking_settings(text) to service_role;

commit;
