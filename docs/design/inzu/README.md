# Inzu, the mascot

A pink starfish in a tilted pink cap (one white star) and black sunglasses. `master.webp`
is the locked version: **every new picture is drawn from it**, never from an earlier pose.

- **Look:** 3D, soft matte vinyl. Body `#FF6FA3`, cap `#FF2E88`, blush `#FF4F7F`.
- **Shape:** one smooth rounded star, two arms, two short legs, no bumps, no texture. The cap and the
  sunglasses are always on; when a feeling needs eyes, the sunglasses slip down (`oops`).
- **Clothes** may be added on top later. Shape, cap, sunglasses and colours do not change.

## Adding a feeling

1. In ChatGPT, attach `master.webp`, ask for the same character in a new pose, and ask for **one flat
   solid green `#00FF00` background**. Asked for "transparent", it sometimes paints a fake checkerboard.
2. Cut the green out, trim, and save 640 x 640 webp in `apps/mobile/assets/inzu/`. The original goes here.
3. Add it to `INZU` in `apps/mobile/components/inzu.tsx`.

Drawn but not used in the app yet: `camera`, `link`, `money`, `search`, `waiting`, and `newyear` (the poster).

Under phone notifications he stands on a pink wall: `node scripts/build-inzu-push.mjs` draws those from the originals here.

## Turning him off

Admin → App cards & signup → **Inzu**. Phones follow within two minutes, at the next opening. The app asks
`/api/auth/config` for `inzu`; while he is off, Home uses `components/today-list.tsx`, the card from before him.

## How he behaves (owner, 2026-12-31)

He is an assistant on top of the app. **He never replaces or restyles a screen.** Sign-up and Home only.

- **One still picture per feeling.** The life is in how it comes and goes: hops in from an edge, squashes on
  landing, and always has a shadow under his feet. He stands on a button or the tab bar, never in the air.
- **One short line.** At most seven words. Buttons only when he can do the thing for them.
- **Touch him and he always answers**, awake, sneaking or asleep: he jumps and asks what is needed.
- **Login and sign-up: he stays** until it is done, small where the form needs the room, and dozes off when
  nothing happens. A tap repeats what to do on that step.
- **Home: he comes and goes.** Left alone he sneaks in for a look, comes from the other side, then sleeps, a
  little smaller. While he is out of sight, a small button with his face at the edge calls him.
- **Not the same pose every time**, and no thumbs up by habit.
- **The reveal**, once on a phone: his shadow, three short messages, a ribbon to tap, then he says hi.
- **In the middle of the screen** otherwise only when something new is waiting, and once from 1 to 3 January 2027.

What he says is in `apps/mobile/lib/inzu.ts`; how he moves is in `apps/mobile/components/inzu.tsx` and
`inzu-talk.tsx`, and the reveal in `inzu-reveal.tsx`. The approved mockup: https://claude.ai/artifact/XAU3UZjK1vEo3UW2mKhLRt (private to the owner).
