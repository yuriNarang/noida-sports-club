# Noida Sports Club leaderboard

A mobile-first monthly leaderboard for the club. Players and attendance are
stored in Supabase; only an account explicitly added to `admin_users` can manage
the roster or record and correct attendance.

## Set up Supabase

1. Create a Supabase project and copy its project URL and publishable key.
2. In the project’s SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql).
3. In Supabase Authentication, create an email/password user for the club admin.
   There is no public sign-up form.
4. Run the final `insert` statement in `supabase/schema.sql`, replacing the
   example email with the admin account’s email. Only that account can manage
   players and attendance.
5. Copy `.env.example` to `.env.local` and add the project URL and publishable
   key. The publishable key is intended for browser use; row-level security in
   the SQL schema protects write access.

```sh
npm install
npm run dev
```

## Rules

- There is no roster-size or daily-attendance cap.
- Players are shared across badminton and pickleball, but each sport has its
  own attendance and monthly leaderboard. A player can be recorded once per
  sport per date.
- Admins can edit a check-in’s player, sport, and date from the attendance
  history.
- Admins can record attendance for today or any earlier date.
- To qualify for a free game, a player must check in on at least 11 separate
  days in that sport during the month. The top qualified scorer(s) win a free
  game in that sport the following month.
- The previous month’s winner(s) for the selected sport are shown on its board.
- The admin-only Past winners view lists qualified winners for completed
  months, separately for badminton and pickleball. A player needs at least 11
  play days that month; ties are shown.
- Monthly totals reset automatically because each leaderboard is calculated
  from attendance dates; attendance history is retained.
- The yearly leaderboard shows the top check-in scorer(s) and the unique
  participants for each sport in the current calendar year.

If you already ran an earlier version of the schema, run
[`supabase/remove-limits.sql`](./supabase/remove-limits.sql) in the SQL Editor
to remove the deployed database limits.

If you already have the original attendance table, also run
[`supabase/split-sports.sql`](./supabase/split-sports.sql) in the SQL Editor.
Existing attendance is assigned to badminton; new attendance is recorded per
sport.

To enable attendance editing on an existing project, also run
[`supabase/enable-checkin-edits.sql`](./supabase/enable-checkin-edits.sql).

Build the static site with `npm run build`. Never put a Supabase service-role
key in this site.

## Deploy to GitHub Pages

1. Create a public GitHub repository for this project. Public repositories can
   use GitHub Pages on the free plan.
2. In the repository, add Actions secrets named `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` with the Supabase project URL and publishable key.
   The key is intended for browser use; never use a service-role key.
3. Cloudflare Web Analytics is configured in `index.html`. The beacon token is
   public site configuration, not an account credential; visitor reports are
   available in your Cloudflare dashboard after deployment.
4. In **Settings → Pages**, select **GitHub Actions** as the build and deploy
   source.
5. Push the project to the `main` branch. The workflow deploys the built site
   and handles the project-repository URL path automatically.
