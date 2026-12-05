---
name: regroup-new-callable
description: Scaffold a new Regroup Cloud Functions v2 callable following the current project pattern (Sentry-wrapped onCall, demo-account guard, Zod input, server-side authorization, deploy-list entry). Invoke with the function name as the argument, e.g. /regroup-new-callable archiveHouse.
---

> **Unit:** `regroup/` — all relative paths below resolve from there. From the repo root:
> `cd "${CLAUDE_PROJECT_DIR:-$(pwd)}/regroup"` first.

# New Callable Scaffold

Create a new callable in `functions/src/callable/<name>.ts`. Copy the shape of a recent callable
(`callable/paymentDisputeEvidence.ts`, `callable/previewRentCharges.ts`) rather than an old one, and
read `.claude/rules/regroup-callable-contracts.md`, `.claude/rules/regroup-paywall.md` and
`functions/CLAUDE.md` ("Demo account")
before deciding the guards.

## Argument

The new function's camelCase name (e.g. `archiveHouse`).

## Required pattern, in this order

1. **Imports.** `onCall` and `HttpsError` from `../util/sentry/https`, **never** from
   `firebase-functions/v2/https`: the wrapper reports server faults to Sentry, and
   `__tests__/util/sentryWiring.test.ts` fails on a direct import. `logger` from `firebase-functions`.
   Secrets from `../config` (`defineSecret`), passed in the `onCall` options.
2. **Demo account.** If the callable changes state or costs money, its first line is
   `refuseDemoAccount(request.auth);` (`../util/demoAccount`). Either way, classify the name in
   `__tests__/callable/demoAccountGuard.test.ts` (`REFUSED` or `ALLOWED`): the test fails on an
   unclassified callable.
3. **Auth guard.** `if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');`
4. **Input.** A Zod schema, parsed with `parseInput(schema, request.data)` from `../validation`,
   never `.parse()`. Unknown keys are stripped.
5. **Authorization from the server, never the client.** Use `request.auth.uid`, never a uid in the
   payload. House roles come from `house-roles` records and live claims
   (`util/houseRoles.ts`, `assertHouseMoneyStaff` in `util/houseAuth.ts` for money paths), never
   from `houses.ownerId` or `adminIds`.
6. **Entitlement.** Decide whether the paywall applies (`enforceHouseEntitlement`,
   `.claude/rules/regroup-paywall.md`). Payments, revocations, billing escape hatches and reads are
   deliberately ungated.
7. **Stripe before Firestore** when both change, and amounts in integer **cents**.
8. **Errors.** Rethrow `HttpsError` as is; map anything else to a sanitized message. Never pass a
   Stripe message to the client or log it. Log ids and codes only, no PII.

## Template

```typescript
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { z } from 'zod';
import { HttpsError, onCall } from '../util/sentry/https';
import { refuseDemoAccount } from '../util/demoAccount';
import { parseInput } from '../validation';

const {{functionName}}Schema = z.object({
  houseId: z.string().min(1),
  // TODO: fields for this callable
});

export const {{functionName}} = onCall(async (request) => {
  refuseDemoAccount(request.auth); // remove only for a read, and classify it ALLOWED
  if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');
  const uid = request.auth.uid;
  const input = parseInput({{functionName}}Schema, request.data);

  // TODO: authorize uid for input.houseId from house-roles / live claims

  try {
    // TODO: Stripe first (if any), then Firestore, in a transaction when the write depends on a read
    logger.info('{{functionName}}: done', { uid, houseId: input.houseId });
    return { ok: true };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    logger.error('{{functionName}}: failed', { uid, houseId: input.houseId, error });
    throw new HttpsError('internal', 'Something went wrong. Please try again.');
  }
});
```

## After scaffolding

1. Replace `{{functionName}}` everywhere.
2. Export it from `functions/src/index.ts`.
3. Add the name to `ALL_FUNCTIONS` in `scripts/deploy-batched.sh`
   (`__tests__/deployList.test.ts` checks the list equals the exports).
4. Classify it in `__tests__/callable/demoAccountGuard.test.ts`.
5. Write `functions/src/__tests__/callable/{{functionName}}.test.ts` first (TDD): unauthenticated,
   demo account, wrong house or role, bad input, success. Shape mocked docs the way their production
   writer writes them.
6. `npm test` and `npx tsc --noEmit` from `functions/`.
