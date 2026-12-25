alter table public.attendance
  add column sport text check (sport in ('badminton', 'pickleball'));

update public.attendance
set sport = 'badminton'
where sport is null;

alter table public.attendance
  alter column sport set not null;

alter table public.attendance
  drop constraint attendance_pkey;

alter table public.attendance
  add constraint attendance_pkey primary key (player_id, played_on, sport);

drop index if exists public.attendance_played_on_idx;
create index attendance_sport_played_on_idx
  on public.attendance (sport, played_on);

drop function if exists public.record_attendance(uuid, date);

create or replace function public.record_attendance(
  p_player_id uuid,
  p_played_on date,
  p_sport text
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

  insert into public.attendance (player_id, played_on, sport)
  values (p_player_id, p_played_on, p_sport);
end;
$$;

revoke all on function public.record_attendance(uuid, date, text) from public;
grant execute on function public.record_attendance(uuid, date, text) to authenticated;
