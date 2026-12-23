-- v1_6_pack1.sql
-- Pack 1 (operaci?n diaria): medios de pago, stock m?nimo, aprobaci?n autom?tica de se?as.
-- Idempotente y seguro para re-ejecutar.

begin;

-- 1) Reservas online: aprobaci?n autom?tica al acreditarse se?a
alter table if exists public.booking_settings
  add column if not exists auto_accept_deposits boolean not null default false;

-- 2) Insumos: stock m?nimo (solo si existe tabla p?blica de insumos)
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema='public' and table_name='supplies'
  ) then
    execute 'alter table public.supplies add column if not exists min_stock numeric not null default 0';
  end if;
end $$;

-- 3) Movimientos/balance: medio de pago (solo si existe tabla p?blica)
do $$
declare
  tbl text;
begin
  foreach tbl in array array['balance_movements','cash_movements','payments','transactions']
  loop
    if exists (
      select 1 from information_schema.tables
      where table_schema='public' and table_name=tbl
    ) then
      execute format(
        'alter table public.%I add column if not exists payment_method text not null default ''efectivo''',
        tbl
      );
      execute format(
        'alter table public.%I drop constraint if exists %I',
        tbl, tbl || '_payment_method_check'
      );
      execute format(
        'alter table public.%I add constraint %I check (payment_method in (''efectivo'',''transferencia'',''mercadopago'',''otro''))',
        tbl, tbl || '_payment_method_check'
      );
    end if;
  end loop;
end $$;

-- 4) Se?as acreditadas por Mercado Pago: asegurar m?todo de pago si hay tabla de pagos p?blica
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema='public' and table_name='appointment_payments'
  ) then
    execute 'alter table public.appointment_payments add column if not exists payment_method text not null default ''mercadopago''';
  end if;
end $$;

commit;
