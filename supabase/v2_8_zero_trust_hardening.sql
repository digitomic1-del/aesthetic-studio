-- FASE 8: Zero-Trust Security Hardening (Banking Grade) & Privacy Migration
-- Archivo: supabase/v2_8_zero_trust_hardening.sql

-- 1. Garantizar RLS activo en todas las tablas de public
DO $$ 
DECLARE
    r RECORD;
BEGIN
    FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', r.tablename);
    END LOOP;
END $$;

-- 2. Reforzar políticas Anti-IDOR en inserciones y actualizaciones críticas
-- Garantizar que WITH CHECK exija la identidad autenticada correspondiente (auth.uid() = user_id u owner)
DROP POLICY IF EXISTS "app_memberships_write_strict" ON public.app_memberships;
CREATE POLICY "app_memberships_write_strict" ON public.app_memberships
FOR ALL TO authenticated
USING (public.is_service_role_context() OR user_id = auth.uid())
WITH CHECK (public.is_service_role_context() OR user_id = auth.uid());

DROP POLICY IF EXISTS "app_devices_write_strict" ON public.app_devices;
CREATE POLICY "app_devices_write_strict" ON public.app_devices
FOR ALL TO authenticated
USING (public.is_service_role_context() OR user_id = auth.uid())
WITH CHECK (public.is_service_role_context() OR user_id = auth.uid());

-- 3. Blindaje de funciones SECURITY DEFINER (Search Path y Service Role / Auth checks)
CREATE OR REPLACE FUNCTION public.is_service_role_context()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN current_setting('request.jwt.claim.role', true) = 'service_role'
    OR nullif(current_setting('request.jwt.claim.sub', true), '') IS NULL
    OR current_user = 'postgres'
    OR current_user = 'supabase_admin';
END;
$$;

REVOKE ALL ON FUNCTION public.is_service_role_context() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_service_role_context() TO authenticated, service_role, anon;

-- Actualizar funciones auxiliares con search_path seguro
DO $$
DECLARE
  func_name text;
BEGIN
  FOR func_name IN 
    SELECT p.proname::text 
    FROM pg_proc p 
    JOIN pg_namespace n ON n.oid = p.pronamespace 
    WHERE n.nspname = 'public' AND p.prosecdef = true
  LOOP
    EXECUTE format('ALTER FUNCTION public.%I() SET search_path = public, pg_temp;', func_name);
  END LOOP;
END $$;

-- 4. Supabase Storage - Buckets privados y políticas por carpeta
INSERT INTO storage.buckets (id, name, public) 
VALUES ('client-media', 'client-media', false), ('client-consents', 'client-consents', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "client_media_access_strict" ON storage.objects;
CREATE POLICY "client_media_access_strict" ON storage.objects
FOR ALL TO authenticated
USING (
  bucket_id IN ('client-media', 'client-consents') 
  AND (
    public.is_service_role_context() 
    OR (storage.foldername(name))[1] = auth.uid()::text
  )
)
WITH CHECK (
  bucket_id IN ('client-media', 'client-consents') 
  AND (
    public.is_service_role_context() 
    OR (storage.foldername(name))[1] = auth.uid()::text
  )
);

-- 5. Anti-enumeración en vistas y consultas públicas de reservas
DROP VIEW IF EXISTS public.v_public_studio_booking;
CREATE OR REPLACE VIEW public.v_public_studio_booking AS
SELECT 
  p.id AS owner_id,
  p.business_name,
  p.province,
  p.city,
  p.slug,
  bs.address_text,
  bs.google_maps_url,
  bs.instagram_url,
  bs.whatsapp_contact,
  bs.schedule_summary,
  bs.bio_description
FROM public.profiles p
LEFT JOIN public.booking_settings bs ON bs.owner = p.id;

GRANT SELECT ON public.v_public_studio_booking TO anon, authenticated;

-- Fin de migración FASE 8 Zero-Trust
