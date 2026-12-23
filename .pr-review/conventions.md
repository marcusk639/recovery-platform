# Practised conventions per package

These are what the code actually does, so a PR that departs from them needs a reason. The package
`AGENTS.md` files are the source of truth and hold the detail (each `CLAUDE.md` beside one only imports it). Read the relevant one rather than relying on this summary. In a review, their base-branch copies are under `<OUT>/reference/` (with a `.ref` suffix; `.claude/` paths appear as `dot-claude/`).

| Package        | Instructions                                                                                                                                                                                                                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repo root      | `AGENTS.md`; tooling: `scripts/AGENTS.md`, `.github/AGENTS.md`, `docs/AGENTS.md`                                                                                                                                                                                                                                                                     |
| homegroups     | `homegroups/AGENTS.md`, `homegroups/functions/AGENTS.md`, `homegroups/mobile/AGENTS.md`, `homegroups/web/AGENTS.md`, `homegroups/scripts/AGENTS.md`                                                                                                                                                                                                  |
| regroup        | `regroup/AGENTS.md`, `regroup/functions/AGENTS.md`, `regroup/mobile/AGENTS.md`, `regroup/mobile/firebase/AGENTS.md`, `regroup/web/AGENTS.md`, `regroup/web/functions/AGENTS.md`, `regroup/portal/AGENTS.md`, `regroup/e2e/AGENTS.md`; mobile rules in `regroup/mobile/.claude/rules/conventions.md`; functions rules in `.claude/rules/regroup-*.md` |
| recovery-api   | `recovery-api/AGENTS.md`                                                                                                                                                                                                                                                                                                                             |
| detox-recovery | `detox-recovery/AGENTS.md`                                                                                                                                                                                                                                                                                                                           |

## Callable auth and input validation

| Package              | Pattern                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| homegroups/functions | `requireAuth(request)` and `validateData(schema, request.data)` from `homegroups/functions/src/utils/callableWrapper.ts` (Zod). Scaffold: the `homegroups-new-callable` skill.                                                                                                                                                                             |
| regroup/functions    | Inline `if (!request.auth) throw new HttpsError('unauthenticated', ...)`, then `parseInput(schema, request.data)` from `regroup/functions/src/validation/index.ts` (zod, strips unknown keys). Authorisation through `regroup/functions/src/util/houseAuth.ts`, `regroup/functions/src/util/authGuard.ts` and `regroup/functions/src/util/entitlement.ts`. |
| recovery-api         | `requireServiceAuth(request)` from `recovery-api/src/middleware/auth.ts`, with app ids resolved through `recovery-api/src/config/apps.ts`.                                                                                                                                                                                                                 |

A new callable that skips its package's pattern is worth a comment. One that skips auth entirely must be on
the list in `false-positives.md` or be a finding.

## Errors and logging

- Throw `HttpsError` with a fixed, generic message. Log the full error server-side with ids only.
- Use the Firebase `logger` in functions, not `console`. Log ids, never names, emails or recovery details.
- Some client code matches on server error messages (see callable in `contract-map-homegroups.md`). Changing those strings is a contract change.

## Money

- Integer cents end to end, with branded types in regroup (`regroup/functions/src/util/money.ts`).
- Stored payment amounts are cents. If a package `AGENTS.md` says otherwise, check the code, since docs here have lagged the code.
- Webhooks claim an event before doing the work and mark it done after (`regroup/functions/src/webhooks/stripeWebhook.ts`).
- Signature verification uses the raw body and a per-endpoint secret (`regroup/functions/AGENTS.md`).
- regroup entitlement gating and its deliberate exceptions are in `.claude/rules/regroup-paywall.md`.

## Functions runtime

- `setGlobalOptions`: homegroups in `homegroups/functions/src/index.ts` (no region), regroup in
  `regroup/functions/src/init.ts` (no region), recovery-api in `recovery-api/src/config.ts` (sets `us-central1`).
- Callables are v2 everywhere. homegroups keeps most Firestore triggers on v1 on purpose. Don't flag a v1
  trigger as outdated. Do flag a v1 `onCall` given a `region` (class 6).
- regroup functions are split across two codebases (`regroup/firebase.json` and `regroup/web/firebase.json`).

## Homegroups privacy flags and e2e test ids

- Member privacy toggles (`showSobrietyDate`, `showPhoneNumber`) are opt-in. Show the data only on `=== true`,
  and deserialize with `?? false` (`homegroups/mobile/src/models/MemberModel.ts`). `!== false`, `?? true` or
  a truthy default shows the data of members who never opted in (class 7).
- `testID` props in `homegroups/mobile/src/` are the selectors for the Maestro flows (`homegroups/mobile/maestro/flows/`,
  and the CI smoke flow `e2e-maestro/homegroups/login-and-join-group.yaml`) and Detox (`homegroups/mobile/e2e/`).
  Renaming or removing one breaks e2e without failing a unit test, so grep the flows.

## TypeScript strictness

| Package              | `strict`                                                                  |
| -------------------- | ------------------------------------------------------------------------- |
| recovery-api         | on                                                                        |
| regroup/functions    | on                                                                        |
| detox-recovery       | on                                                                        |
| homegroups/functions | off. Implicit `any` and unchecked nulls compile, so read types carefully. |
| homegroups/web       | plain JS, no types                                                        |
| regroup/web          | old TypeScript (Angular); check `regroup/web/AGENTS.md`                   |

## Repo-wide

- New source files ≤ 300 lines (pre-commit). Split oversized files by extracting modules.
- Commit scope names the product (`fix(regroup-mobile): ...`), per `scripts/git-hooks/commit-msg`.
- Coverage floors only go up.
- PRs land as squash merges.
- Cross-product flows go through recovery-api. See `contract-map-cross-product.md`.
