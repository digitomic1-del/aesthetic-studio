-- v2_4_fix_reset_membership_days.sql
-- Reset administrativo de días de membresía estrictamente acotado a un único usuario.
-- Idempotente. No borra datos ni modifica políticas/RLS/triggers existentes.

begin;

-- Alinear panel_profiles (legacy/control de acceso del panel) con los estados que
-- ya usan las acciones admin (pending_payment / expired). Sin esto el reset falla
-- al intentar dejar el perfil en pending_payment.
alter table public.panel_profiles
  drop constraint if exists panel_profiles_access_status_check;

alter table public.panel_profiles
  add constraint panel_profiles_access_status_check
  check (access_status in ('trial', 'active_paid', 'free_override', 'disabled', 'pending_payment', 'expired'));

create or replace function public.admin_reset_membership_days(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_count integer := 0;
  v_profile_count integer := 0;
  v_membership public.app_memberships%rowtype;
begin
  if p_user_id is null then
    raise exception 'user_id_required';
  end if;

  if not (public.is_service_role_context() or public.is_panel_developer()) then
    raise exception 'not_authorized';
  end if;

  update public.app_memberships
     set status = 'pending_payment',
         expires_at = null,
         trial_ends_at = null,
         next_billing_at = null,
         auto_renews = false,
         updated_at = v_now
   where user_id = p_user_id
   returning * into v_membership;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    return jsonb_build_object('ok', false, 'reason', 'membership_not_found', 'user_id', p_user_id);
  end if;
  if v_count <> 1 then
    raise exception 'unexpected_membership_rows_updated:%', v_count;
  end if;

  update public.panel_profiles
     set access_status = 'pending_payment',
         subscription_end = null,
         updated_at = v_now
   where id = p_user_id;
  get diagnostics v_profile_count = row_count;

  return jsonb_build_object(
    'ok', true,
    'user_id', v_membership.user_id,
    'membership_id', v_membership.id,
    'profile_updated', v_profile_count > 0
  );
end;
$$;

revoke all on function public.admin_reset_membership_days(uuid) from public, anon, authenticated;
grant execute on function public.admin_reset_membership_days(uuid) to service_role;

commit;
