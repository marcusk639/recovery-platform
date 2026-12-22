# Homegroups scripts

One-off data migrations, seeders, audits and ops scripts for Homegroups, with their own `package.json` (run with `ts-node` or `node`). They are not app code: nothing in `../mobile`, `../functions` or `../web` imports them. Product-wide rules are in [`../AGENTS.md`](../AGENTS.md).

## Commands

Run from `homegroups/scripts/` after `npm ci`.

```bash
npm run test:search          # unit tests for groupSearchability.ts (node --test); the only tests here
npm run audit:search         # read-only audit of group searchability, against PRODUCTION
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run audit:search   # same, against the emulator
npm run migrate:claims:dry   # dry run of the claims/roles backfill
npm run users:view           # read-only user listing
npm run deploy:list          # list deployable functions (deploy-functions.sh)
```

## Which project a script hits

- **Production** (`recovery-connect-cad4b`): every Admin SDK script, i.e. the migrations, the `seedGroupsWith*` and `*Seeding*` seeders, `cleanMeetings.ts` and the `fix*`/`remove*`/`reset*` fixers, `set-super-admin.js`, `viewAndCleanupUsers.ts` and the `test*` scripts. They authenticate with `./recovery-connect.json` (the gitignored production service-account key), `serviceAccountKey.json`, a `--service-account` path or `GOOGLE_APPLICATION_CREDENTIALS`. Admin SDK writes bypass security rules.
- **E2E backend** (`homegroups-e2e`, hardcoded as `PROJECT`): `seed-e2e.js` (with `seed-e2e-data.js`) and `clean-e2e-votes.js`. They mint an owner token from your `firebase login` and need `E2E_TEST_PASSWORD`.
- **Deploys and infra** (production): `deploy-functions.sh` (behind the `../functions` `deploy:*` scripts), `cleanup-cloud-run-revisions.sh` (deletes Cloud Run revisions).
- Read a script's `initializeApp` call before running it. If it doesn't say, assume production.

## Rules

- Never run a script that writes to production without the owner's explicit go-ahead. Run its `--dry-run` mode first when it has one; many don't (e.g. the `seedGroupsWith*` scripts).
- Never print names, emails or other PII. `auditGroupSearchability.ts` shows group names only with `--show-names`.
- Never commit `recovery-connect.json`, `serviceAccountKey.json` or anything under `logs/` (all gitignored).
- `*-results-<timestamp>.json` files are output of past runs. Don't edit them, and don't add new ones.
- `shared-types.ts` and `shared-utils.ts` (here and in `..`) serve only these scripts.
- When a search path in the app changes (`GroupModel.searchGroups` or the `searchGroupsByLocation` callable), update `groupSearchability.ts` to match and run `npm run test:search`.

## Gotchas

- `../mobile`'s `migrate:members*` npm scripts call `migrate-dry-run`, `migrate` and `cleanup` scripts that this `package.json` no longer defines. Run `node migrateMembers.js` (it prints its options) directly instead.
- `migrateMembers.js --cleanup` permanently deletes the old member subcollections.

## More detail

- `README.md`: per-script usage (search audit, claims migration, chat test, member migration).
- `README-migration.md`: the claims and roles migration in full.
