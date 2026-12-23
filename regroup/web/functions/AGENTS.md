# Regroup web functions (`ssr`)

Package `regroup-web-functions`: the one Cloud Function, `ssr`, that server-renders the Angular app in `..`
(`src/index.ts`). It deploys as Firebase functions codebase `web`. Every backend function lives in `../../functions`
(codebase `default`).

## Commands

```bash
npm ci && npx tsc        # compile only (what the SSR smoke test needs)
npm run build            # tsc, then `npm run build:copy-to-functions` in .. (copies the Angular dist here)
```

- Build the Angular app (`cd .. && npm run build:ssr`) before `npm run build`: the copy step needs its output. `npm run
build` in `..` does both in order.
- Deploy from `..`, not here: `npm run deploy` and `serve` use the local firebase-tools and the default project
  (production). See [`../AGENTS.md`](../AGENTS.md) "Commands".

## Layout

- `src/index.ts`: `ssr` (`onRequest`, `us-central1`, 512MiB, `concurrency: 80`, `timeoutSeconds: 30`, `minInstances`
  from the `SSR_MIN_INSTANCES` param).
- `src/csp.ts`: the CSP and `X-Frame-Options` headers. `src/sentry.ts` + `src/sentryScrub.ts`: error reporting.
- `.env.phoenix-cleanhouse` (`SSR_MIN_INSTANCES=1`) and `.env.regroup-e2e` (`0`): committed, non-secret params.

## Conventions and invariants

- Keep the codebase `web` (`../firebase.json`) and deploy only `functions:web:ssr`. Firebase deletes functions missing
  from the codebase being deployed: sharing `default` with `../../functions` would make either deploy delete the other's.
- Every deploy project needs its `.env.<projectId>`: a non-interactive deploy refuses a param with no value, whatever its
  default. Secrets never go there; use `defineSecret`.
- A render gets `RENDER_DEADLINE_MS` (8 s). If it overruns or throws, `sendShell()` answers 200 with this package's
  copy of `dist/sapp/browser/index.html`, so the route renders client-side. That is why the predeploy's
  `verify-ssr-target.js --identical` requires the copy to equal the hosted `index.html`.
- `minInstances` replaces cold-start warming: the `warmWebsite` deployed from `../../functions` makes no HTTP request.
- CSP: sent as `Content-Security-Policy-Report-Only` unless `CSP_ENFORCE=true`, which nothing sets, so it is report-only.
  There is no `report-uri` / `report-to`: violations show only in each visitor's console. Static files get no CSP.
  Browsers ignore a Report-Only `frame-ancestors`, so `setSecurityHeaders` also sends `X-Frame-Options: SAMEORIGIN` on
  every `ssr` response (D15; static files get it from `../firebase.json`).
- Sentry (S11): off unless `SENTRY_DSN` is in `.env.<projectId>` (none has it yet), and off in the emulator. `ssr`
  reports only its two fallbacks (a render that threw, a render past the deadline), with the reason as a tag and never
  the URL, and flushes (at most 2 s) before it sends the shell. Same SDK and scrubber as `../../functions`:
  `src/sentryScrub.ts` is a copy of `../../functions/src/util/sentry/scrub.ts`; change all four copies together.
- Not `universal`: that `../../functions` export is only a health check (`/health`, `/healthz`).

## Before you finish

- `npx tsc`, then from `..`: `npm run build:copy-to-functions && npm run test:ssr` (renders `/`, `/pricing`, `/signup`,
  `/login`). CI doesn't build this package; `npm run test:scripts` in `..` covers the deploy-config wiring.
- A `sentryScrub.ts` change: `npm test -- src/__tests__/util/sentryScrub.test.ts` in `../../functions`.
