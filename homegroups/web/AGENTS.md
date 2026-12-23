# Homegroups web app

The Create React App site for Homegroups: marketing pages, public group pages and group claiming, billing, intergroup and treatment-center checkout, and the facility dashboard. Served by Firebase Hosting from `../firebase.json`. Product-wide rules are in [`../AGENTS.md`](../AGENTS.md).

## Commands

Run from `homegroups/web/`.

```bash
npm ci
npm start                              # dev server on :3000, against the production Firebase project
CI=true npm test -- --watchAll=false   # Jest + React Testing Library, as CI runs it
npm run build                          # production build into build/
npm run deploy                         # PRODUCTION: firebase deploy --only hosting; confirm with the owner
```

`npm run deploy` does not build. It uploads whatever is in `build/`, so run `npm run build` first.

## Layout

- `src/App.js`: the routes (React Router 6). `../firebase.json` rewrites every path to `index.html`.
- `src/pages/`: one component per route, tests in `src/pages/__tests__/`.
- `src/components/`: shared sections and forms, tests in `src/components/__tests__/`.
- `src/lib/firebase.js`: Firebase app init; exports `db`, `auth`, `functions`. The config is the public client config.
- `src/lib/deepLinks.js` (`WEB_ORIGIN`, app and store links), `stripeClient.js`, `groupPrice.js`, `logger.js`, `support.js`.
- `public/.well-known/`: `apple-app-site-association` and `assetlinks.json` for universal and app links (served as JSON by `../firebase.json`).

## Conventions and invariants

- **Logging:** use `src/lib/logger.js`, not `console.*`. In production it prints only static context and error codes, never messages or payloads.
- **Stripe:** get the publishable key through `src/lib/stripeClient.js` (the `getStripePublishableKey` callable). Never add a build-time key.
- **Web origin:** `WEB_ORIGIN` in `src/lib/deepLinks.js` is a module constant, not an export, and the same origin is hardcoded elsewhere (list in [`../AGENTS.md`](../AGENTS.md)). Change all of them together.
- **Facility dashboard:** `/facility-dashboard` mounts `src/pages/FacilityDashboardPage.js`, which calls `getFacilityEngagementMetrics`. This is the live entry point; the mobile screen is behind a feature flag.
- Callables are called with `httpsCallable` on the default `us-central1` region.

## Before you finish

- `CI=true npm test -- --watchAll=false` (CI job `homegroups-web`).
- `npm run build` when you change imports, routes or env usage: CI doesn't build the web app.

## More detail

- `../docs/technical/deep-linking.md`: universal links and the `.well-known` files.
- `../functions/docs/stripe-billing.md`: what the checkout pages' callables do.
- `.claude/rules/react.md` (repo root): React guidance for `src/**/*.{js,jsx}`.
