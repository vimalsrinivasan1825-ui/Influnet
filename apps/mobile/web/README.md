# The app, in a phone browser

The website shows phone visitors this app instead of a separate mobile layout.
`scripts/build-web-app.mjs` exports these screens for the browser and `apps/web`
serves them at `/m` (`apps/web/src/lib/phone-app.ts` decides who gets them).

Change a screen here and the website's phone view changes with it. There is no
second copy to keep in step.

What a browser cannot do is replaced, in two ways:

- `lib/<name>.web.ts` beside the real file: sign-in (the website's own cookie),
  push and reminders (nothing), app updates (nothing), Razorpay (opens in place).
- this folder, swapped in by `metro.config.js`: storage, web views, opening links.

A new native package needs an entry in one of the two, or the browser build fails.
