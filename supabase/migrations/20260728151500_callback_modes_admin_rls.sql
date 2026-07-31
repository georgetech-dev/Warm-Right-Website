drop policy if exists "callback modes manageable by authenticated users" on public.callback_modes;

create policy "callback modes manageable by admins"
  on public.callback_modes for all
  to authenticated
  using (
    exists (
      select 1
      from public.user_roles
      where user_roles.user_id = (select auth.uid())
        and user_roles.role = 'admin'
    )
  )
  with check (
    exists (
      select 1
      from public.user_roles
      where user_roles.user_id = (select auth.uid())
        and user_roles.role = 'admin'
    )
  );
