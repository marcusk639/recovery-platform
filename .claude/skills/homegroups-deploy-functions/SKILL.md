---
name: homegroups-deploy-functions
description: Build, type-check, and deploy only changed Cloud Functions with pre-deploy validation
disable-model-invocation: true
---

> **Unit:** `homegroups/` — all relative paths below resolve from there. From the repo root:
> `cd "${CLAUDE_PROJECT_DIR:-$(pwd)}/homegroups"` first.

# Deploy Cloud Functions

Deploy only changed Cloud Functions with pre-deploy validation.

## Steps

1. **Build and type-check**:

   ```bash
   cd functions && npm run build
   ```

   If build fails, stop and report errors.

2. **Run unit tests**:

   ```bash
   cd functions && npm test
   ```

   If tests fail, stop and report failures.

3. **Preview the deploy**:

   ```bash
   cd functions && npm run deploy:batch:dry
   ```

   `npm run deploy:changed` only lists changed functions and deploys nothing
   (`scripts/deploy-functions.sh --changed` exits after listing), so don't use it to deploy.

4. **Deploy changed functions in batches** (production `recovery-connect-cad4b`, live Stripe; confirm with the user first):

   ```bash
   cd functions && npm run deploy:batch
   ```

   If a batch fails (Cloud Run CPU quota is the usual cause), resume with `npm run deploy:from -- <N>`,
   or deploy named functions with `bash ../scripts/deploy-functions.sh --only fn1,fn2`.
   Don't fall back to `npm run deploy`: it deploys every function at once and hits the quota.

5. **Report results**: Show which functions were deployed and any warnings.

## Important

- Never deploy if build or tests fail
- Every deploy here is a production deploy: confirm with the user before step 4
- See `homegroups/functions/AGENTS.md` (Commands) for the full deploy script list
