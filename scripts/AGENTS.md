# scripts/

Repo-wide tooling: the versioned git hooks and their installer, the session-start check, and the Regroup E2E emulator launcher. The test-tamper gate the hooks and CI call lives at `../.claude/agent-gates/verify-diff.sh` and is covered here too.

## Commands

Run from the repo root.

```bash
./scripts/install-git-hooks.sh            # copy scripts/git-hooks/* into the git hooks dir (once per clone, and after a hook change)
bash scripts/session-check.sh             # advisory: hooks installed and current, rule frontmatter, node_modules present
./scripts/test-prep.sh                    # Regroup emulators + recovery-api directory emulator, seeded for Maestro; Ctrl-C stops them
.claude/agent-gates/verify-diff.sh --staged       # test-tamper gate on the index (what pre-commit runs)
.claude/agent-gates/verify-diff.sh origin/main    # working tree vs a base ref
.claude/agent-gates/verify-diff.sh <base> <head>  # two commits, no working tree (what CI runs, with the base copy of the script)
bash .claude/agent-gates/tests/verify-diff.test.sh   # the gate's own tests; run after editing verify-diff.sh
```

## What the hooks enforce

- **pre-commit** (staged changes):
  - Secret scan, blocking: Stripe (`sk_live_`, `sk_test_`, `rk_live_`, `whsec_`), Anthropic, OpenRouter, AWS, GitHub tokens, private keys, and `AIza` keys outside the exact-path allowlist of public-by-design Firebase/Maps client config. Test files and `env.example` files are exempt.
  - 300-line ratchet: a new `.ts/.tsx/.js/.jsx` file over 300 lines is blocked; a modified legacy file over 300 only warns. Configs, `public/`, `dist/`, `build/`, `.next/` and minified bundles are excluded.
  - Test-tamper gate (`verify-diff.sh --staged`): blocks deleted test files, tests renamed to a path no runner picks up, added `.skip`/`.only`/`.todo`/`xit`/`xdescribe`, assert-true assertions, a net drop in test cases (renames included), and any `.snap` change. Test paths include `__tests__/`, `src/tests/` and `maestro/`.
- **commit-msg:** rejects only the bare scopes `mobile`, `web` and `functions`, and suggests `<product>-<scope>`. Other scopes, and messages without a scope, pass. CI does not re-check this.
- **pre-push:** runs `npm test` in each changed package among `recovery-api`, `detox-recovery`, `homegroups/functions`, `regroup/functions` and `regroup/portal` (also when `regroup/mobile/src/` changes, since the portal bundles it). Changes come from the pushed refs, not the checked-out branch; deletions test nothing; a ref other than the checked-out commit is left to CI, because tests run on the working tree. A package without `node_modules` is skipped with a warning. A pass is cached per HEAD SHA.

## Conventions

- **Edit `scripts/git-hooks/`, never `.git/hooks/`.** The installed copies are overwritten on install, and session-check warns when they drift from `origin/main`.
- All worktrees share one hooks directory, so installing from a branch's worktree changes every checkout. Install from current main unless you are testing a hook change.
- Machine-local pre-commit additions go in `.git/hooks/pre-commit.local` (untracked, never blocks). Don't append to the installed hook: code after its `exit 0` never runs.
- Widen the secret allowlist only by exact path, and only for client config that ships in an app or bundle.
- `session-check.sh` runs at every agent session start: keep it under about a second, and it must always exit 0.
- The test-tamper gate lives outside agent tooling on purpose: an in-process agent hook can be raced by the agent's first tool call, a git hook and CI cannot. Don't move its checks into an agent hook.
- A PR that changes `verify-diff.sh` is still judged by the base commit's copy in CI; the new version applies once merged.

## Gotchas

- `--no-verify` bypasses all three hooks, but CI's test-tamper workflow re-runs the gate on the PR. Only the `test-change-approved` label skips it there; say in the PR description which test changes are intended.
- During a merge of `origin/main`, the gate notes (doesn't count) findings on paths staged exactly as main has them. Merging any other branch is fully gated.
- `test-prep.sh` needs JDK 21+ (it picks Homebrew's `openjdk@21` if the default is older) and uses only `demo-*` projects. Point Maestro only at the `E2EEmulator` build, never Debug or Release: those use real Firebase. Details: `../regroup/mobile/maestro/README.md`.

## Before you finish

- Hook change: run the hook by hand against a staged change (`bash scripts/git-hooks/pre-commit`), then reinstall from this checkout only while testing.
- Gate change: `bash .claude/agent-gates/tests/verify-diff.test.sh`.
