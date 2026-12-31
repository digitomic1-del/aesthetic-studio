-- ============================================================================
-- Migración v2_15: Corrección de falso positivo Zero-Card-Data para teléfonos de Argentina
-- Permite todos los formatos de teléfono válidos de la República Argentina (+54, 549, 0, CABA 11, provincias)
-- y corrige la tilde en "números".
-- ============================================================================

create or replace function public.is_valid_argentine_phone(p_text text)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp as $$
declare
  d text;
  len int;
begin
  if p_text is null or length(p_text) < 6 then
    return false;
  end if;
  d := regexp_replace(p_text, '\D', '', 'g');
  len := length(d);

  -- 1) Con código de país 54 (y opcional 9 para celular): 10 a 14 dígitos (ej: 5493814095215, 541141234567, 543514123456)
  if d like '54%' and len between 10 and 14 then
    return true;
  end if;

  -- 2) Con trunk 0 (característica nacional): 10 a 12 dígitos (ej: 03814095215, 01141234567)
  if d like '0%' and len between 10 and 12 then
    return true;
  end if;

  -- 3) Sin prefijo (local directo de 8 a 10 dígitos)
  if len between 8 and 10 then
    return true;
  end if;

  return false;
end $$;

create or replace function public.has_prohibited_card_data(p_value jsonb, p_depth integer)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp as $$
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
      if public.is_valid_argentine_phone(s) then
        return false;
      end if;
      if s ~* '(?i)\y(cvv|cvc|security_code|codigo_seguridad)[[:space:]]*[:=]?[[:space:]]*\d{3,4}\y' then return true; end if;
      if s ~ '(?<!\d)(?:\d[ -]?){15,16}(?!\d)' and not (s ~ '^\d{10,15}$' and s ~ '^54') then return true; end if;
      if s ~ '(?<!\d)(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2}|6(?:011|5\d{2}))[ -]?\d{4}[ -]?\d{4}[ -]?\d{1,4}(?!\d)' then return true; end if;
    end if;
    return false;
  end if;
  for k, val in select * from jsonb_each(p_value) loop
    if lower(k) in ('phone', 'celular', 'whatsapp', 'telefono', 'tel', 'mobile') then
      continue;
    end if;
    if lower(k) ~ '(^|_)(card_number|cardno|cardnum|cvv|cvc|card_cvv|card_cvc|security_code|card_expir|card_exp|card_token|credit_card|debit_card|cardholder|card_pin|pan_number)($|_)' then
      return true;
    end if;
    if public.has_prohibited_card_data(val, p_depth + 1) then return true; end if;
  end loop;
  return false;
end $$;

create or replace function public.has_prohibited_card_data(p_value jsonb)
returns boolean
language sql
immutable
set search_path = public, pg_temp as $$
  select public.has_prohibited_card_data(p_value, 0);
$$;

create or replace function public.trg_enforce_zero_card_data()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if public.has_prohibited_card_data(to_jsonb(NEW)) then
    raise exception 'Zero-Card-Data: no se permiten números de tarjeta, CVV ni vencimientos en Aesthetic Studio';
  end if;
  return NEW;
end $$;
