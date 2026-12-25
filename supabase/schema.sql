create extension if not exists pgcrypto;

create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create unique index players_name_lower_unique on public.players (lower(name));

create table public.attendance (
  player_id uuid not null references public.players(id) on delete cascade,
  played_on date not null,
  sport text not null check (sport in ('badminton', 'pickleball')),
  created_at timestamptz not null default now(),
  primary key (player_id, played_on, sport)
);

create index attendance_sport_played_on_idx on public.attendance (sport, played_on);

alter table public.admin_users enable row level security;
alter table public.players enable row level security;
alter table public.attendance enable row level security;

create policy "Admins can view their own access"
  on public.admin_users for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Anyone can view players"
  on public.players for select
  to anon, authenticated
  using (true);

create policy "Admins can add players"
  on public.players for insert
  to authenticated
  with check (
    exists (
      select 1 from public.admin_users
      where user_id = (select auth.uid())
    )
  );

create policy "Anyone can view attendance"
  on public.attendance for select
  to anon, authenticated
  using (true);

create policy "Admins can remove attendance"
  on public.attendance for delete
  to authenticated
  using (
    exists (
      select 1 from public.admin_users
      where user_id = (select auth.uid())
    )
  );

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

create policy "Admins can record attendance"
  on public.attendance for insert
  to authenticated
  with check (
    exists (
      select 1 from public.admin_users
      where user_id = (select auth.uid())
    )
  );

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

grant select on public.players, public.attendance to anon, authenticated;
grant insert on public.players to authenticated;
grant insert, delete on public.attendance to authenticated;
grant update (player_id, played_on, sport) on public.attendance to authenticated;
grant select on public.admin_users to authenticated;

-- After creating your admin account in Supabase Authentication, run this once,
-- replacing the email with the address used to create that account:
-- insert into public.admin_users (user_id)
-- select id from auth.users where email = 'you@example.com';
