-- v1.6 email notify (idempotente) - email opcional para comprobantes
alter table public.appointment_requests add column if not exists customer_email text;
create index if not exists appointment_requests_customer_email_idx on public.appointment_requests(owner, customer_email) where customer_email is not null;
