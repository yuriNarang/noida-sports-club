drop trigger if exists players_enforce_limit on public.players;
drop function if exists public.enforce_player_limit();

create or replace function public.record_attendance(
  p_player_id uuid,
  p_played_on date
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.admin_users
    where user_id = (select auth.uid())
  ) then
    raise exception 'Only club admins can record attendance.';
  end if;

  insert into public.attendance (player_id, played_on)
  values (p_player_id, p_played_on);
end;
$$;

revoke all on function public.record_attendance(uuid, date) from public;
grant execute on function public.record_attendance(uuid, date) to authenticated;
