-- v2_0_membership_activity_log.sql
-- Historial/auditoría de membresías (AppCommand Center).
-- Idempotente. No borra datos.

begin;

create table if not exists public.app_membership_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid null references auth.users(id) on delete set null,
  email text,
  event_type text not null, -- signup|trial_started|admin_activated|admin_reset_days|admin_extended|admin_suspended|admin_free_override|payment_approved|payment_rejected|payment_pending|subscription_authorized|plan_changed|access_expired|checkout_created
  status text,
  plan_code text,
  plan_name text,
  billing_type text,
  amount numeric(12,2),
  currency text,
  source text not null default 'system', -- mp_webhook|app_access|admin|app_checkout|system
  actor_user_id uuid null references auth.users(id) on delete set null,
  actor_email text,
  note text,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists app_membership_events_created_at_idx on public.app_membership_events (created_at desc);
create index if not exists app_membership_events_user_id_idx on public.app_membership_events (user_id, created_at desc);
create index if not exists app_membership_events_email_idx on public.app_membership_events (lower(email), created_at desc);
create index if not exists app_membership_events_event_type_idx on public.app_membership_events (event_type, created_at desc);
create index if not exists app_membership_events_source_idx on public.app_membership_events (source, created_at desc);

alter table public.app_membership_events enable row level security;

-- Lectura para developers/owners desde panel (autenticados). Escrituras solo service_role (webhook/admin server).
drop policy if exists app_membership_events_select_admins on public.app_membership_events;
create policy app_membership_events_select_admins
on public.app_membership_events for select
to authenticated
using (
  exists (
    select 1 from public.panel_profiles p
    where p.id = auth.uid()
      and lower(coalesce(p.role,'')) in ('developer','owner','admin')
  )
);

comment on table public.app_membership_events is 'Historial de actividad de membresías para AppCommand Center';
comment on column public.app_membership_events.metadata is 'Detalles técnicos (mp ids, external_reference, previous/new values, etc.)';

commit;
notify pgrst, 'reload schema';
