create table if not exists public.client_consents (
  id uuid default gen_random_uuid() primary key,
  owner uuid not null,
  client_id integer,
  client_name text,
  service_name text,
  consent_text text,
  signature_url text,
  signed_at timestamptz default now(),
  created_at timestamptz default now()
);

alter table public.client_consents enable row level security;

do $$ 
begin 
  create policy "client_consents_all" on public.client_consents 
  for all using (owner = auth.uid()) with check (owner = auth.uid()); 
exception when duplicate_object then null; 
end $$;

notify pgrst, 'reload schema';
