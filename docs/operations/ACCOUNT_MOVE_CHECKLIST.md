# Moving Supabase and GitHub to another account

Added 2026-12-30. Nothing has been moved. Both can be moved cleanly if the steps
below are done. A Supabase transfer has no undo.

## When to do it, and when to release

**2 AM to 7 AM IST is the quiet time.** Start about **5 AM**: still quiet, and
there are a few hours to fix a problem before people arrive around 8. Busiest is
late morning, then about 8 PM. Checked on 2026-12-30 from 30 days of live
activity; the app is still small and this includes the team's own testing, so
check again as real users arrive.

## Easier first choice for Supabase

If you only need the other account to be in charge, invite it as a second
**Owner** of the Supabase organisation. Nothing moves and nothing can break.
Invites last 24 hours.

## Before either move

- [ ] Decide the new account for each. Do them on different days, not during a release.
- [ ] Take a backup of the live and dev databases.
- [ ] Keep a safe copy of every secret used by GitHub. GitHub never shows them again.

## Supabase (both projects, free plan)

- [ ] The receiving account has **no other active free project**. Free allows two, and dev and live need both.
- [ ] You are **Owner** of the current organisation.
- [ ] Invite the same login you use now into the new organisation (Developer is enough).
- [ ] In each project, disconnect the GitHub connection if there is one.
- [ ] Remove anyone who has access to only one project.
- [ ] No overdue invoice, and no usage restriction on the current account.
- [ ] Transfer dev first, check the app, then live.

**Stays the same:** project address, API keys, database and its password,
users and sign-ins, files, server functions and their secrets, timers. The
website and app need no change, and there is no downtime between two free plans.

**Check after:**
- [ ] Sign in on the website and the app; open a chat and a picture.
- [ ] Sign-in settings and email templates look as before (the guide does not say).
- [ ] The access token used by deploys (`SUPABASE_ACCESS_TOKEN`, in GitHub and on
      this Mac) still works. If the old account is removed, make a new one.

## GitHub (the repository)

- [ ] The new account has no repository with the same name.
- [ ] Start the transfer in the repository settings. A personal account must accept
      the email **within one day**, or it expires.

**Moves with it:** code and history, issues, pull requests, secrets, webhooks,
deploy keys. Old links and `git push` redirect. Never create a new repository
under the old name, or the redirect is lost.

**Check after (the guide does not promise these):**
- [ ] The three environments (dev, staging, production) with their secrets and branch limits.
- [ ] The rule that stops direct pushes to `staging`.
- [ ] Apps and services connected to the repository (install them again if missing).
- [ ] Run one dev deploy and one app update. Azure signs in with a stored secret,
      so the move itself should not stop it. Check the landing page deploy too.
- [ ] Point the local copy at the new address: `git remote set-url origin <new address>`.
- [ ] Update the old owner name in the docs' `gh` commands.
- [ ] Decide public or private. The history holds an old password (see the sign-off plan, P0.d).

## Sources

- https://supabase.com/docs/guides/platform/project-transfer
- https://supabase.com/docs/guides/platform/access-control
- https://docs.github.com/en/repositories/creating-and-managing-repositories/transferring-a-repository
