# regroup/functions one-off scripts

Moved from `regroup/functions/CLAUDE.md` ("Migration scripts") when it became `AGENTS.md`. The scripts live in
`src/scripts/`; they are never deployed as functions. Each npm script runs `npm run build` first, then
`node lib/scripts/<name>.js`. A dry run is the default; `--apply` writes (`migrate:run` and
`migrate:house-sub:run` are the old-style apply names).

## Which project a script touches

**Production is the default.** Scripts that import `src/scripts/scriptBootstrap.ts` get their target from it
(`scriptTarget.ts`):

- **production** `phoenix-cleanhouse`, with neither variable below set. Needs `service-key.json` next to
  `package.json` (or application-default credentials). That file is a map keyed by project name, not the bare
  service-account JSON the Firebase console downloads: wrap a downloaded key, or `initializeApp` fails obscurely.
- **the emulator**, with `FIRESTORE_EMULATOR_HOST` (and `FIREBASE_AUTH_EMULATOR_HOST` for scripts that read Auth).
- **staging**, with `REGROUP_SCRIPT_TARGET=regroup-e2e`. Its credential (`GOOGLE_APPLICATION_CREDENTIALS`, else
  gcloud's application-default file) must be gcloud user credentials or a `regroup-e2e` service account, and the log
  names it. Staging never reads `service-key.json`. Use `$HOME`, not `~`, in the path:

```bash
REGROUP_SCRIPT_TARGET=regroup-e2e GOOGLE_APPLICATION_CREDENTIALS=$HOME/.config/regroup-e2e/service-account.json \
  npm run backfill:house-listings:dry-run
```

Refused before anything initializes: any other or empty value, a near-miss name (`REGROUP_SCRIPTS_TARGET`,
`SCRIPT_TARGET`, …), the variable together with an emulator host, and in production a `GOOGLE_APPLICATION_CREDENTIALS`
service account for another project.

The bootstrap covers every `backfill:*`, every `migrate:*` except `migrate:dry-run`/`migrate:run`, `rent:reverse:*`,
`report:ghost-guests`, `roles:promote-manager`, `demo:mark-account`, `weekly:summaries` and `switch:set`.
Exceptions:

- `migrate:dry-run`/`migrate:run` (`migrateGuestWeeks.ts`) don't use the bootstrap and fail to start without an
  initialized app.
- `legacy:cancel`, `stripe:verify-live` and `env:write` act on the Stripe key or `--project` they are given and
  ignore `REGROUP_SCRIPT_TARGET`.

## The scripts

```bash
npm run migrate:dry-run                    # guest weeks migration; migrate:run applies
npm run migrate:house-sub:dry-run          # / migrate:house-sub:run
npm run migrate:payment-cents:dry-run      # / :apply
npm run migrate:balance-cents:dry-run      # / :apply
npm run migrate:payment-created-at:dry-run # / :apply
npm run migrate:officer-seats:dry-run      # / :apply
npm run migrate:house-roles:dry-run        # / :apply (#145; settle houses with --primary houseId=uid)
npm run roles:promote-manager
npm run demo:mark-account [-- --uid U] [-- --apply]   # owner, once per project: demo-account.md
npm run backfill:week-summaries:dry-run -- --from YYYY-MM-DD --to YYYY-MM-DD [--house <id>]   # / :apply
npm run backfill:dispute-identity:dry-run [-- --house <id>]   # / :apply; see docs/technical/activity-disputes.md
npm run backfill:payment-guest-uid:dry-run # / :apply
npm run backfill:house-listings:dry-run    # / :apply; after the functions deploy. Also drops past-due houses whose guest grace ended
npm run backfill:house-occupancy:dry-run   # / :apply; M7 order in deploy.md
npm run report:ghost-guests                # read-only: guest docs with no house claim (ids only); needs both emulator hosts to rehearse
npm run weekly:summaries -- --at <ISO time in the week>   # dry run, then add --apply: fill a week the weeklyTransfers run missed
npm run rent:reverse:dry-run -- --house=ID # / rent:reverse:apply; server-switches.md
npm run switch:set -- ...                  # server-switches.md
npm run legacy:cancel                      # launch cancellation of legacy subscriptions (go-live runbook C7b); billing-and-rent.md
```

`backfill:dispute-identity` stamps or re-stamps `residentUid`, logs older decisions (a reopen needs them) and seeds
`house-disputes`; with `-- --verify-stamps` its cutoff is the run's start, it re-derives pre-rules stamps and flags
differing ones on disputed activities (exit 3). Run it only in the order in
`../../docs/technical/activity-disputes.md` ("Deploy order").

`backfill:week-summaries` must be re-run once old app builds (which still write summaries) are retired; dry run first
(it reports suspected duplicates and closed-week rewrites).
