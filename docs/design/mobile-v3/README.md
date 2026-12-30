# Mobile v3 — prototype

Every screen of the mobile app as it is today, for creators and businesses, laid out as flows you can tap through. **It is for looking and designing, not app code**: `apps/mobile` is the real app.

- `index.html` — the page that shows the screens. **Flows** lays one flow out side by side; **Walk through** is one phone you tap like the app.
- `screens/<id>.html` — one real app screen each, as plain HTML. This is what you edit.
- `app.css`, `art/` — the app's own styles and pictures, shared by all the screens.
- `flows.js` — the list of flows, written by the capture script.
- `pages.js`, `pages.css`, `pages-screen.js`, `screens/new-*.html`, `img/pages/` — **new ideas, not in the app yet**: the new public page and its templates, links, and business checks. They sit at the top of the list and each says why it is there. `node scripts/prototype-pages.mjs` (from the repo root) writes the screens; change the words there and the look in `pages.css`. The refresh below leaves them alone.
- `first-design.html`, `projects.html` — the hand-drawn designs that came before the app was built (Home, sign-up, Level Up, and the project directions). Kept for reference.

## Change something

- **Words, in the browser:** turn on **Edit words**, type on the phone, then **Save the file** and put it in `screens/`. Until then the change stays in your own browser.
- **Anything else:** edit `screens/<id>.html`. The page shows each screen's file name on the right. `data-go="<id>"` on an element is where a tap goes; `data-go="back"` goes back.
- **A new idea for a screen:** copy its file under a new name and add that name to `flows.js`, so the next refresh does not replace it.

## Refresh it from the app

After the app changes, this redraws every screen from the real one. It **overwrites** `screens/<id>.html`, `app.css` and `flows.js`.

```bash
node scripts/build-web-app.mjs
WEB_PHONE_APP=1 NOTIFY_EMAILS_ENABLED=false BROADCAST_DRY_RUN=true npm run dev -w apps/web -- -p 3210
node --env-file=apps/web/.env.local scripts/capture-prototype.mjs http://localhost:3210
```

Add ids at the end (`home,menu,chat`) to redo only those. The screens, the taps that reach them and the demo names are in `scripts/prototype-screens.mjs`. The capture never writes to the server, never runs a paid lookup, and replaces every person and brand with a made-up one, because this folder is published. When you add an account to it, add its names there too.

## Shared link (dev only)

**https://dev.influnet.io/v3/index.html** — published by `deploy-dev.yml`, which copies this folder into the dev image. Staging has no such step, so it never appears there. Add `#home`, `#p-shoot` or any other screen id to link straight to a screen.

On a phone it fills the screen like the real app: no frame, no fake status bar, and the phone's own keyboard. The phone's back gesture steps back a screen. The small tab on the right edge opens the screen list plus Creator/Business and Light/Dark. Use Add to Home Screen to lose the browser bars too.

## Run it

Serve it over HTTP. Opening `index.html` as `file://` will not load the images.

```bash
cd docs/design/mobile-v3 && python3 -m http.server 4600
# open http://localhost:4600
```

Or use the `mobile-v3-prototype` entry in `.claude/launch.json`.

The app itself is light only, so Light/Dark colours the page around the phone. Your choices, notes and word changes are kept in `localStorage` (`ifn-v3-*`).

# The first design

Everything below is about `first-design.html`, written before the app was built.

## Design rules (carry these into the app)

- **Colour split:** about 60% white, 30% ink, 10% accent. Accent is pink for creators and purple for business. Light is the default theme.
- **Font:** Plus Jakarta Sans only.
- **Imagery:** flat vector illustration plus glossy 3D objects, cut out on transparent. No photos of people, no generated faces.
- **Brand:** always the real `logo-mark.png`, the outlined wordmark and the Tecstellar credit.
- **Copy:** never "officially you" or "really you".

### Tokens

Defined at the top of `first-design.html` under `:root` and `[data-theme=dark]`. Map them to `apps/mobile/lib/theme.tsx`.

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#FFFFFF` | `#0B0B10` |
| `--surface` | `#F6F6F9` | `#15151D` |
| `--card` | `#FFFFFF` | `#17171F` |
| `--line` | `#EEEEF3` | `#24242E` |
| `--ink` / `--ink2` / `--ink3` | `#0C0C12` / `#5A5A6E` / `#9C9CB0` | `#F4F4F8` / `#A9A9BC` / `#6E6E84` |
| `--pink` (creator accent) | `#FF2E88` | same |
| `--purple` (business accent) | `#7B4DFF` | same |

Corners are generous: fields 18px, cards 22–30px, buttons fully round.

## Behaviours worth keeping

These are the decisions that are easy to lose when porting.

1. **Keyboard lift.** When a field is focused, the Continue button rides up above the keyboard, the illustration hides and the heading moves to the top. The app already has a measure-based `KeyboardAvoider` in `Screen`; reuse it, do not add offset constants.
2. **Phone and code entry.** The number field accepts digits only and formats as `98765 43210`. Focus opens a **numeric pad only**. The six code boxes are separate inputs: digits jump forward, delete goes back, a paste fills all six, auto-verify on the sixth digit. `000000` is the demo wrong-code case. Existing code: `components/phone-otp-step.tsx`.
3. **Instagram is mandatory.** Connect cannot continue until Instagram is connected and verified. Other platforms are optional. There is no skip on Instagram, including in the not-found and offline states.
4. **Connect states.** empty, typing, loading, connected, not found, private, offline. Each has its own illustration and recovery action.
5. **Verify your Instagram** is a 3-step carousel: copy the profile link, paste it in your bio, press Verify. Copy auto-slides to step 2.
6. **Verified moment.** Blue tick plus three confetti bursts rising from the bottom, each with a device buzz, and a Play again button. The prototype uses `canvas-confetti`; the app has `components/verified-celebration.tsx`.
7. **Niche picker.** Up to 3 picks, pre-picked from the bio, with the count shown on the button. Rate is a separate step.
8. **Final screen.** A profile card (DP, verified tick, followers, engagement, niches, "Profile complete") plus two next steps, then Go to my dashboard.

## Where each creator sign-up screen lands in the app

| Prototype id | Real file today |
|---|---|
| `splash`, `intro1-3`, `role` | `app/(auth)/welcome.tsx`, `components/onboarding/` |
| `auth`, `login`, `forgot`, `forgot-sent` | `app/(auth)/login.tsx`, `app/(auth)/forgot-password.tsx` |
| `su-name` … `su-account` | `app/(auth)/signup/creator.tsx`, `components/wizard.tsx` |
| `su-phone`, `su-phone-otp` | `components/phone-otp-step.tsx` |
| `su-socials`, `su-soc-*` | `components/social-connect-field.tsx`, `social-icons.tsx`, `platform-mark.tsx` |
| `su-prove*`, `verified` | `components/bio-verify-step.tsx`, `bio-verify-celebration.tsx`, `verified-celebration.tsx` |
| `su-niches`, `su-rate`, `path`, `su-setup` | `app/(auth)/signup/creator.tsx` |
| `su-ready` | `components/home-setup-card.tsx` area; new profile-card component needed |

## Suggested port order

1. Tokens and the numeric/OTP inputs, since every later step uses them.
2. Connect socials and the Instagram-required rule (check this against the API, not just the UI).
3. Verify Instagram carousel and the verified moment.
4. Niches, rate, setup, final card.
5. Intro, role and sign-in last. They are the least risky.

Per `AGENTS.md`: ask before any native dependency or version change, and verify with `expo export` on both platforms, not just `tsc`. Never run local simulator builds.

## Files

- `first-design.html` — that whole prototype (HTML, CSS and JS in one file; about 85 screens).
- `img/` — cut-out illustrations and 3D objects used by the screens.
- `img/src/` — **original uncut generations (about 34 MB).** Keep them so a cut-out can be redone, but they are the bulk of the folder's 47 MB.
- `lib/confetti.min.js` — `canvas-confetti` 1.9.3, local copy.

## Open questions

- Does a business sign-up need Instagram too, or a work email only?
- The "Maybe later" link on a failed non-Instagram connect currently jumps back to Instagram. Decide whether it should just dismiss the error.
- Android frame was checked on a few screens only. Review it before sign-off.
