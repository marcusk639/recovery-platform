# Regroup Firestore and Storage rules

The real security rules and indexes for every Regroup client (app, portal, web): `firestore.rules`, `storage.rules`,
`firestore.indexes.json`, and their emulator tests in `__tests__/`. `firebase.json` here drives the rules deploys and
the emulators. No `.firebaserc` here: the pin is `regroup/.firebaserc` (`phoenix-cleanhouse`). `regroup/web/` has no
rules; a new client write to a new collection needs a rule here.

## Commands

From `regroup/mobile` (JS-only install `npm ci --ignore-scripts && npx patch-package`):

```bash
cd firebase && firebase emulators:exec --only firestore,storage,auth --project demo-test "cd .. && npm run test:rules"
npm run deploy:rules:dry   # PRODUCTION dry run (firestore:rules + storage)
npm run deploy:rules       # PRODUCTION rules + storage rules only; owner approval
npm run deploy:indexes     # PRODUCTION indexes, NOT part of deploy:rules; owner approval
```

Emulators (`firebase.json`): auth 9099, firestore 8080, database 9000, storage 9199, UI 4000; no functions.

## Conventions and invariants

- Every rules change gets a test in `__tests__/` (`*.rules.test.ts`; harnesses `rentRulesHarness.ts`,
  `oxfordRulesHarness.ts`, `userRoleFlagsRulesHarness.ts`; `fixtures/`). The rules test needs all three emulators.
- Keep `isDemoAccount()` to its `'demo' in request.auth.token && request.auth.token.demo == true` shape: it runs in
  every house-role check, and the guest rules sit at the 1000-expression limit (`guestShadow.rules.test.ts` fails with
  `token.get()` or an email fallback).
- `houses/{houseId}` keeps both the server-only house fields and the resident whitelist; `disputeReReview.rules.test.ts`
  and `disputeIntegrity.rules.test.ts` pin the whitelist.
- A rule that makes a field server-owned ships only after the function that writes it is live (e.g. `currentCapacity`,
  M7). Deploy orders: [`../../AGENTS.md`](../../AGENTS.md).
- `firestore.indexes.json` is the index source of truth; after changing a composite query, deploy indexes and confirm
  READY.

## Gotchas

- `firebase.json` names `database.rules.json`, which is not in this folder (a deny-all copy is at
  `regroup/mobile/database.rules.json`); nothing deploys the database.
- Both deploys run `regroup/scripts/preflight-demo-account.js` as predeploy and refuse until the project's demo account
  holds its `demo: true` claim (`regroup/functions/docs/demo-account.md`).

## Safety

The deploy scripts hardcode `--project phoenix-cleanhouse` (production) and need owner approval. Rules take up to
about 10 minutes to propagate.

## More detail

- [`../.claude/rules/firebase.md`](../.claude/rules/firebase.md): rules conventions and helpers, client patterns.
- Repo-root `.claude/rules/`: `regroup-house-roles-invitations.md` (roles, claims, guest rules),
  `regroup-firestore-gotchas.md` (activities, server-owned collections), `regroup-refunds-disputes.md` (evidence uploads).
