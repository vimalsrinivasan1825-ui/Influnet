# Release log

One entry per release to staging, newest first. How to release and go back:
[RUNBOOK.md](RUNBOOK.md#releasing-to-staging-with-a-way-back).

## Next

## 2027-01-02, third: `d9d7b554` (PR 149)

Way back: tag `before-2027-01-02-c`, image `influnet-web:f9eefcd4`, app update groups `194b38f7` and `94bc24bb`.
Watched for 30 minutes: healthy, no errors.

- **Creators suggested to a business.** Home asks what it can pay one creator, then shows at most six who fit, in a row to
  swipe with an X on each, in the app and on the website. Only creators with a proven Instagram, a photo and a price in that
  range, whose topics suit the industry. The six stay for a week; X or a request brings somebody else, 18 new people a week at
  most. One creator is in about three businesses' lists at a time, and the more lists, the further down.
  For a business with a project it stands on Home under the four boxes, above the money. It is on Requests too. Every
  business sees it, verified or not, except a rejected one.
- **Approving a project step could leave a white screen on an iPhone,** and the approval was lost. The "Yes, approve" card was
  a window of its own, and the step's page closed while that window was still fading. The card, the announcements and the
  guides are now drawn inside the app (`components/ui/overlay.tsx`). Found by reading the code; not yet seen fixed on a phone.
- **Migration:** 309, only adds two private tables and the function that chooses.

## 2027-01-02, second: `f9eefcd4` (PR 148)

Way back: tag `before-2027-01-02-b`, image `influnet-web:642a2e7d`, app update groups `a86d325c` and `ec124330`.
Watched for 30 minutes: healthy, no errors.

- **No more white screens.** On a busy start the animation library could leave a section invisible until the app was
  restarted: Home under the moving slides, lists, and steps of the sign-up. Content now fades in with the phone's own
  animation (`Enter`, `Appear`). The screen after "Create account" shows its question within a second.
- **Switching accounts from a notification** no longer stops on a white screen. It went through four screens in a moment;
  now the tabs are rebuilt in place under "Switching account…", and two quick taps take turns. A switch that fails leaves you in the account you were in, not on Welcome.
- **Small buttons answer at once:** save a campaign, pin a chat, tick a reminder, unblock, restore a project, change or
  delete in an own project, delete past work. The server follows; if it refuses, the screen goes back and says so.
- **"You can start today" is a checklist** for a business, in the app and on the website: account, creator, first request,
  a yes. It ticks itself off, and the first request lands with a small burst. It stays until the first project.
- **Finding a creator who has not verified Instagram yet** now says so, instead of "No creator found".
- **A business with no request yet is reminded** every second day, 10 times at most, outside the reminder trial. Before, no
  business got any, because the trial's people are all creators.
- **Migration 308:** a dev-only switch so test accounts can be found by everyone. Live gets no row, so nothing changes there.
- **18% GST is added to Pro.** ₹999 becomes ₹1,178.82 when somebody pays, online or through the team, and every screen says
  "₹999 + 18% GST". A request or payment opened before this keeps ₹999. Prices in the console are before GST.
- **A creator can show an email on their page.** Off for everyone until they say yes: a question once on Home in the app, a
  switch on Profile and in website Settings. Anyone who opens the page then sees it, with no limit and no account.
- **Console, Analytics:** creators by state (tap a state for its list, or download it), and how many creators still have
  their link on Instagram. The link count stays empty until link checks are switched on.
- **"How Influnet works" has a fixed place.** In the app's side menu for everyone, on Home for every business, and as a new
  page in the website menu. Before, a business with any request or project never saw it, and the website had none.
- **Migration:** 307, only adds. The server before this one works with it, and charges the GST too.
- **Money reports count what was paid,** so they now include the GST.

## 2027-01-02: `642a2e7d` (PR 147)


- **A business hears that it can start before it is verified.** A card on Home with three steps, new words on the
  verification card and message, and a reminder ("Send a first request"). Only campaigns wait, as before. Found on live:
  18 of 23 waiting businesses never searched, and the other 5 searched 12 times and found nobody.
- **Invite a creator who is not here.** A search that finds nobody offers a link, `influnet.io/join/<code>`. When the owner
  of that Instagram name proves it, both sides are told and get 10 stars.
- **A business keeps the creator it came for.** "Work with me" on a phone opens the app on that creator, or the store.
  An Android install carries the name; an iPhone copies the link and the app asks "Which creator brought you here?".
  After signup, and on Home until the first request, it says "Send your request to <name>". Found on live: 39 businesses,
  one had ever sent a request, two had ever opened a creator.
- **Business signup is two steps shorter.** No address, budget, GST or website; the business check asks for those.
- **How it works** is rewritten for both sides, and opens by itself for a business: at first, then every 3 days, 6 times
  at most, until its first request.
- **The strip at the bottom of a phone visit** shows every visit, and now reaches the store (it never had the addresses).
- **A waiting request is reminded about to every creator,** not only the people in the reminder trial. Up to 3 times, 2
  days apart. Every phone alert keeps whether it arrived.
- **Lighter admin:** Users loads one page of 50, repeated access checks are shared, and low database memory raises an alert.
- **Migrations:** 303 to 306, only add. The server before this one works with them.
- **Checked:** type checks, 2,005 unit tests, the migrations on a local database, `verify-303-brand-invites.mjs` and
  `verify-306-brand-source.mjs` on dev, and the new app screens drawn in a phone-sized browser.
- **Not checked:** a real phone, above all a fresh install from Google Play and from the App Store.
- **Way back:** tag `before-2027-01-02` (website `689676ab`).

## 2027-01-01, sixth: `689676ab` (PR 146)

- **Inzu is in every reminder:** a picture that fits, and some of the lines. Android shows the picture, an iPhone
  the text only. His switch under App cards & signup takes both away.
- **Every account signed in on a phone gets its notifications there,** with the account's name in front. Each joins
  the first time it is opened in the updated app. A tap opens that account.
- **Reminders a little more often:** after 1 hour away when somebody is waiting (was 3), and the second of a day also
  to people who were here. A broadcast before 6 AM no longer uses up the day. Who gets them did not change: the
  people chosen by name, and test accounts.
- **News about the Influnet collab** records whether it arrived.
- **Migration:** 302. The server before this one works with it.
- **Checked:** type checks, 1,975 unit tests, the migration and its tests on a local database. On live: health, the
  pictures, and phones registering after the release.
- **Not checked:** a real phone: the picture, and a tap that changes account.
- **Way back:** tag `before-2027-01-01-6`; for the app, roll back groups `e4a4ff66-fc1a-4246-b31e-01280041eda9`
  (Android) and `2b51ffe3-ff7e-4438-8bd6-e3eca9d25d05` (iPhone 1.0.3).

## 2027-01-01, fifth: `2031c575` (PR 145)

- **The office location is saved from the Android app.** The app looked for it while the page was still open and said
  "try again". Now it waits until the person is back and looks up to 3 times; a slow exact place falls back to the
  rough one after 12 seconds.
- **Console, "Ask for what is missing":** sends nothing when our own daily email limit would hold the emails back.
- **Migration:** none.
- **Checked:** type checks, 1,972 unit tests, the location page in a phone-sized browser, phone sign-in and keyboard
  checks (the sign-in parts one at a time: all at once they overload a local server and time out). On live: health,
  the phone sign-in page, the pin page, and the new code inside both downloaded app updates.
- **Not checked:** a real phone, and a real location saved on live.
- **Way back:** tag `before-2027-01-01-5`; for the app, roll back groups `c995298c-4f36-4eac-bf61-106bdfaf05a1`
  (Android) and `f491ba04-a810-4aec-a768-34f19ddf679a` (iPhone 1.0.3).

## 2027-01-01, fourth: `9ea7e805` (PR 144)

- **A business can get verified.** In the app and on the website it sends one registration paper, or any two of: GST
  number, website or social page, office location, photo of the shop, confirmed company email. We promise an answer
  in 2 working days.
- **New in the console, Approvals:** "Businesses to check" (open the papers, approve, ask for one fix, reject) and
  "Businesses not finished" (ask for what is missing). How it works: [ADMIN_CRM.md](ADMIN_CRM.md), "Checking a business".
- **Papers are private:** no login can read them; the team opens one for a minute and the opening is logged.
- **Migration:** 301, only adds. The server before this one works with it.
- **Checked:** type checks, 1,962 unit tests, 58 end-to-end checks on a local database and again on dev, phone sign-in
  and keyboard checks. On live: health, signed-out calls refused, the phone page, the pin page, Approvals, and the
  preview of "Ask for what is missing" (22 to ask, 4 test accounts left out), cancelled before sending.
- **Not checked:** a real phone, and a real upload on live.
- **Emails:** our own limit (Emails, "Everyone, per day", 80) was already passed by sign-up emails alone, 210 in 24
  hours. Until it is raised the emails to businesses are held back. Resend itself took 190 on 31 December and
  refused none, so the "100 a day" in Service costs may be wrong.
- **Pop-up cards are off on live,** so the new app card does not show; the one on Home, Campaigns and Requests does.
- **Way back:** tag `before-2027-01-01-4`; for the app, roll back groups `1e0f070f-a284-4a9d-a440-fc7d55b0b50e`
  (Android) and `1f7e8a41-a0cb-42dd-854f-b2b32b192f7c` (iPhone 1.0.3).

## 2027-01-01, third: `f2c3f7b6` (PR 143)

- **The first collab runs by itself.** Pro starts as soon as the reel is right, the view goal is only a challenge,
  and every reel is looked at daily: missing for 2 days means the free Pro ends, back means it returns. Paid days
  are never touched. How it works: [ADMIN_CRM.md](ADMIN_CRM.md), "The first collab runs by itself".
- **New in the console, First collab & nudges:** write to one creator or several in their Support chat; the
  months of free Pro and the days to put a reel back.
- **New in the app:** a page design for each of 18 topics, given once a creator is verified and filled in.
- **Migrations:** 299 (page designs), 300 (first collab). The server before this one works with both.
- **Checked:** type checks, 1,948 unit tests, 88 end-to-end checks on a local database, the whole collab tapped
  through at phone size, phone sign-in and keyboard checks. On live, the first run read both reels: one creator
  got Pro, one was told that the tags are missing. All four people who had asked for a call were answered.
- **Not checked:** a real phone. Emails: the 100 a day of the free Resend plan were used up that day.
- **Still to do by hand:** the owner's row in `page_design_all_topics` on live (needs a working
  `SUPABASE_ACCESS_TOKEN`; the one in use answers 401).
- **Way back:** First collab goes to → Off stops it. For the code, tag `before-2027-01-01-3`; for the app, roll
  back groups `1e0f070f-a284-4a9d-a440-fc7d55b0b50e` (Android) and `1f7e8a41-a0cb-42dd-854f-b2b32b192f7c`
  (iPhone 1.0.3).

## 2027-01-01, second: `1df25b75` (PR 142)

- **New in the console:** Reminders → "Real people who get them, of every 100", and "Choose" under **Who gets what**.
- **Switched on at 8:15 AM IST, the owner's word:** daily reminders, Good morning included, for 18 chosen real
  people (5%). The share is 0, so nobody else gets one. 25 messages on, 11 off, reminder emails off.
- **Migrations:** 297 (the share), 298 (chosen people).
- **Checked:** type checks, 1,931 unit tests, both migrations on an empty database; on live, a dry run of the next
  day: the 18 get one and nobody else.
- **Way back:** Reminders → "Stop everything". For the code, tag `before-2027-01-01-2`, but **set the main switch to
  test accounts first**: the older server ignores the share and would send to everyone.

## 2027-01-01: `38088c49` (PR 140, then PR 141)

- **New in the app:** Inzu, the mascot, on login, sign-up and Home. He appeared by himself at 12:00 AM IST;
  the preview app shows him without waiting. Phones on older code get the "Update ready" bar.
- **On/off:** Admin → App cards & signup → **Inzu** (super admin), also in Vendors. No row means on. Off brings
  back the earlier opening card.
- **New in the console:** "Send it even at night" on a broadcast. Without it, announcements still wait for 9 AM.
- **Migration:** 296 (the switch's name).
- **What went wrong:** the website build of PR 140 failed: a unit test imported a phone file, and the build
  server has no phone packages. PR Checks do not see this; only the container build does. The website stayed on
  `539a5493` until PR 141. **Wait for "Deploy Dev" to be green before merging to staging.**
- **Notification:** "Happy New Year! 🎉 Meet Inzu" went to 147 people with the app at 12:05 AM, five minutes late
  because of the failed build.
- **Checked:** type checks, 1,926 unit tests, the screens in a phone-sized browser.
- **Not checked:** a real phone.
- **Way back:** switch Inzu off. For the code, tag `before-2027-01-01`; for the app, roll back groups
  `735627bf-e2ae-4e58-9dbb-8c493d23b2db` (Android) and `a137a582-fda6-43f9-ab72-31fe493b74e8` (iPhone 1.0.3).

## 2026-12-31, sixth: `539a5493` (PR 139)

- **New:** the Plan screen of the Play Store app shows the Pro price and the year offer. The App Store
  app shows neither, on purpose. "Pay now" stays hidden in both.
- **Switched on earlier the same evening:** the Pro year offer on live (21:51 IST, the owner's word).
- **No new migrations.**
- **Not checked:** the screen on a real Android phone. No online Pro payment has succeeded on live yet.
- **Way back:** switch the offer off in Premium subscribers. For the code, tag `before-2026-12-31-7`; for
  the app, roll back groups `735627bf-e2ae-4e58-9dbb-8c493d23b2db` (Android) and
  `a137a582-fda6-43f9-ab72-31fe493b74e8` (iPhone 1.0.3).

## 2026-12-31, fifth: `e8f88960` (PR 138, with all of PR 137)

- **New in the app:** the sign-up step for notifications shows an example, and "Not now" asks once more;
  "How it works"; clearer wording about what Influnet does; the new verified moment.
- **New in the console:** the owner's private login (nobody has it on live until one is chosen), account
  controls, Reminders, scheduled jobs, service summary, watchdog, First collab screens that can be edited,
  automatic support answers, how people answer the notifications question. Somebody with an app account
  can be on the team with the same email.
- **Arrive off:** Claude access, the Pro year offer, the scheduled jobs, reminder emails, quiet iPhone notifications.
- **Reminders:** live was on for everyone. Set to test accounts just before the merge, so nobody real gets
  the new rhythm (their own morning, a second one if ignored) until the owner says so.
- **Migrations:** 23 (251, 252, 257, 264 to 269, 272, 273, 275, 280, 281, 285 to 287, 290 to 295).
- **What went wrong:** 292 stopped on a temporary function 287 had left in the same session. It undid
  itself, and two reruns of the job finished 292 to 295. For about 15 minutes phones could have the new
  app with the old website. 292 and 293 now drop the function first, and a unit test looks for this.
- **Checked:** 1,917 unit tests, the private login on dev, the phone journeys and 54 keyboard fields,
  the main pages on live.
- **Not checked:** the new sign-up step on a real phone, quiet notifications on a real iPhone.
- **Way back:** tag `before-2026-12-31-5` (website `fc739db0`). The migrations can stay. For the app, roll back
  groups `bcf88399-ca1e-4198-a6f7-8748c3f01c06` (Android) and `7a7dfc2a-733d-46c4-8bc3-f7cebf27729e` (iPhone 1.0.3).

## 2026-12-31, fourth: `fc739db0` (PR 136)

- **New in the app:** notifications are asked for inside sign-up, for creators and brands; brands are
  asked at every opening too. A new account's phone is registered as soon as its profile exists.
  "Have the team contact me" on the First collab is hidden while its switch is off.
- **New in the console, First collab & nudges:** a side panel per creator (language, city, phone, email,
  Call, WhatsApp, Instagram, Email, what came of it, a day to call back, notes); creators can be given to
  a team member and show in that person's to-do; email to one creator or up to 30. A team member needs
  the section at manage. The contact switch is off; only a super admin can turn it on.
- **Migrations:** 270 and 271. Two new tables, one setting, one more call purpose; no data removed. 271
  corrects 270, whose report named a column that does not exist. Found on dev, before the merge.
- **Released from** `release/2026-12-31-4`: migrations 264 to 269 and the work around them stay on dev.
- **Checked:** unit tests; the page and panel with made-up data at two sizes; the app screens with the
  switch on, off and on an older server; the report on dev with real data; smoke tests; 30-minute watch,
  180 checks, none failed, no errors in the server's log.
- **Not checked:** the section on live while signed in, a real phone, an email being sent.
- **iPhones on 1.0.2** do not get this until they update from the App Store.
- **Way back:** tag `before-2026-12-31-4` (website `3ee5df5f`). The migrations can stay. For the app, roll
  back groups `9442b07d-b43a-4160-b77f-0453e09c701a` (Android) and
  `0f656dcd-ca3f-4d46-9a76-a6ae206e92ae` (iPhone 1.0.3).

## 2026-12-31, third: `3ee5df5f` (PR 134), and an update for iPhone 1.0.2

- **New in the app:** App Store iPhones below 1.0.3 see "Update Influnet" at each opening, first of the
  pop-ups, with a button to the App Store. No other phone sees it.
- **New in the console:** broadcasts can go to "iPhones older than 1.0.3".
- **Published by hand after the merge:** the update job with `iphone_version=1.0.2`, group
  `b52d7607-d135-4a38-b2df-0592a73d6dc6`. Those iPhones had been on the code of 2026-12-29 and now have
  this release too. Later releases skip them again unless the job is run for them.
- **Released from** `release/2026-12-31-3`, so newer work on dev was left out. No migrations.
- **Checked:** unit tests; the card on dev in a browser posing as iPhone 1.0.2 and 1.0.3; all three live
  updates downloaded whole and pointing at the live server.
- **Not checked:** a real iPhone on 1.0.2. No notification was sent.
- **Way back:** tag `before-2026-12-31-3` (website `1cb28168`, which still has the memory leak: use image `6027270e`
  instead). For the app, the groups of PR 132 below; for
  iPhone 1.0.2, republish the group that holds update `01a2c080-70d3-7f0f-9f8b-eb3448a4547b`.

## 2026-12-31, memory fix: `6027270e` (PR 133)

- **Fixed:** the live server slowly filled its memory and crashed twice on 2026-12-30. Every signed-in
  request left a timer behind that kept the request in memory. `tests/unit/server-memory.test.ts` guards it.
- **Also:** the shared chat client no longer keeps every conversation it reads, and a failed chat lookup
  logs one short line instead of the whole error.
- **Released from** `fix/server-memory`, only this fix. No migrations, no app update.
- **Checked:** unit tests; the built server with 4,000 signed-in requests (197 MB before, 57 MB after);
  smoke tests on dev and live; 30-minute watch, 180 checks, none failed.
- **Not checked yet:** memory on live after a full day. The old code crashed after about 15,000 requests.
- **Way back:** tag `before-2026-12-31-memory-fix` (website `1cb28168`). It brings the leak back.

## 2026-12-31, second: `1cb28168` (PR 132)

- **New in the app:** creators are asked to turn on notifications each time they open it until they are
  on, and right after they verify their Instagram. The card goes before the daily star. After a no, it
  opens the phone's Settings, and coming back registers the phone.
- **New in the console:** Link checks starts with a creator search; one creator can be checked while
  the checks are off, and the answer is only written down.
- **Missing link:** an email goes out when no phone could be reached. The checks are still off on live.
- **Migration:** 263. Replaces one function, adds two; no data changes.
- **Checked:** unit tests; the card on dev in a browser at two phone sizes, with the phone's answer
  faked (never asked, refused, allowed); the live update downloaded whole for iPhone 1.0.3 and Android
  1.0.2, with the card in it; live site watched for 25 minutes after the release, 165 checks, none failed.
- **Not checked:** the phone's own question and its Settings on a real phone; the email being sent.
- **iPhones on 1.0.2** do not get this until they update from the App Store.
- **Way back:** tag `before-2026-12-31-2` (website `9f35a0fa`). For the app, roll back groups
  `3febcd26-9e77-45da-a6dd-7afeddd295e5` (Android) and `62be3c1e-511a-45cf-8d0d-6ad5a273c5a1` (iPhone).

## 2026-12-31: `9f35a0fa` (PR 131)

- **New:** Threads accounts, with LinkedIn "coming soon"; reading a social account again waits 24
  hours; new Home search and bigger social cards; the Rate Influnet card, also in the side menu;
  links with a picture; an Instagram name belongs to whoever verifies it; admin console: broadcasts
  in groups with pictures, app builds per phone, link checks, revenue fix. Next.js 16.5.3.
- **Shipped but off on live:** account first and Instagram after, cards when the app opens, page
  designs, the rule that the Influnet link must stay on Instagram.
- **Migrations:** 243 to 250, 253, 255, 258 to 262. All add; none removes data.
- **Before merging:** three open CodeQL comments blocked the merge. They were fixed (`fc0b841f`), not
  dismissed. The other alerts are in docs, scripts and tests, or needed by Cloudinary.
- **Checked:** smoke tests; 30-minute watch (health, login, settings), 135 checks, none failed; the four switches read as off; welcome, sign-up and login
  opened at phone size. The update was downloaded the way a new App Store iPhone (1.0.3) and a new Play
  Android (1.0.2) ask for it: every file arrived whole and it points at the live servers.
- **Not checked:** a real phone, signed-in screens on live (they were opened on dev), a full Threads
  verification, dark mode. `phone-app-flow.mjs` and `phone-app-keyboard.mjs` need a local server and
  were not run; the main app screens were opened on dev as a creator and a brand instead.
- **iPhones on 1.0.2** get no more updates until they update from the App Store.
- **Way back:** tag `before-2026-12-31` (website `c124bd7e`). For the app, roll back groups
  `ddb7e457-59d7-4195-9649-32d4611edb6c` (Android) and `5a7131fc-1991-41cc-9d47-7b0b41b4c24a`
  (iPhone); the ones before were `3f389d7d-6824-4707-841e-eca269bdfc81` and
  `6ead3b81-7bd3-4f7c-8d5d-3116d91316d1`.
- **Known:** the server's start-up note says "Stream Chat disabled". It looks for a build-time name;
  the chat keys are set.

## 2026-12-30: app update for iPhone 1.0.3, published by hand

- **Fixed:** iPhones on App Store 1.0.3 (live since 2026-12-28) received no app updates. The 1.0.3
  build came from a branch, while `app.json` still said 1.0.2, so every update was labelled 1.0.2.
- **Published:** the app code of `c124bd7e` (PR 130), labelled iPhone 1.0.3, group
  `6ead3b81-7bd3-4f7c-8d5d-3116d91316d1`. Android and iPhone 1.0.2 were not touched.
- **Lasting fix:** `ios.version` in `app.json` is 1.0.3 and Android stays on 1.0.2. It counts from the
  next release to staging. From then on, iPhones on 1.0.2 must update from the App Store.
- **Checked:** the update server gives 1.0.3 iPhones this update, and the bundle points at the same
  servers as the previous one. Not checked: opening it on an iPhone.
- **Way back:** roll back that group; those iPhones return to the code in their App Store build.

## 2026-12-29: `c124bd7e` (PR 130)

- **Changed:** activity email waits 10 minutes and is dropped if seen; sign-in, welcome and
  payment mail go at once. Per-person and app-wide limits, and an Activity tab in Admin → Emails.
- **Migrations:** `242_email_fallback_caps.sql`.
- **Checked:** smoke tests, 30-minute watch (health, login, admin emails), 90 checks, none failed.
  The sender was run end to end locally against a fake database. Not checked: the new admin page
  signed in, a real delayed email, and the phone website tests (no working local database key).
- **Way back:** tag `before-2026-12-29-6` (website `5e57783b`). Setting the wait to 0 in Admin →
  Emails sends activity mail at once again without a rollback.

## 2026-12-29: `5e57783b` (PR 129)

- **New:** in the admin console, a person opens in a floating card; Approvals is card based with bulk
  approve and verify; what is waiting shows on Overview and in the top bar; heavy lists are shared
  for 30 seconds and not resent when unchanged. Website only.
- **Migrations:** none.
- **Checked:** 30-minute watch, 30 checks, none failed; no admin or crash lines in the server log.
  The signed-in screens were not opened on staging.
- **Way back:** tag `before-2026-12-29-5` (website `59015686`).

## 2026-12-29: `59015686` (PR 128)

- **New:** the admin console has a new sidebar and top bar, Light and Dark, one card and table
  style, and a fuller Overview. Website only.
- **Migrations:** none.
- **Deploy:** the first run failed in `npm ci` (an npm cache error on the builder); a rerun passed.
- **Checked:** 30-minute watch (health, login, admin, phone login), 30 checks, none failed. The
  server log shows chat unread counts failing for one account that does not exist in Stream; this
  release does not touch that code. The signed-in admin pages were not opened on staging.
- **Way back:** tag `before-2026-12-29-4` (website `cfd59747`).

## 2026-12-29: `cfd59747` (PR 127)

- **Fixed:** a failed signup now shows why, in a card above "Create account", with what to try and a
  Sign in link. Before, the message was hidden inside the scrolled form. App only.
- **Migrations:** none.
- **Way back:** tag `before-2026-12-29-3` (website `f3249e48`). For the app, roll back group
  `3f389d7d-6824-4707-841e-eca269bdfc81`; the one before was
  `7d5f5bfe-3f0c-41b3-b342-54fa3cb58867`.

## 2026-12-29: `f3249e48` (PR 126)

- **Fixed:** the "New here?" tip no longer covers the field being typed in.
- **Checked:** 30-minute watch, 249 checks, none failed.
- **Way back:** tag `before-2026-12-29-2` (website `de39148b`, app group
  `dd4404c6-e379-4f70-9587-3a663c49df62`).

## 2026-12-29: `de39148b` (PR 125)

- **Fixed:** iPhone (HEIC) payment screenshots upload. On the phone website, the field
  being typed in stays in sight and Sign in works while the keyboard is open. Nobody is
  left with a login and no account.
- **New:** the `phone_website` switch. The #NoDMOnlyInflunet landing changes.
- **Migrations:** 239, 240, 241.
- **Way back:** tag `before-2026-12-29` (website `dca577c0`), or `phone_website` off for
  the phone website only. For the app, roll back group
  `dd4404c6-e379-4f70-9587-3a663c49df62`; the one before was
  `b1f5a3aa-d4be-4498-87bb-515d2e5136a0`.
