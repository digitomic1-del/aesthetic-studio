begin;

alter table public.appointment_requests add column if not exists last_rescheduled_at timestamptz;
alter table public.appointment_requests add column if not exists reschedule_notified_at timestamptz;
create index if not exists idx_req_reschedule_notify on public.appointment_requests(status, last_rescheduled_at) where reschedule_notified_at is null;

create or replace function public.reschedule_booking_by_token(p_token uuid, p_slot uuid)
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
    return query select false, 'El turno ya pasó.', null::timestamptz; return;
  end if;
  lim := coalesce(v.reschedule_limit, 1);
  if coalesce(v.reschedule_count, 0) >= lim then
    return query select false, 'Ya alcanzaste el límite de reprogramaciones para este turno.', null::timestamptz; return;
  end if;
  select s.* into target from public.slots s
    where s.id = p_slot and s.owner = v.owner and s.status = 'open' and s.starts_at > now();
  if not found then
    return query select false, 'Ese horario ya no está disponible.', null::timestamptz; return;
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

commit;
