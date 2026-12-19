begin;

alter table public.apps enable row level security;
alter table public.app_members enable row level security;

create or replace function public.is_app_owner(p_app_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.apps a where a.id = p_app_id and a.owner_id = auth.uid());
$$;

create or replace function public.is_app_member(p_app_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_app_owner(p_app_id) or exists (
    select 1 from public.app_members m where m.app_id = p_app_id and m.user_id = auth.uid()
  );
$$;

grant execute on function public.is_app_owner(uuid) to authenticated, service_role;
grant execute on function public.is_app_member(uuid) to authenticated, service_role;

drop policy if exists apps_select on public.apps;
drop policy if exists "Users can view their own apps" on public.apps;
create policy apps_select on public.apps for select to authenticated using (owner_id = auth.uid());

drop policy if exists apps_insert on public.apps;
drop policy if exists "Users can insert their own apps" on public.apps;
create policy apps_insert on public.apps for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists apps_update on public.apps;
drop policy if exists "Users can update their own apps" on public.apps;
create policy apps_update on public.apps for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists apps_delete on public.apps;
drop policy if exists "Users can delete their own apps" on public.apps;
create policy apps_delete on public.apps for delete to authenticated using (owner_id = auth.uid());

drop policy if exists app_members_select on public.app_members;
create policy app_members_select on public.app_members for select to authenticated
  using (user_id = auth.uid() or public.is_app_owner(app_id));

drop policy if exists app_members_write on public.app_members;
create policy app_members_write on public.app_members for all to authenticated
  using (public.is_app_owner(app_id)) with check (public.is_app_owner(app_id));

commit;
