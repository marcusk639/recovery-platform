# regroup/portal

The operator web portal: a React web shell that bundles the phone's screens and services from `../mobile/src` in
place (esbuild, react-native-web) and swaps native modules for web stand-ins. It runs only against local emulators
(`demo-regroup-e2e`) so far; nothing deploys it.

## Commands

```bash
npm ci
npm run typecheck                    # tsc --noEmit over src, tests, e2e
npx vitest run                       # unit tests in tests/ (npm test is the same)
npm run build -- --production        # node tools/bundle.mjs --production → dist/
node tools/check-bundle.mjs --warn-versions   # invariants on the built bundle (run after a build)
scripts/e2e.sh [--production] [playwright args]   # browser tests in e2e/, see below
```

`scripts/e2e.sh` rebuilds `../functions` (`npm ci` + build), installs Chromium, bundles with `--e2e`, then runs
Playwright inside `firebase emulators:exec --config firebase.portal.json --project demo-regroup-e2e` from `regroup/`
(auth 19099, firestore 18080, storage 19199, functions 15001; they must match
`src/adapter/firebase/emulator-config.ts`). It needs the Firebase CLI and Java, and the payments journeys need a
Stripe test key in `../functions/.secret.local`. `scripts/seed.sh` reloads the mobile e2e fixtures
(`../mobile/maestro/scripts/seed/`) into running portal emulators (needs `E2E_TEST_PASSWORD`).

## Layout

- `src/app/`: the portal shell, routing (`routes.tsx`), sign-in, house and resident pages; entry `src/app/main.tsx`.
- `src/adapter/`: web stand-ins for native modules and for the phone's `firebase-setup.ts`.
- `tools/bundle.mjs` (esbuild plugin), `tools/replacements.mjs` (the native-import list), `tools/check-bundle.mjs`,
  `tools/serve.mjs` (static server for Playwright).
- `tests/`: Vitest (jsdom). `e2e/`: Playwright specs and fixtures, one worker (all tests share one set of emulators).

## Conventions and invariants

- **Phone code is imported, not copied.** `@mobile/...` resolves to `../mobile/src/...` in the bundle and in Vitest.
  Fix shared behaviour in `../mobile/src`; for a web-only variant add `name.web.ts(x)` next to the mobile file (the
  bundle resolves `.web.*` first, e.g. `../mobile/src/services/localFiles.web.ts`).
- **Every native import must be listed in `tools/replacements.mjs`** as real, replace, deferred or inert. An unlisted
  bare import reachable from the bundle fails the build ("Native imports with no entry"). Inert entries must say why.
- **Bare imports from mobile code resolve to this package's `node_modules`**, never `../mobile/node_modules` (it holds
  native builds; `check-bundle` fails if anything was bundled from it). A package newly imported by phone code must be
  added to `package.json` here, at mobile's version (`check-bundle` reports differing versions).
- **Mobile's `firebase-setup` is replaced by `src/adapter/firebase-setup.ts`**, with the same export names. esbuild
  refuses a named import a module doesn't export, so a new export the phone imports from `firebase-setup` (or a new
  name imported from a deferred/inert module) needs adding here, or the portal build breaks.
- **Emulator only:** the adapter refuses any project but `demo-regroup-e2e` (`assertEmulatorProject`), `check-bundle`
  fails if the bundle contains `phoenix-cleanhouse`, and `process.env` is `{}` in the bundle. Never put a secret in
  portal source: it ships to browsers.
- Test hooks (`src/app/test-hooks.ts`) belong only in `--e2e` builds; `check-bundle` fails otherwise.
- Vitest compiles mobile code with its own `tsconfigRaw` (`vitest.config.ts`), because mobile's tsconfig extends a
  React Native config that only mobile's install provides.

## Gotchas

- **A mobile change can break the portal with every mobile check green.** That is why the pre-push hook runs this
  package's `npm test` when `regroup/mobile/src/` changes, and why CI runs the portal job on every PR.
- `__tests__/` and `integration/` under `mobile/src` are skipped by the import scan; code there may import anything.

## Before you finish

- `npm run typecheck`, `npx vitest run`, `npm run build -- --production`, `node tools/check-bundle.mjs --warn-versions`.
  CI job `regroup-portal` runs exactly these on every PR and is non-blocking (`continue-on-error`) until launch.
- Changed portal UI, `../firebase.portal.json` or the mobile seed: run `scripts/e2e.sh` (or one spec:
  `scripts/e2e.sh e2e/<name>.spec.ts`). CI's `regroup-portal-e2e` (6 shards, blocking) runs only for those paths.

## More detail

- `../mobile/AGENTS.md`: the code the portal bundles. `../docs/operations/environment-and-secrets.md` ("Operator
  portal"). Design of record: `docs/superpowers/specs/2026-11-08-regroup-operator-portal-design.md` at the repo root.
