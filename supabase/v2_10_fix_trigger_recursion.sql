-- Migración FASE 9 (v3): Eliminación de trigger erróneo en app_memberships causante de recursión infinita
-- Archivo: supabase/v2_10_fix_trigger_recursion.sql

-- Eliminar el trigger mal colocado en app_memberships que causaba loop recursivo
DROP TRIGGER IF EXISTS trg_handle_new_app_membership ON public.app_memberships;

-- Asegurar que los triggers sobre auth.users estén limpios y correctos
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
