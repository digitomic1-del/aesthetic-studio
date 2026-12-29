-- Migración FASE 9: Corrección definitiva de triggers de auth sin regresión Zero-Trust
-- Archivo: supabase/v2_9_fix_new_user_trigger.sql

BEGIN;

-- 1. Mantener is_service_role_context() compatible con PostgREST actual (v2_5) y bypass transaccional interno SOLO dentro de triggers
CREATE OR REPLACE FUNCTION public.is_service_role_context()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT
    coalesce(
      CASE
        WHEN coalesce(current_setting('request.jwt.claims', true), '') ~ '^[[:space:]]*\{'
          THEN (current_setting('request.jwt.claims', true))::jsonb ->> 'role'
        ELSE NULL
      END,
      nullif(current_setting('request.jwt.claim.role', true), ''),
      ''
    ) = 'service_role'
    OR (
      pg_trigger_depth() > 0
      AND coalesce(current_setting('app.bypass_guards', true), '') = 'true'
    );
$$;

REVOKE ALL ON FUNCTION public.is_service_role_context() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_service_role_context() TO authenticated, service_role, anon;

-- 2. Restaurar guardias Zero-Trust canónicas (sin backdoors por profundidad de trigger)
CREATE OR REPLACE FUNCTION public.guard_app_memberships_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_service_role_context() THEN
    RETURN coalesce(new, old);
  END IF;
  IF tg_op = 'INSERT' THEN
    RAISE EXCEPTION 'app_memberships_client_insert_forbidden';
  END IF;
  IF public.is_panel_developer() THEN
    RETURN new;
  END IF;
  RAISE EXCEPTION 'app_memberships_client_update_forbidden';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_panel_profiles_access_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_service_role_context() OR tg_op = 'INSERT' THEN
    RETURN new;
  END IF;
  IF new.access_status IS DISTINCT FROM old.access_status
     OR new.subscription_end IS DISTINCT FROM old.subscription_end
     OR new.role IS DISTINCT FROM old.role
     OR new.payment_type IS DISTINCT FROM old.payment_type THEN
    RAISE EXCEPTION 'panel_profiles_access_fields_forbidden';
  END IF;
  RETURN new;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_app_devices_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_service_role_context() OR public.is_panel_developer() THEN
    RETURN coalesce(new, old);
  END IF;
  RAISE EXCEPTION 'app_devices_client_write_forbidden';
END;
$$;

-- 3. Asegurar default en slug de profiles
ALTER TABLE public.profiles ALTER COLUMN slug SET DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);

-- 4. Blindar handle_new_user (Google OAuth y Email)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  nm text := left(coalesce(nullif(trim(m->>'business_name'), ''), nullif(trim(m->>'full_name'), ''), nullif(trim(m->>'name'), ''), split_part(coalesce(new.email, 'Estudio'), '@', 1), 'Mi estudio'), 80);
  ph text := m->>'phone';
  pv text := m->>'province';
  base_slug text := lower(regexp_replace(nm, '[^a-zA-Z0-9]', '', 'g'));
  final_slug text;
BEGIN
  PERFORM set_config('app.bypass_guards', 'true', true);

  IF char_length(nm) < 2 THEN nm := 'Mi estudio'; END IF;
  IF char_length(base_slug) < 2 THEN base_slug := 'estudio'; END IF;
  final_slug := base_slug || '-' || substring(new.id::text, 1, 6);
  IF ph IS NULL OR ph !~ '^549[0-9]{10}$' THEN ph := null; END IF;

  INSERT INTO public.profiles(id, business_name, phone, province, city, slug)
  VALUES (
    new.id,
    nm,
    ph,
    CASE WHEN pv IN ('Buenos Aires','Ciudad Autónoma de Buenos Aires','Catamarca','Chaco','Chubut','Córdoba','Corrientes','Entre Ríos','Formosa','Jujuy','La Pampa','La Rioja','Mendoza','Misiones','Neuquén','Río Negro','Salta','San Juan','San Luis','Santa Cruz','Santa Fe','Santiago del Estero','Tierra del Fuego','Tucumán') THEN pv ELSE NULL END,
    left(nullif(trim(m->>'city'), ''), 80),
    final_slug
  )
  ON CONFLICT (id) DO UPDATE SET
    business_name = excluded.business_name;

  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO postgres, service_role, authenticated, anon;

-- 5. Blindar handle_new_app_membership (sin sobreescribir membresías existentes)
CREATE OR REPLACE FUNCTION public.handle_new_app_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM set_config('app.bypass_guards', 'true', true);

  INSERT INTO public.app_memberships (user_id, email, status, plan_type, plan_code, source, auto_renews)
  VALUES (new.id, coalesce(new.email, ''), 'pending_payment', 'monthly', 'monthly', 'auth_trigger', false)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_app_membership() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_new_app_membership() TO postgres, service_role, authenticated, anon;

-- 6. Blindar handle_new_panel_user
CREATE OR REPLACE FUNCTION public.handle_new_panel_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_days integer := 0;
  v_role text := 'user';
  v_status text := 'pending_payment';
  v_payment text := 'none';
  v_end timestamptz;
BEGIN
  PERFORM set_config('app.bypass_guards', 'true', true);

  SELECT coalesce(trial_days, 0) INTO v_days FROM public.panel_membership_config WHERE id = 1;
  IF lower(coalesce(new.email, '')) = 'digitomic1@gmail.com' THEN
    v_role := 'developer'; v_status := 'free_override'; v_payment := 'manual'; v_end := null;
  ELSIF coalesce(v_days, 0) > 0 THEN
    v_status := 'trial';
    v_end := now() + make_interval(days => v_days);
  ELSE
    v_status := 'pending_payment';
    v_end := now();
  END IF;

  INSERT INTO public.panel_profiles (id, email, role, access_status, payment_type, subscription_start, subscription_end)
  VALUES (new.id, coalesce(new.email,''), v_role, v_status, v_payment, now(), v_end)
  ON CONFLICT (id) DO UPDATE SET email = excluded.email;

  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_panel_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_new_panel_user() TO postgres, service_role, authenticated, anon;

-- 7. Triggers exclusivamente sobre auth.users (eliminar el trigger recursivo erróneo en app_memberships)
DROP TRIGGER IF EXISTS trg_handle_new_app_membership ON public.app_memberships;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

DROP TRIGGER IF EXISTS on_auth_user_created_app_membership ON auth.users;
CREATE TRIGGER on_auth_user_created_app_membership
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_app_membership();

DROP TRIGGER IF EXISTS on_auth_user_created_panel ON auth.users;
CREATE TRIGGER on_auth_user_created_panel
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_panel_user();

COMMIT;
