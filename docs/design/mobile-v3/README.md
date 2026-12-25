# Mobile v3 — design prototype

A single-file HTML prototype of the next mobile UI. **It is a design reference, not app code.** Nothing here ships; `apps/mobile` is the real app. The plan is to rebuild these screens in React Native one section at a time, using this as the spec.

## Status

| Section | State |
|---|---|
| Creator sign-up (splash → intro → role → sign-up → verify phone → connect → verify Instagram → niches → rate → setup → "You're in") | **Finished. Ready to port.** |
| Sign in, forgot password | Finished |
| The five tabs (Home creator + business, Campaigns, Requests, Messages, Projects) | **Restyled 2026-12-20** to the onboarding language: tinted hero band, floating 3D object, 22px gutters, 28px cards, ink buttons/bars/badges, one accent button per screen. Filters, Received/Sent, save, decline+undo and chat search really work. The floating nav lives outside the scroll view and hides on scroll down. Pending sign-off. |
| Deal flow, campaign detail, profile, utility (notifications, settings, search, billing) | **Restyled 2026-12-20** with the same shared `.app` rules as the tabs (ink bars/tags/ticks, 28px cards, one accent button). Notifications, settings and search rows now link to real screens; the push toggle works. Pending sign-off. |
| Level Up (card on opening the app, your level, celebrations, badge sheets, star history, applicants) | **Added 2026-12-25.** Built in the app from these screens (`apps/mobile/app/level`, `components/level-up`). Medals are in `img/level-up`. |
| Business sign-up, first-run homes | **Sketches only.** Layout ideas, not signed off. Do not port yet. |

Scope rule while designing: work one flow at a time, finish it, then move on.

## Shared link (dev only)

**https://dev.influnet.io/v3/index.html** — published by `deploy-dev.yml`, which copies this folder into the dev image. Staging has no such step, so it never appears there. Add `#home`, `#campaigns` or any other screen id to link straight to a screen.

On a phone it fills the screen like the real app: no frame, no fake status bar, and the phone's own keyboard. The phone's back gesture steps back a screen. The small tab on the right edge opens the screen list plus Creator/Business and Light/Dark. Use Add to Home Screen to lose the browser bars too.

## Run it

Serve it over HTTP. Opening `index.html` as `file://` will not load the images.

```bash
cd docs/design/mobile-v3 && python3 -m http.server 4600
# open http://localhost:4600
```

Or use the `mobile-v3-prototype` entry in `.claude/launch.json`.

The page shows an iPhone or Android frame in the centre, the screen list on the left and the UX-law note for each screen on the right. Light/Dark and Creator/Business switches are in the header. The choices are remembered in `localStorage` (`ifn-v3-*`).

## Design rules (carry these into the app)

- **Colour split:** about 60% white, 30% ink, 10% accent. Accent is pink for creators and purple for business. Light is the default theme.
- **Font:** Plus Jakarta Sans only.
- **Imagery:** flat vector illustration plus glossy 3D objects, cut out on transparent. No photos of people, no generated faces.
- **Brand:** always the real `logo-mark.png`, the outlined wordmark and the Tecstellar credit.
- **Copy:** never "officially you" or "really you".

### Tokens

Defined at the top of `index.html` under `:root` and `[data-theme=dark]`. Map them to `apps/mobile/lib/theme.tsx`.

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

- `index.html` — the whole prototype (HTML, CSS and JS in one file; about 75 screens).
- `img/` — cut-out illustrations and 3D objects used by the screens.
- `img/src/` — **original uncut generations (about 34 MB).** Keep them so a cut-out can be redone, but they are the bulk of the folder's 47 MB.
- `lib/confetti.min.js` — `canvas-confetti` 1.9.3, local copy.

## Open questions

- Does a business sign-up need Instagram too, or a work email only?
- The "Maybe later" link on a failed non-Instagram connect currently jumps back to Instagram. Decide whether it should just dismiss the error.
- Android frame was checked on a few screens only. Review it before sign-off.
