# docs/

Cross-product documentation: the ecosystem, launch readiness across products, CI, and platform-wide plans and reviews. Each product keeps its own docs in `<product>/docs/`; start from [INDEX.md](INDEX.md), which maps tasks to docs in every product.

## Layout

- `INDEX.md`: task-to-doc map for agents. Add a row when you add a doc someone will need to find.
- `ecosystem/`: how the products relate: `product-map.md`, `integration.md` (recovery-api calls), `referral-enablement.md`, `vocabulary.md`, `vision.md`.
- `go-to-market/`: ecosystem-level launch, monetization and roadmap; `go-to-market/README.md` is the entry point. Product-level GTM lives in `<product>/docs/go-to-market/`.
- `ci/`: `pr-review.md` (the review bot) and `debug-ssh.md`. Current; keep them in step with `.github/workflows/`.
- `testing/`, `e2e/`: cross-product E2E guides and plans, each verified at a stated commit and date.
- `launch-readiness/`: launch roadmaps, runbooks, and dated `plan-*` and `ledger-*` files from `/launch-readiness-plan` runs.
- `plans/`, `reviews/`, `research/`, `superpowers/`: dated plans, specs, audits and research.
- `strategy/`: superseded by `go-to-market/` (see each file's `superseded_by`).
- `_archive/`: retired docs.

## Conventions

- **Dated files are historical records:** anything with a date in its name or header (plans, specs, ledgers, reviews, audits, research, `superpowers/`, `_archive/`). Don't rewrite them to match today's code, and don't "fix" their links to renamed files. If one is wrong in a way that misleads, add a dated note at the top or write a new doc that supersedes it.
- Docs that describe current behaviour (`ecosystem/`, `ci/`, `go-to-market/README.md`, runbooks) are maintained in place: update them in the same change as the code they describe.
- Frontmatter, where a doc has it (`status`, `last_verified`, `sources`, `superseded_by`), stays accurate: bump `last_verified` only after checking the doc against code.

## Where new docs go

- One product only: `<product>/docs/` (`technical/`, `operations/`, `product/`, `go-to-market/`, `plans/`), not here.
- Spans products or the recovery-api contract: `ecosystem/`. CI or review tooling: `ci/`.
- A plan, review or audit: the matching folder, named `YYYY-MM-DD-<topic>.md`.
- A directory's agent rules: its `AGENTS.md`, not a doc here.
