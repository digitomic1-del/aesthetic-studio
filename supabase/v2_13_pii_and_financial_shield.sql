-- FASE 10: Blindaje Maestro de Punta a Punta de Datos Personales, Cuentas, Alias y Pagos
-- Archivo: supabase/v2_13_pii_and_financial_shield.sql
-- Idempotente. No borra datos ni rompe RLS/triggers existentes.
-- Principio Zero-Card-Data: la plataforma JAMAS solicita, procesa, transmite ni almacena
-- números de tarjeta, CVV/CVC ni vencimientos (100% delegado a Mercado Pago / PCI-DSS).

begin;

-- ============================================================================
-- 1) VERIFICACIÓN DE ESQUEMA ZERO-CARD-DATA
-- ============================================================================
create or replace function public.assert_zero_card_data_schema()
returns void language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_bad text;
begin
  select string_agg(table_name || '.' || column_name, ', ')
    into v_bad
    from information_schema.columns
   where table_schema = 'public'
     and column_name ~* '(^|_)(card_number|cardno|cardnum|cvv|cvc|card_cvv|card_cvc|security_code|card_expir|card_exp|card_token|credit_card|debit_card|cardholder|card_pin|pan_number)($|_)';
  if v_bad is not null then
    raise exception 'Zero-Card-Data: columnas prohibidas detectadas: %', v_bad;
  end if;
end $$;
select public.assert_zero_card_data_schema();

-- ============================================================================
-- 2) FUNCIONES DE ENMASCARAMIENTO Y SANITIZACIÓN (Ley 25.326)
-- ============================================================================
create or replace function public.mask_email(p_value text)
returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v text := btrim(coalesce(p_value, ''));
  v_local text;
  v_domain text;
  v_tld text;
begin
  if v = '' then return null; end if;
  if position('@' in v) = 0 then return '[EMAIL_REDACTED]'; end if;
  v_local := split_part(v, '@', 1);
  v_domain := split_part(v, '@', 2);
  v_tld := reverse(split_part(reverse(v_domain), '.', 1));
  return left(v_local, 1) || '***@' || left(v_domain, 1) || '***.' || v_tld;
end $$;

create or replace function public.mask_phone(p_value text)
returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_digits text := regexp_replace(coalesce(p_value, ''), '\D', '', 'g');
begin
  if length(v_digits) < 4 then return '[PHONE_REDACTED]'; end if;
  return '***' || right(v_digits, 4);
end $$;

create or replace function public.mask_document(p_value text)
returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_digits text := regexp_replace(coalesce(p_value, ''), '\D', '', 'g');
begin
  if length(v_digits) < 3 then return '[DOC_REDACTED]'; end if;
  return repeat('*', greatest(length(v_digits) - 3, 1)) || right(v_digits, 3);
end $$;

create or replace function public.mask_bank_account(p_value text)
returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v text := btrim(coalesce(p_value, ''));
  v_digits text;
begin
  if v = '' then return null; end if;
  v_digits := regexp_replace(v, '\D', '', 'g');
  if length(v_digits) >= 16 then
    return left(v_digits, 3) || repeat('*', greatest(length(v_digits) - 7, 1)) || right(v_digits, 4);
  end if;
  if length(v) <= 4 then return '****'; end if;
  return left(v, least(3, length(v) - 2)) || '****' || right(v, 2);
end $$;

create or replace function public.sanitize_sensitive_text(p_value text)
returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v text := p_value;
begin
  if v is null then return null; end if;
  v := regexp_replace(v, '(?i)bearer\s+[A-Za-z0-9._~+/=-]{12,}', '[TOKEN_REDACTED]', 'g');
  v := regexp_replace(v, '(?i)\y(APP_USR|TEST|APP|MCO|MLA)-[0-9A-Za-z_-]{10,}\y', '[MP_KEY_REDACTED]', 'g');
  v := regexp_replace(v, '(?i)\y(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9]{16,}|gho_[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,})\y', '[KEY_REDACTED]', 'g');
  v := regexp_replace(v, '\y(cvv|cvc|security_code|codigo_seguridad)["'':=[:space:]]{1,6}[0-9]{3,4}\y', '\1=[CVV_REDACTED]', 'gi');
  v := regexp_replace(v, '(?<!\d)(?:\d[ -]?){15,16}(?!\d)', '[CARD_REDACTED]', 'g');
  v := regexp_replace(v, '(?<!\d)\d{22}(?!\d)', '[BANK_ACCOUNT_REDACTED]', 'g');
  v := regexp_replace(v, '(?i)[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[EMAIL_REDACTED]', 'g');
  v := regexp_replace(v, '(?<!\d)\+?54[\s-]?9[\s-]?(?:\d[\s-]?){10}(?!\d)', '[PHONE_REDACTED]', 'g');
  v := regexp_replace(v, '(?<!\d)\+?54[\s-]?(?:\d[\s-]?){8,10}(?!\d)', '[PHONE_REDACTED]', 'g');
  return v;
end $$;

create or replace function public.sanitize_sensitive_json(p_value jsonb, p_depth integer)
returns jsonb language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_out jsonb;
  k text;
  val jsonb;
  s text;
  clean_key text;
begin
  if p_value is null then return null; end if;
  if p_depth > 8 then return '[DEPTH_LIMIT]'::jsonb; end if;
  if jsonb_typeof(p_value) = 'array' then
    select coalesce(jsonb_agg(public.sanitize_sensitive_json(elem, p_depth + 1)), '[]'::jsonb)
      into v_out from jsonb_array_elements(p_value) as elem;
    return v_out;
  end if;
  if jsonb_typeof(p_value) <> 'object' then
    if jsonb_typeof(p_value) = 'string' then
      s := p_value #>> '{}';
      return to_jsonb(public.sanitize_sensitive_text(s));
    end if;
    return p_value;
  end if;
  v_out := '{}'::jsonb;
  for k, val in select * from jsonb_each(p_value) loop
    clean_key := lower(k);
    if clean_key = 'dedupe_key' then
      v_out := v_out || jsonb_build_object(k, public.sanitize_sensitive_text(val #>> '{}'));
    elsif clean_key ~ '(^|_)(cvv|cvc|security_code|card_number|cardno|cardnum|card_token|card_expir|card_exp|credit_card|debit_card|cardholder|access_token|refresh_token|mp_access_token|mp_refresh_token|api_key|authorization|secret|password|pin_hash|signature_url)($|_)' then
      v_out := v_out || jsonb_build_object(k, '[REDACTED]');
    elsif clean_key ~ '(^|_)(email|correo|payer_email|user_email|actor_email|customer_email)($|_)' then
      v_out := v_out || jsonb_build_object(k, public.mask_email(val #>> '{}'));
    elsif clean_key ~ '(^|_)(phone|whatsapp|celular|telefono|contact_value|customer_phone|mobile)($|_)' then
      v_out := v_out || jsonb_build_object(k, public.mask_phone(val #>> '{}'));
    elsif clean_key ~ '(^|_)(dni|cuil|cuit|document|identification)($|_)' then
      v_out := v_out || jsonb_build_object(k, public.mask_document(val #>> '{}'));
    elsif clean_key ~ '(^|_)(alias|cbu|cvu|bank_account|account_number|deposit_details)($|_)' then
      v_out := v_out || jsonb_build_object(k, public.mask_bank_account(val #>> '{}'));
    else
      v_out := v_out || jsonb_build_object(k, public.sanitize_sensitive_json(val, p_depth + 1));
    end if;
  end loop;
  return v_out;
end $$;

create or replace function public.sanitize_sensitive_json(p_value jsonb)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select public.sanitize_sensitive_json(p_value, 0);
$$;

create or replace function public.has_prohibited_card_data(p_value jsonb, p_depth integer)
returns boolean language plpgsql immutable set search_path = public, pg_temp as $$
declare
  k text;
  val jsonb;
  s text;
begin
  if p_value is null or p_depth > 8 then return false; end if;
  if jsonb_typeof(p_value) = 'array' then
    for val in select elem from jsonb_array_elements(p_value) as elem loop
      if public.has_prohibited_card_data(val, p_depth + 1) then return true; end if;
    end loop;
    return false;
  end if;
  if jsonb_typeof(p_value) <> 'object' then
    if jsonb_typeof(p_value) = 'string' then
      s := p_value #>> '{}';
      if s ~* '(?i)\y(cvv|cvc|security_code|codigo_seguridad)[[:space:]]*[:=]?[[:space:]]*\d{3,4}\y' then return true; end if;
      if s ~ '(?<!\d)(?:\d[ -]?){15,16}(?!\d)' and not (s ~ '^\d{10,15}$' and s ~ '^54') then return true; end if;
      if s ~ '(?<!\d)(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2}|6(?:011|5\d{2}))[ -]?\d{4}[ -]?\d{4}[ -]?\d{1,4}(?!\d)' then return true; end if;
    end if;
    return false;
  end if;
  for k, val in select * from jsonb_each(p_value) loop
    if lower(k) ~ '(^|_)(card_number|cardno|cardnum|cvv|cvc|card_cvv|card_cvc|security_code|card_expir|card_exp|card_token|credit_card|debit_card|cardholder|card_pin|pan_number)($|_)' then
      return true;
    end if;
    if public.has_prohibited_card_data(val, p_depth + 1) then return true; end if;
  end loop;
  return false;
end $$;

create or replace function public.has_prohibited_card_data(p_value jsonb)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select public.has_prohibited_card_data(p_value, 0);
$$;

create or replace function public.trg_enforce_zero_card_data()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if public.has_prohibited_card_data(to_jsonb(NEW)) then
    raise exception 'Zero-Card-Data: no se permiten numeros de tarjeta, CVV ni vencimientos en Aesthetic Studio';
  end if;
  return NEW;
end $$;

create or replace function public.trg_sanitize_pii_logs()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if TG_TABLE_NAME = 'app_membership_events' then
    NEW.email := public.mask_email(NEW.email);
    NEW.actor_email := public.mask_email(NEW.actor_email);
    NEW.note := public.sanitize_sensitive_text(NEW.note);
    NEW.metadata := public.sanitize_sensitive_json(NEW.metadata);
  elsif TG_TABLE_NAME = 'panel_security_audit_logs' then
    NEW.email := public.mask_email(NEW.email);
    NEW.user_agent := public.sanitize_sensitive_text(NEW.user_agent);
    NEW.metadata := public.sanitize_sensitive_json(NEW.metadata);
  elsif TG_TABLE_NAME = 'audit_logs' then
    NEW.actor_email := public.mask_email(NEW.actor_email);
    NEW.details := public.sanitize_sensitive_json(NEW.details);
  elsif TG_TABLE_NAME = 'admin_audit_logs' then
    NEW.details := public.sanitize_sensitive_json(NEW.details);
  elsif TG_TABLE_NAME = 'panel_payment_logs' then
    NEW.user_email := public.mask_email(NEW.user_email);
    NEW.raw := public.sanitize_sensitive_json(NEW.raw);
  elsif TG_TABLE_NAME = 'mp_webhook_events' then
    NEW.result := public.sanitize_sensitive_json(NEW.result);
    NEW.last_error := public.sanitize_sensitive_text(NEW.last_error);
  elsif TG_TABLE_NAME = 'mp_webhook_failures' then
    NEW.payload := public.sanitize_sensitive_json(NEW.payload);
    NEW.error := public.sanitize_sensitive_text(NEW.error);
    NEW.resolved_result := public.sanitize_sensitive_json(NEW.resolved_result);
  end if;
  return NEW;
end $$;

revoke all on function public.mask_email(text), public.mask_phone(text), public.mask_document(text),
  public.mask_bank_account(text), public.sanitize_sensitive_text(text),
  public.sanitize_sensitive_json(jsonb), public.sanitize_sensitive_json(jsonb, integer),
  public.has_prohibited_card_data(jsonb), public.has_prohibited_card_data(jsonb, integer),
  public.assert_zero_card_data_schema() from public, anon;
grant execute on function public.mask_email(text), public.mask_phone(text), public.mask_document(text),
  public.mask_bank_account(text), public.sanitize_sensitive_text(text),
  public.sanitize_sensitive_json(jsonb), public.sanitize_sensitive_json(jsonb, integer),
  public.has_prohibited_card_data(jsonb), public.has_prohibited_card_data(jsonb, integer),
  public.assert_zero_card_data_schema() to authenticated, service_role, supabase_read_only_user;

-- Triggers de cumplimiento (idempotentes)
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','booking_settings','appointment_requests','client_tech_profiles',
    'client_technical_records','studio_waitlist','client_surveys','client_consents',
    'gift_cards','client_packages','audit_logs','studio_staff','supplies',
    'panel_security_audit_logs','app_membership_events','mp_webhook_events',
    'mp_webhook_failures','panel_payment_logs','admin_audit_logs','manual_subscription_payments'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists trg_zero_card_%I on public.%I', t, t);
      execute format('create trigger trg_zero_card_%I before insert or update on public.%I for each row execute function public.trg_enforce_zero_card_data()', t, t);
    end if;
  end loop;
  foreach t in array array[
    'app_membership_events','panel_security_audit_logs','audit_logs','admin_audit_logs',
    'panel_payment_logs','mp_webhook_events','mp_webhook_failures'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists trg_sanitize_pii_%I on public.%I', t, t);
      execute format('create trigger trg_sanitize_pii_%I before insert or update on public.%I for each row execute function public.trg_sanitize_pii_logs()', t, t);
    end if;
  end loop;
end $$;

-- ============================================================================
-- 3) RLS ESTRICTO (USING + WITH CHECK) EN TABLAS DE PII / CUENTAS / PAGOS
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.booking_settings enable row level security;
alter table public.appointment_requests enable row level security;
alter table public.client_tech_profiles enable row level security;
alter table public.client_technical_records enable row level security;
alter table public.studio_waitlist enable row level security;
alter table public.client_surveys enable row level security;
alter table public.client_consents enable row level security;
alter table public.gift_cards enable row level security;
alter table public.client_packages enable row level security;
alter table public.audit_logs enable row level security;
alter table public.studio_staff enable row level security;
alter table public.supplies enable row level security;

-- Corrección crítica: se eliminan las tautologías `s.owner = s.owner` que permitían
-- lectura cruzada de fichas técnicas y lista de espera entre estudios.
drop policy if exists client_tech_profiles_all on public.client_tech_profiles;
drop policy if exists client_tech_profiles_owner_strict on public.client_tech_profiles;
create policy client_tech_profiles_owner_strict on public.client_tech_profiles for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists studio_waitlist_all on public.studio_waitlist;
drop policy if exists studio_waitlist_owner_strict on public.studio_waitlist;
create policy studio_waitlist_owner_strict on public.studio_waitlist for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists client_consents_all on public.client_consents;
drop policy if exists client_consents_owner_strict on public.client_consents;
create policy client_consents_owner_strict on public.client_consents for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists client_surveys_all on public.client_surveys;
drop policy if exists client_surveys_owner_strict on public.client_surveys;
create policy client_surveys_owner_strict on public.client_surveys for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists audit_logs_owner_all on public.audit_logs;
drop policy if exists audit_logs_owner_strict on public.audit_logs;
create policy audit_logs_owner_strict on public.audit_logs for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists gift_cards_all on public.gift_cards;
drop policy if exists gift_cards_owner_strict on public.gift_cards;
create policy gift_cards_owner_strict on public.gift_cards for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists booking_settings_all on public.booking_settings;
drop policy if exists booking_settings_owner_strict on public.booking_settings;
create policy booking_settings_owner_strict on public.booking_settings for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists req_select on public.appointment_requests;
drop policy if exists req_update on public.appointment_requests;
drop policy if exists req_delete on public.appointment_requests;
drop policy if exists owner_manage_appointment_requests on public.appointment_requests;
drop policy if exists appointment_requests_owner_strict on public.appointment_requests;
create policy appointment_requests_owner_strict on public.appointment_requests for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_update on public.profiles;
drop policy if exists profiles_select_strict on public.profiles;
drop policy if exists profiles_update_strict on public.profiles;
create policy profiles_select_strict on public.profiles for select to authenticated
  using (auth.uid() = id);
create policy profiles_update_strict on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists supplies_all on public.supplies;
drop policy if exists supplies_owner_strict on public.supplies;
create policy supplies_owner_strict on public.supplies for all to authenticated
  using (auth.uid() = owner) with check (auth.uid() = owner);

-- Cuentas, membresías y pagos: user_id = auth.uid() con USING y WITH CHECK
drop policy if exists app_memberships_write_strict on public.app_memberships;
create policy app_memberships_write_strict on public.app_memberships for all to authenticated
  using (public.is_service_role_context() or auth.uid() = user_id)
  with check (public.is_service_role_context() or auth.uid() = user_id);

drop policy if exists app_devices_write_strict on public.app_devices;
create policy app_devices_write_strict on public.app_devices for all to authenticated
  using (public.is_service_role_context() or auth.uid() = user_id)
  with check (public.is_service_role_context() or auth.uid() = user_id);

drop policy if exists panel_payment_logs_select on public.panel_payment_logs;
drop policy if exists panel_payment_logs_insert_dev on public.panel_payment_logs;
drop policy if exists panel_payment_logs_owner_strict on public.panel_payment_logs;
drop policy if exists panel_payment_logs_service_insert on public.panel_payment_logs;
drop policy if exists panel_payment_logs_service_update on public.panel_payment_logs;
create policy panel_payment_logs_owner_strict on public.panel_payment_logs for select to authenticated
  using (auth.uid() = user_id or public.is_panel_developer());
create policy panel_payment_logs_service_insert on public.panel_payment_logs for insert to service_role
  with check (true);
create policy panel_payment_logs_service_update on public.panel_payment_logs for update to service_role
  using (true) with check (true);

-- Anon NO tiene acceso directo a ninguna tabla con PII, cuentas o pagos
revoke all on public.profiles, public.booking_settings, public.appointment_requests,
  public.client_tech_profiles, public.client_technical_records, public.studio_waitlist,
  public.client_surveys, public.client_consents, public.gift_cards, public.client_packages,
  public.audit_logs, public.studio_staff, public.supplies, public.app_memberships,
  public.app_devices, public.app_membership_events, public.panel_security_audit_logs,
  public.panel_payment_logs, public.mp_webhook_events, public.mp_webhook_failures
  from anon;

-- ============================================================================
-- 4) VISTAS OPERATIVAS ENMASCARADAS (AUTHENTICATED, SECURITY INVOKER)
-- ============================================================================
drop view if exists public.v_operational_clients_masked;
create view public.v_operational_clients_masked
with (security_invoker = true, security_barrier = true) as
  select id, owner, 'client_technical_records'::text as source, client_name,
         null::text as contact_masked,
         public.mask_document(allergies_warnings) as document_masked,
         public.sanitize_sensitive_text(technical_notes) as notes_sanitized,
         created_at
    from public.client_technical_records
  union all
  select id, owner, 'studio_waitlist'::text, client_name,
         public.mask_phone(client_phone), null::text,
         public.sanitize_sensitive_text(notes), created_at
    from public.studio_waitlist
  union all
  select id, owner, 'client_surveys'::text, client_name,
         public.mask_phone(client_phone), null::text,
         public.sanitize_sensitive_text(comment), created_at
    from public.client_surveys
  union all
  select id, owner, 'client_consents'::text, client_name,
         null::text, null::text,
         public.sanitize_sensitive_text(consent_text), created_at
    from public.client_consents;

drop view if exists public.v_operational_appointments_masked;
create view public.v_operational_appointments_masked
with (security_invoker = true, security_barrier = true) as
  select a.id, a.owner, a.starts_at, a.service_name, a.status, a.deposit_status,
         a.deposit_amount, a.booking_code, a.client_name,
         public.mask_email(a.customer_email) as customer_email_masked,
         public.mask_phone(coalesce(a.customer_phone, a.contact_value)) as contact_masked,
         public.mask_bank_account(bs.deposit_details) as deposit_details_masked,
         public.sanitize_sensitive_text(a.notes) as notes_sanitized,
         a.created_at
    from public.appointment_requests a
    left join public.booking_settings bs on bs.owner = a.owner;

drop view if exists public.v_operational_bank_details_masked;
create view public.v_operational_bank_details_masked
with (security_invoker = true, security_barrier = true) as
  select owner, deposit_provider, deposit_required, deposit_amount,
         public.mask_bank_account(deposit_details) as deposit_details_masked,
         public.mask_phone(whatsapp_contact) as whatsapp_contact_masked,
         updated_at
    from public.booking_settings;

drop view if exists public.v_operational_membership_events_masked;
create view public.v_operational_membership_events_masked
with (security_invoker = true, security_barrier = true) as
  select id, created_at, user_id, public.mask_email(email) as email_masked,
         event_type, status, plan_code, plan_name, billing_type, amount, currency, source,
         actor_user_id, public.mask_email(actor_email) as actor_email_masked,
         public.sanitize_sensitive_text(note) as note_sanitized,
         public.sanitize_sensitive_json(metadata) as metadata_sanitized
    from public.app_membership_events;

revoke all on public.v_operational_clients_masked,
  public.v_operational_appointments_masked,
  public.v_operational_bank_details_masked,
  public.v_operational_membership_events_masked from public, anon;
grant select on public.v_operational_clients_masked,
  public.v_operational_appointments_masked,
  public.v_operational_bank_details_masked,
  public.v_operational_membership_events_masked to authenticated, service_role;

-- ============================================================================
-- 5) VISTA PÚBLICA DE RESERVAS: SOLO DATOS COMERCIALES MÍNIMOS
-- ============================================================================
drop view if exists public.v_public_studio_booking;
create view public.v_public_studio_booking
with (security_barrier = true) as
  select p.id as owner_id, p.business_name, p.province, p.city, p.slug,
         bs.address_text, bs.google_maps_url, bs.instagram_url,
         bs.whatsapp_contact, bs.schedule_summary, bs.bio_description
    from public.profiles p
    left join public.booking_settings bs on bs.owner = p.id;
comment on view public.v_public_studio_booking is
  'Vista publica solo con datos comerciales del estudio; sin PII de clientas, DNI, alias, CBU/CVU, tokens ni datos de tarjeta.';
revoke all on public.v_public_studio_booking from public, anon, authenticated;
grant select on public.v_public_studio_booking to anon, authenticated;

notify pgrst, 'reload schema';
commit;
