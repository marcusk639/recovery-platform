# recovery-api

The shared cross-product API: Firebase Functions v2 (Node 22, CommonJS, TypeScript strict) in project `recovery-platform-e6cb3`, region `us-central1`. Products call it for referrals, shared user profiles and the 12-step meeting directory (`directoryMeetings`); it is the only sanctioned path between products.

## Commands

Run from `recovery-api/`.

```bash
npm ci
npm run typecheck        # tsc --noEmit (CI runs npx tsc --noEmit)
npm test                 # Jest (CI runs npm test -- --forceExit)
npm run test:coverage    # coverage floor in jest.config.cjs
npm run lint             # eslint src (not run in CI)
npm run build            # tsc -> lib/
npm run serve            # functions emulator only
```

Meeting-data scripts. Each builds first, runs by hand against **production** Firestore, and is a dry run until `--apply`:

```bash
npm run sync:meetings [-- --apply]      # full AA sync from Meeting Guide; needs MEETING_GUIDE_API_KEY
npm run sync:na [-- --apply]            # NA meetings from BMLT; also --region <sourceId>, --allow-deletes <sourceId,...>, --purge
npm run import:snapshot -- --provider AA [--apply]  # refuses a source project with billing off
npm run migrate:day-names [-- --apply]  # one-off: integer days -> names; only after both products deploy day-name support
npm run seed                            # grid seed of directoryMeetings; needs GOOGLE_MAPS_API_KEY in the shell
```

- `MEETING_GUIDE_API_KEY` goes in the shell or `~/.config/recovery-platform/meeting-sync.env`, **never `recovery-api/.env`**: a deploy sets every entry of that file on every function. Never log the request URL; it contains the key.
- `sync:meetings` runs under `caffeinate` on a Mac; keep the lid open. Exit code 3 means it stopped before finishing: rerun it.
- Deploy (production, owner approval only): `firebase deploy --only functions` from `recovery-api/` (`.firebaserc` default is `recovery-platform-e6cb3`). Order and checks: `../docs/launch-readiness/directory-seed-runbook.md`.

## Layout

- `src/index.ts`: pure re-export list. A function deploys only if it is exported here; no `serve()` or `listen()`.
- `src/config.ts`: secrets (`RECOVERY_PLATFORM_API_KEY`, `GOOGLE_MAPS_API_KEY`) via `defineSecret`, and `setGlobalOptions`.
- `src/config/apps.ts`: the app registry, the single source of truth for cross-app identity (display name, Firebase project id, canonical app-id, who can originate or receive). Exports `resolveApp`, `resolveAppId`, `isOriginatorAppId`, `isTargetAppId`, `ORIGINATOR_APP_IDS`, `TARGET_APP_IDS`.
- `src/middleware/auth.ts`: `requireServiceAuth`, used by every callable.
- `src/callable/`: `users` (profiles), `referrals`, `findMeetings` (geohash-bounded directory search). `identity.ts` is a commented-out Phase 2 scaffold.
- `src/http/health.ts`: `GET /health` liveness probe.
- `src/lib/meetings/`: ingest, sync, prune and sweep logic; `sources/` holds one adapter per upstream (Meeting Guide, BMLT, NA dataset, Celebrate Recovery, geocoding, snapshots).
- `src/scripts/`: the hand-run entry points above. They read their keys from the environment and pass them down; `src/lib/` never reads `process.env`, so its tests stay network- and secret-free.
- `src/triggers/`: `onUserWrite` is a commented-out Phase 2 scaffold; `refreshDirectory.ts` is neither scheduled nor exported.
- Tests sit beside source as `*.test.ts`.

## Auth model

`requireServiceAuth` accepts two caller types:

1. **Service-to-service (Phase 1, live):** headers `X-Service-Key: <RECOVERY_PLATFORM_API_KEY>`, `X-App-Id: <display name | alias | canonical app-id>`, `X-User-Uid`, `X-User-Email`. `X-App-Id` must resolve through the registry to an originator (`homegroups`, `phoenix-cleanhouse`, `nextstep-recovery`). `treatment-center` is target-only and cannot originate.
2. **Firebase custom token (Phase 2):** `request.auth` with an `appId` claim, resolved through the same registry.

## Conventions

- Store only **canonical app-ids** (`toApp`, `fromApp`, `referredByApp`, doc-key prefixes), never a display name or alias. Resolve at the boundary with `resolveAppId()`.
- Add or rename an app only in `config/apps.ts`. `sober-living` is a retained alias of `phoenix-cleanhouse`; don't reintroduce it as an app-id.
- Per-app documents are keyed `{appId}:{uid}` so UIDs from different Firebase projects can't collide.
- **No scheduled job may touch meeting data** (owner decision, 2026-11-08): meeting sync stays manual. `src/noScheduledJobs.test.ts` enforces it; scheduled jobs for anything else are allowed.
- Only the two scripts listed under class 14 in `../.pr-review/checklist.md` may read another product's Firestore. Don't export them or widen what they read.
- Named exports only; no `.js` extensions in imports (CommonJS).

## Gotchas

- `lib/` is tracked and stale. `npm run build`, and every functions deploy (`firebase.json` `predeploy` builds; the deploy ignores `src/` and ships `lib/`), rewrites it. Restore it (`git restore recovery-api/lib`) instead of committing it.
- Emulator ports are offset (functions 5002, firestore 8082, auth 9100, UI 4001, and hub 4402, logging 4502, firestore websocket 9165, eventarc 9302, tasks 9502) so this suite can run beside a product's. Keep every port offset, or whichever suite starts second fails.
- `Dockerfile` and the `PORT`/`ALLOWED_ORIGINS` entries in `env.example` are leftovers from a Cloud Run design (the Dockerfile builds `dist/`, which no longer exists, and no code reads those two vars). Deploys go through `firebase.json` only.

## Before you finish

- `npm run typecheck && npm test` (what CI runs) and `npm run lint`. The Jest coverage floor (80/75/78/80 statements/branches/functions/lines) is a ratchet: raise it, never lower it.
- Changed a callable's request or response shape? Check every caller in `homegroups/`, `regroup/` and `detox-recovery/` (grep the export name).

## More detail

- `../docs/ecosystem/integration.md`: the endpoints and how each product calls them.
- `../docs/ecosystem/referral-enablement.md`: turning on referrals from each product.
- `../docs/launch-readiness/directory-seed-runbook.md`: deploying and refreshing the meeting directory.
