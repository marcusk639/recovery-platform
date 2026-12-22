# .github/

GitHub Actions for the whole monorepo, plus the helper scripts they call (`scripts/`). Only this root `.github/` runs; a `.github/` inside a package (e.g. `detox-recovery/.github/`) is ignored by GitHub.

**Get the owner's confirmation before changing anything here.** Workflows hold production Stripe keys, deploy-adjacent checks and the gates every PR relies on.

## Workflows

| File                        | Trigger                                    | What it does                                                                                                                                                                       |
| --------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`                    | every PR, push to main                     | Typecheck and tests per package, Firestore/Storage rules tests, regroup portal browser tests (only when `changes` sees portal paths), the pr-review kit validation, Android builds |
| `test-tamper.yml`           | PR opened/synced/labeled                   | Re-runs `.claude/agent-gates/verify-diff.sh` from the base commit on the PR's own diff; the `test-change-approved` label skips it                                                  |
| `claude-code-review.yml`    | PR opened/synced/ready                     | Advisory pr-review-kit review. Comments only: never approves or blocks. How it works: `../docs/ci/pr-review.md`                                                                    |
| `claude.yml`                | `@claude` in an issue, comment or review   | Interactive agent; it verifies only through `scripts/claude-verify.sh <package>`                                                                                                   |
| `regroup-payment-suite.yml` | nightly, manual                            | `npm run test:payments` in `regroup/e2e` against emulators and a dedicated Stripe CI sandbox                                                                                       |
| `regroup-launch-check.yml`  | daily, manual                              | Read-only checks of production (web and live Stripe); red by design while launch tasks are open                                                                                    |
| `stripe-webhook-drift.yml`  | daily, manual, push to main on its sources | Compares live and staging Stripe webhook endpoints with `regroup/e2e/src/stripeWebhooks.ts`; read-only                                                                             |

## Merge gating

- Branch protection on `main` requires a PR but no status checks, so nothing blocks a merge mechanically (checked with `gh api repos/marcusk639/recovery-platform/branches/main/protection`, 2026-12-22). The rule is still: update the PR from main, and merge only when every check on the current head is green.
- **0 check runs is not green.** A PR retargeted after its last push (e.g. a stacked PR whose base merged) gets no CI; push again after retargeting.
- `homegroups-maestro-smoke` uses `continue-on-error`, so it can't fail a run. `regroup-launch-check` and `regroup-payment-suite` are expected red until their open rows close; read the job summary, not the colour.

## Conventions

- Keep each CI job's commands in step with its package's `package.json` scripts, and `scripts/claude-verify.sh` in step with `ci.yml` (its header says so).
- Every checkout sets `persist-credentials: false`; `ci.yml` permissions stay read-only. `e2e-fix/*` branches are agent-authored and must never reach a secret-bearing job: the review, `@claude` and Maestro jobs skip them.
- `firebase-tools` is pinned through `FIREBASE_TOOLS_VERSION` in `ci.yml` and `regroup-payment-suite.yml`; move both together.
- The pr-review kit is pinned by full commit SHA in two `uses:` lines of `claude-code-review.yml`; move both together. The `pr-review-checks` job runs the kit's `validate` against that pin.
- Live Stripe keys are secrets of the `stripe-live` environment, which admits only `main`. Never make one a repository secret: any workflow on any branch can read those. Secret names and scopes: `../regroup/docs/operations/environment-and-secrets.md`.
- Mobile installs on Linux use `npm ci --ignore-scripts && npx patch-package` (postinstall runs CocoaPods).
- Maestro may drive only emulator/staging e2e builds, never a build whose Firebase config is production; that is why `regroup-android-build` is build-only.

## Before you finish

- After editing a workflow: `bash .github/scripts/verify-workflow-hardening.sh` (asserts the hardening rules above; runs actionlint when installed) and `bash .github/scripts/verify-workflow-hardening.test.sh`. CI does not run them.
- Push and watch the PR's checks actually start; see "0 check runs" above.

## More detail

- `../docs/ci/pr-review.md`: the review bot, its config in `../.pr-review/`, and the kit pin. Read before touching `claude-code-review.yml`.
- `../docs/ci/debug-ssh.md`: SSH debugging of the Claude workflows, and which branches never get a session.
