# Go live: what is ready, what is missing

Checked 2026-12-30 (evening) against `origin/dev`, `origin/staging` (live) and the
work branches. Nothing was released. Full release steps are in the release and
backups plan (`docs/operations/plans/`, on the owner's Mac).

## 1. On dev, not live yet (28 commits, database changes 243 to 250)

**People will notice**
- New creator Home, search, a bio-line screen, smoother scrolling
- Links with a picture and description
- An Instagram name belongs to whoever verifies it; new verify guide; change Instagram any time
- Better setup screens; stars for filling in the profile

**Team will notice**
- Broadcasts with posters, groups and preview
- Admin: whether a phone can be reached, which app build it runs, hand-collected Pro money in revenue
- A security update to the website

**Goes out switched off:** short signup, cards when the app opens, page designs (hidden).

## 2. Built, not on dev yet

| Work | State | Branch |
|---|---|---|
| Gradual app updates, backup job | Ready. Goes first | `feat/release-safety` |
| Paid Pro switched off by a late failed payment; Pro refunds; Verified only when approved | Committed | `fix/open-decisions` |
| Every-minute check and error cards | Committed | `feat/alerting` |
| Daily jobs and morning service summary | Committed | `feat/daily-jobs` |
| Instagram link re-check | Committed, switched off | `feat/instagram-recheck` |
| Paste button finds a copied image | One small fix | `feat/chat-instant` |
| Change the Home banner and search questions from admin | **Unfinished** | `feat/admin-controls` |
| New public page designs | **Unfinished**, not type-checked or tested | `feat/page-designs` |

## 3. Will people be told about new things?

**Not by itself.** There is no automatic "you have a new design" message.
There are two ways to tell them, both sent by the team from the admin page:

- **App cards** (arrives with this release, off until switched on): a pop-up when
  the app opens. You write it, pick who sees it and how often.
- **Broadcasts:** a pop-up, a notification, or both.

A "get your new design" message must wait until page designs are finished. The
design link in cards still opens the old Profile design screen.

## 4. What the admin page can do to an account

| Action | Today |
|---|---|
| Approve or reject a brand or creator who is waiting | Yes |
| Edit name, phone, email, location; mark as test; delete | Yes |
| Give Pro, record payments | Yes |
| **Suspend or block an account, and undo it** | **No. Not built** |
| **Remove "Verified" from a creator or brand** | **No. A decision cannot be reversed on screen** |
| **Move a brand back to waiting** | **No. Not built** |

## 5. Order

1. Backup of the live database (needs the owner).
2. Release A, safety: security update, gradual app updates, backup job.
3. Release B, everything on dev.
4. Switch things on one at a time.
5. Then the branches in section 2, and suspend / unverify.

Release about 5 AM IST. Every push and every live step needs the owner's yes.

## 6. Needed from the owner

- A backup: Supabase paid plan (from $25 a month), which the plan advises before Release B.
  If the Supabase account is going to move, decide that first.
- A phone check on the Android Preview app, with short signup and cards off.
- A yes before each release.
