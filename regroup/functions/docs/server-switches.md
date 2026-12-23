# Server switches (no deploy needed)

Moved from `regroup/functions/CLAUDE.md` ("Rent charges", "Sales-open switch", "Minimum app version") when it became
`AGENTS.md`. Each switch is a Firestore doc the functions read at call time. Writing one in production needs the
owner's approval. Set `paywall`, `sales` and `minVersion` with `npm run switch:set` (`src/scripts/setServerSwitch.ts`;
dry run, add `--apply` to write), which uses the script target rules in `scripts.md` (production by default).
`switch:set` does not cover `config/rentCharges`: write that field directly.

## Rent charges stop switch: `config/rentCharges.paused`

`config/rentCharges.paused = true` stops every rent charge without a deploy (`src/rent/chargeResident.ts` skips with
`paused`). `npm run rent:reverse:dry-run -- --house=ID` / `rent:reverse:apply` reverses by record and refuses unless
paused or the house's charging is off. A reversal frees those days to be charged again, so un-pausing (or turning the
house's charging back on) re-charges them unless the cause is fixed first. How charging works:
`billing-and-rent.md` ("Rent charges").

## Sales-open switch: `config/sales.open`

`src/util/salesSwitch.ts` decides whether new tier subscriptions can start. Missing, non-boolean or unreadable means
closed. `createOperatorSubscription` and the create branch of `reactivateOperatorSubscription` (`canceled` or
`incomplete_expired`) read it on every call and refuse while it's closed; `getTierCatalog` reports it as `salesOpen`
(cached 60 s) with `trialDays`. Closed in production from the backend deploy until launch step 10.5 (launch-manual-tasks
B7); open on staging and the emulators (the payment suite's `globalSetup`, `regroup/e2e/src/payments/harness/openSales.ts`,
opens it).

```bash
npm run switch:set -- --switch=sales --value=true            # dry run; add --apply
npm run switch:set -- --switch=sales --value=false --apply   # closes checkout at once
```

## Minimum app version: `config/app.minVersion.{ios,android}`

Values are `x.y` or `x.y.z`, served by the public `getAppConfig` callable. An app build older than its platform's
value shows the update screen; anything missing, malformed or unreadable lets everyone in. Callers see a change
within 60 s (per-instance cache; the emulator doesn't cache).

```bash
npm run switch:set -- --switch=minVersion --platform=ios --value=1.54   # dry run; add --apply
npm run switch:set -- --switch=minVersion --platform=ios --value=none   # removes it
```

Set it only once that version is downloadable in that store (launch step 10.6), or nobody on that platform can get
in; lowering it or `none` lets them straight back in. The app's side (its `appVersion.ts` and the version gate) is in
`../../mobile/AGENTS.md`.

## Paywall kill switch: `paywall/config.enabled`

Fails closed. `npm run switch:set -- --switch=paywall --value=false` (dry run; add `--apply`) lets every house in,
for undoing a paywall mistake; `true` restores it. The full entitlement ladder is in
`.claude/rules/regroup-paywall.md` at the repo root.
