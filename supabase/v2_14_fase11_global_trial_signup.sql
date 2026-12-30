-- v2_14_fase11_global_trial_signup.sql
-- FA11: Prueba Gratis Global consistente en alta Google OAuth / Email-password
-- SSOT: panel_membership_config.trial_days + apps.free_trial_enabled + app_plans

BEGIN;

CREATE OR REPLACE FUNCTION public.get_default_app_plan()
RETURNS public.app_plans
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.*
  FROM public.app_plans p
  WHERE p.is_active = true
  ORDER BY p.sort_order ASC, coalesce(p.price, 0) ASC, p.created_at ASC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_default_app_plan() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_default_app_plan() TO postgres, service_role, authenticated, anon, supabase_read_only_user;

CREATE OR REPLACE FUNCTION public.get_global_trial_days()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN coalesce(
      (SELECT a.free_trial_enabled FROM public.apps a ORDER BY a.created_at ASC LIMIT 1),
      coalesce((SELECT c.trial_days FROM public.panel_membership_config c WHERE c.id = 1), 0) > 0
    )
    THEN greatest(0, least(365, coalesce(
      (SELECT c.trial_days FROM public.panel_membership_config c WHERE c.id = 1),
      (SELECT a.free_trial_days FROM public.apps a ORDER BY a.created_at ASC LIMIT 1),
      0
    )))
    ELSE 0
  END;
$$;

REVOKE ALL ON FUNCTION public.get_global_trial_days() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_global_trial_days() TO postgres, service_role, authenticated, anon, supabase_read_only_user;

CREATE OR REPLACE FUNCTION public.handle_new_app_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_days integer := public.get_global_trial_days();
  v_plan public.app_plans%ROWTYPE;
  v_end timestamptz;
  v_status text;
BEGIN
  PERFORM set_config('app.bypass_guards', 'true', true);

  v_plan := public.get_default_app_plan();
  IF v_plan.id IS NULL THEN
    RAISE EXCEPTION 'app_plans SSOT vacío: no se puede crear membresía inicial';
  END IF;

  v_status := CASE WHEN coalesce(v_days, 0) > 0 THEN 'trial' ELSE 'pending_payment' END;
  v_end := CASE WHEN coalesce(v_days, 0) > 0 THEN now() + make_interval(days => v_days) ELSE NULL END;

  INSERT INTO public.app_memberships (
    user_id, email, status, plan_type, plan_id, plan_code, plan_name,
    max_devices, subscribed_price, currency, expires_at, trial_ends_at,
    paid_at, auto_renews, source, billing_type
  )
  VALUES (
    new.id, coalesce(new.email, ''), v_status, v_plan.code,
    v_plan.id, v_plan.code, v_plan.name,
    greatest(1, coalesce(v_plan.max_devices, 1)), v_plan.price, v_plan.currency,
    v_end, v_end,
    NULL, false, 'auth_trigger',
    CASE WHEN coalesce(v_days, 0) > 0 THEN 'trial' ELSE NULL END
  )
  ON CONFLICT (user_id) DO NOTHING;

  IF FOUND THEN
    INSERT INTO public.app_membership_events (
      user_id, email, event_type, status, plan_code, plan_name, source, note, metadata
    )
    VALUES (
      new.id, coalesce(new.email, ''),
      CASE WHEN coalesce(v_days, 0) > 0 THEN 'trial_started' ELSE 'signup' END,
      v_status, v_plan.code, v_plan.name, 'auth_trigger',
      CASE WHEN coalesce(v_days, 0) > 0
        THEN 'Prueba gratis global iniciada al registrarse (' || v_days::text || ' días)'
        ELSE 'Registro sin prueba gratis global: pendiente de pago'
      END,
      jsonb_build_object(
        'trial_days', coalesce(v_days, 0),
        'expires_at', v_end,
        'plan_id', v_plan.id,
        'plan_code', v_plan.code
      )
    );
  END IF;

  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_app_membership() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_new_app_membership() TO postgres, service_role, authenticated, anon;

CREATE OR REPLACE FUNCTION public.handle_new_panel_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_days integer := public.get_global_trial_days();
  v_role text := 'user';
  v_status text := 'pending_payment';
  v_payment text := 'none';
  v_end timestamptz;
BEGIN
  PERFORM set_config('app.bypass_guards', 'true', true);

  IF lower(coalesce(new.email, '')) = 'digitomic1@gmail.com' THEN
    v_role := 'developer'; v_status := 'free_override'; v_payment := 'manual'; v_end := null;
  ELSIF coalesce(v_days, 0) > 0 THEN
    v_status := 'trial';
    v_end := now() + make_interval(days => v_days);
  END IF;

  INSERT INTO public.panel_profiles (id, email, role, access_status, payment_type, subscription_start, subscription_end)
  VALUES (new.id, coalesce(new.email,''), v_role, v_status, v_payment, now(), v_end)
  ON CONFLICT (id) DO UPDATE SET email = excluded.email;

  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_panel_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_new_panel_user() TO postgres, service_role, authenticated, anon;

CREATE OR REPLACE FUNCTION public.resolve_app_membership_plan(p_user_id uuid)
RETURNS app_plans
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
declare
  v_mem public.app_memberships%rowtype;
  v_has_mem boolean := false;
  v_plan public.app_plans%rowtype;
  v_code text := '';
begin
  if p_user_id is not null then
    select * into v_mem from public.app_memberships m where m.user_id = p_user_id order by m.created_at desc nulls last limit 1;
    v_has_mem := found;
  end if;

  if v_has_mem then
    if v_mem.plan_id is not null then
      select * into v_plan from public.app_plans p where p.id = v_mem.plan_id limit 1;
      if found then
        return v_plan;
      end if;
    end if;

    v_code := lower(btrim(coalesce(nullif(v_mem.plan_code, ''), v_mem.plan_type, '')));
    if v_code <> '' then
      select * into v_plan from public.app_plans p where lower(btrim(p.code)) = v_code order by p.is_active desc nulls last limit 1;
      if found then
        return v_plan;
      end if;
    end if;

    if v_code in ('monthly', 'mensual', 'legacy_monthly', 'recurring', 'subscription') then
      select * into v_plan from public.app_plans p where lower(btrim(p.code)) = 'estudio' limit 1;
      if found then
        return v_plan;
      end if;
    end if;
  end if;

  if v_has_mem then
    select * into v_plan from public.app_plans p where lower(btrim(p.code)) = 'estudio' limit 1;
    if not found then
      v_plan := public.get_default_app_plan();
    end if;
    if v_plan.id is null then
      raise exception 'app_plans SSOT vacío';
    end if;
    raise warning 'resolve_app_membership_plan: membresia de % con plan_code "%" no matcheo; fallback seguro a plan "%"', p_user_id, v_code, coalesce(v_plan.code, 'none');
    return v_plan;
  end if;

  v_plan := public.get_default_app_plan();
  if v_plan.id is null then
    raise exception 'app_plans SSOT vacío';
  end if;
  return v_plan;
end;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_app_membership_plan(uuid) TO supabase_read_only_user;

UPDATE public.apps a
SET free_trial_days = coalesce((SELECT c.trial_days FROM public.panel_membership_config c WHERE c.id = 1), 0),
    free_trial_enabled = (coalesce((SELECT c.trial_days FROM public.panel_membership_config c WHERE c.id = 1), 0) > 0),
    updated_at = now()
WHERE a.free_trial_days IS DISTINCT FROM coalesce((SELECT c.trial_days FROM public.panel_membership_config c WHERE c.id = 1), 0)
   OR a.free_trial_enabled IS DISTINCT FROM (coalesce((SELECT c.trial_days FROM public.panel_membership_config c WHERE c.id = 1), 0) > 0);

COMMIT;

NOTIFY pgrst, 'reload schema';
