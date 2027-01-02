# SQL flow tests

These run the real migrations against a throwaway Postgres and assert the
behaviour of the SECURITY DEFINER RPCs — the rules that can't be enforced from
the API layer alone (who may accept, who owns a project, what can't be created
twice).

`_harness.sql` stands in for the parts of Supabase the migrations expect:
the `auth` schema, `auth.uid()`, and the `authenticated` / `anon` /
`service_role` roles. Tests set `request.test.uid` to act as a given user.

## Run

```sh
docker run -d --name influnet-migtest -e POSTGRES_PASSWORD=postgres -p 55433:5432 postgres:15
until docker exec influnet-migtest pg_isready -U postgres; do sleep 2; done

docker cp supabase/tests/_harness.sql influnet-migtest:/tmp/
docker cp supabase/migrations influnet-migtest:/tmp/migrations
docker cp supabase/tests/deal_flow_test.sql influnet-migtest:/tmp/

docker exec influnet-migtest psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/_harness.sql
docker exec influnet-migtest bash -c 'cd /tmp/migrations && for f in $(ls *.sql | sort); do psql -U postgres -q -f "$f" >/dev/null 2>&1; done'
docker exec influnet-migtest psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/deal_flow_test.sql

docker rm -f influnet-migtest
```

Migrations that touch `storage.buckets` fail under this harness (that schema is
managed by Supabase and isn't stubbed). That's expected and unrelated to the
flow logic under test.

## Files

- `proposal_flow_test.sql` — request → accept → negotiate → propose terms →
  bilateral acceptance, plus the decline/renegotiate loop and access control.
  Its central assertion is that `campaign_projects` stays EMPTY until the other
  side accepts: a proposal lives in `project_proposals`, attached to the
  conversation, and only acceptance creates a project.
  (Supersedes the old `deal_flow_test.sql`, removed with migration 071 which
  dropped the `create_project_from_collab` RPC it exercised.)

- `admin_security_test.sql` — privilege-escalation regression suite for migration
  070. Needs Supabase's default grants replicated before it runs:

  ```sh
  docker exec influnet-migtest psql -U postgres -q -c "
  GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
  REVOKE SELECT ON public.profiles FROM authenticated;
  GRANT SELECT (id, role, name, location, created_at, updated_at) ON public.profiles TO authenticated;
  REVOKE UPDATE ON public.profiles FROM authenticated;
  GRANT UPDATE (name, location, phone, updated_at) ON public.profiles TO authenticated;"
  ```

  Without those grants the harness is *more* restrictive than production and the
  tests pass vacuously.

- `admin_team_roles_test.sql` — migration 176, the admin team (super admin →
  admin → staff). An admin creates staff but never another admin, a grant never
  exceeds the creator's own access or reveals a field hidden from them,
  narrowing an admin clamps their staff, and a disabled member fails
  `is_admin()`. To mirror Supabase, set default privileges *before* applying
  the migrations (`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES
  TO anon, authenticated`) — a blanket `GRANT ... ON ALL TABLES` afterwards would
  re-open `admin_members`, which the migration deliberately revokes.

- `cancellation_test.sql` — migration 072. Cancelling a project is a state
  change, never a delete: the row, its payment ledger and its timeline survive,
  both sides must agree, and a cancelled project is frozen against further edits.

- `stage_payment_preview_test.sql` — migrations 220 to 222: chat previews, the
  clean-up of old rows, one paid payment per stage, and stage moves that skip
  sign-off.

- `consent_integrity_test.sql` — migrations 081 and 082, plus the public-ratings
  RPC from 080. The rules being tested (both sides sign off a stage, both sides
  confirm completion, terms only move through an accepted change request) used to
  live only in the API route, so they applied only to callers who chose to use
  it — RLS authorises the row, not the columns or the values, and both apps ship
  the anon key. This suite drives the table directly, the way a PATCH to
  PostgREST would, and asserts **both** halves: eleven forgeries are refused, and
  twelve legitimate flows still go through. The second half is the one that
  matters — a rule that blocks honest users is worse than the hole it closed.

  **Run this suite on a fresh database, or first.** `proposal_flow_test.sql`
  asserts a *global* `count(*) = 0` on `campaign_projects`, so any suite that
  leaves rows behind will fail it. Nothing is wrong when that happens; the order
  is.

- `influencer_verification_test.sql` — migration 083. The mirror of the admin
  suite for `influencer_profiles`: before 083 that table kept Supabase's stock
  table-wide UPDATE grant and its UPDATE policy had no WITH CHECK and no column
  restriction, so any creator could PATCH `is_verified` directly and forge the
  public "Verified creator" badge. Asserts both halves — the forgery is refused
  (and, crucially, a *stale/forged* legacy flag no longer produces a public
  badge, because `get_public_influencer` now reads the real pipeline's
  `profiles.verified_badge`), while a legitimately verified creator still gets
  it and ordinary self-edits still go through. Self-contained: it replicates the
  stock grants and re-applies the 083 lockdown itself, and its fixtures reset in
  place so it is safe to re-run.

- `level_up_test.sql` — migration 216, Level Up. Every way to earn a star, and
  the ways people would try to cheat: delete and re-add a work, reopen and
  decline a request, one brand sending six requests a day, 45 fast replies in a
  month, moving the request clock through the REST API, calling the functions
  directly. Also the switch, once-only celebrations and who on the team may
  remove a star. Runs in one transaction and rolls back; it needs the real
  `auth.uid()` (a database from `supabase db start`, not `_harness.sql`).

- `pro_year_offer_test.sql` and `pro_year_offer_race.sh` — migrations 280 and 281:
  the limit, one offer for each customer, 365 days on every way of paying, and what
  the reports count. The race script opens many checkouts at the same moment for a few
  places. It commits, so only ever run it against a throwaway database.

- `accounts_on_a_phone_test.sql` — migration 302: a phone gets the notifications of every
  account signed in on it, signing out stops only that one, an older app still has one
  account per phone, and a broadcast at night leaves the day's reminder free.

- `admin_users_page_test.sql` — migration 304, the admin users list: each filter, the
  counts on the tabs, paging without gaps, hidden fields that cannot be searched, and
  who may call it. Runs in one transaction and rolls back.

- `personal_mornings_test.sql` — migration 292, reminders on each person's own day.
  The hour they first open Influnet (and the evening one), two reminders a day at most
  whoever asks, the held-back group the same, the timer looking again only in the
  second half of the day, and the older Instagram job that shares the daily place.
