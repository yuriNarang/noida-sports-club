drop policy if exists "Admins can update attendance" on public.attendance;

create policy "Admins can update attendance"
  on public.attendance for update
  to authenticated
  using (
    exists (
      select 1 from public.admin_users
      where user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.admin_users
      where user_id = (select auth.uid())
    )
  );

grant update (player_id, played_on, sport) on public.attendance to authenticated;
