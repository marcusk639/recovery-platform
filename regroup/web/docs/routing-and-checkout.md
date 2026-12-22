# Regroup web: routes, services, checkout and account flows

Reference for changes to `regroup/web/src/app`. The short rules are in [`../AGENTS.md`](../AGENTS.md). What each
callable accepts and refuses is in [`../../../.claude/rules/regroup-callable-contracts.md`](../../../.claude/rules/regroup-callable-contracts.md).

## Callables

`CloudFunctionService` (`src/app/services/functions/cloud-function.service.ts`) wraps every callable the web uses. All
are implemented in `../../functions/` (same `phoenix-cleanhouse` project); change callable logic there, not here.

- Reachable from the UI: `createOperatorSubscription` (`BillingInfoComponent.buy()`, through `AuthService`),
  `getTierCatalog` (`TierCatalogService`), `createBillingPortalSession` (`MyAccountComponent.openBillingPortal`),
  `reactivateOperatorSubscription` (`PlanReactivateComponent`), `deleteAccount` (`AccountDeletionService`, and
  `AuthService`'s failed-signup cleanup) and `subscribeToNewsletter` (`SubscribeComponent`, on `/` and `/subscribe`,
  OD-11).
- Wrapped but with no UI caller: `updatePaymentInfo` (only `AuthService.updatePaymentInfo`, itself uncalled),
  `cancelUserSubscription`, `getPaymentMethod`, `verifyUserEmail`, `sendConfirmationEmail`. Billing self-service is
  delegated to the Stripe portal, so confirm that before wiring one up.

The former standalone `regroup-functions` repo is archived at `regroup/_legacy/regroup-functions`; do not edit it.

## Authentication

`AuthService` extends `BaseFirestoreService<User>` and manages Firebase Auth state. The `User` entity uses boolean flags
(`isAdmin`, `isGuest`, `isSuperAdmin`) and relational ids (`adminId`, `guestId`, `houseId`) to encode role membership.
`AuthGuard` protects `/my-account`. Auto-login calls `doAutoLogin()`, which sets Firebase persistence, then resolves
`onAuthStateChanged` to rehydrate the user from Firestore.

## Domain model

- **Operators** (admins) manage houses, rooms and residents.
- **Residents** (guests) live in houses and take part in chores, meetings and phases.
- **Subscription** billing (Stripe) is per operator; `OperatorSubscription` tracks Stripe customer and subscription ids
  on the `User` entity.
- Entities validate with `yup` (`src/app/entities/`).

## Services

| Service                  | Collection      | Purpose                                                                                    |
| ------------------------ | --------------- | ------------------------------------------------------------------------------------------ |
| `AuthService`            | `users`         | Auth state, login/signup, user CRUD                                                        |
| `HouseService`           | `houses`        | House lookup by id                                                                         |
| `SubscriptionService`    | `subscriptions` | Newsletter form only; signups go through the `subscribeToNewsletter` callable (OD-11)      |
| `TierCatalogService`     | —               | `getTierCatalog` callable, cached per session; prices, `trialDays`, `salesOpen`            |
| `ContactService`         | `contact`       | Contact form (field caps match the `contact` rule in `../../mobile/firebase/firestore.rules`) |
| `BetaService`            | `beta-users`    | Beta email allowlist (`beta-users/users`); injected into `SignupComponent`, never called   |
| `CloudFunctionService`   | —               | Wraps the callables (above)                                                                |
| `AppService`             | —               | App name and a `route()` navigation helper                                                 |
| `ModalService`           | —               | App-level modal state                                                                      |
| `LocalStorageService`    | —               | Browser localStorage wrapper                                                               |
| `AccountDeletionService` | —               | Re-auth + `deleteAccount` callable for `/delete-account` (below)                           |

`SubscriptionService`'s `housePrice` / `residentPrice` fields are leftovers that nothing reads; pricing comes from
`TierCatalogService`.

Prices, the trial length and the sales switch come only from the catalog (launch P5 Task 12). `OrderSummaryComponent`
takes `trialDays` as an input and shows no trial line without one; no template types a trial length
(`scripts/__tests__/trial-copy.test.mjs`). With `salesOpen: false`, the pricing page shows "Coming soon" in place of the
checkout link and `/signup` shows "Coming soon" in place of the picker and card form, so `createOperatorSubscription` is
never reached (the callable refuses on its own too). With the catalog unavailable, both show an error and no price.

## Routes and themes

Flat route structure in `app-routing.module.ts`. The default route (`/`) and `/theme-two` render `ThemeTwoComponent`.
The template's other demo pages (`theme-three` to `theme-six`, the blog pages, `reviews`, `faq`) redirect to `/`.
`ThemeOneComponent` is imported but has no route, so `/theme-one` falls through to the catch-all and renders
`ErrorComponent`. Auth-protected route: `my-account` (`AuthGuard`); `delete-account` checks the session itself.

- `/billing` redirects to `/my-account`, which hosts the Stripe billing portal.
- `{ path: '**', component: ErrorComponent }` must stay the last route. Without it an unknown URL makes the router
  throw; under SSR that throw escapes the Universal handler without a response. Before the catch-all and the render
  deadline existed, the `ssr` function then hung until it timed out.

### Opened from the app (`?from=app`)

The mobile app opens `/pricing` and `/my-account` in the system browser with `?from=app`
(`regroup/mobile/src/services/webBilling.ts`); it has no billing WebView. The flag survives `AuthGuard` → `/login` →
`/my-account` and pricing → `/signup`. `/signup` offers "Sign In" with or without it (AA-07): the link goes to
`/login?next=signup` with the plan (`houseType`, `tier`, `period`) and `from=app`, and `/login` with `next=signup`
returns to `/signup` with only those (`util/signup-return.ts` `loginReturnTarget`), where the signed-in checkout below
takes over; `/login`'s own "Sign Up" link carries the plan and `from=app` over too. That is how an existing account
opened from the app's "View plans", in a browser with no Firebase session, buys a plan. With the flag, a completed
signup checkout navigates to `/checkout-return?result=success`, and `my-account` shows "Return to Regroup"
(`/checkout-return?result=portal`) and keeps the flag in the portal's return URL. Without it nothing changes.

`/login`'s `next` has one allowlist, `loginReturnTarget` in `src/app/util/signup-return.ts`: `signup` (with the plan and
`from=app`) and `delete-account` (nothing carried), exact match only; anything else, an absolute URL or `//host`
included, goes to my-account, so `next` is no open redirect.

### Signed-in checkout (launch item M9)

On `/signup`, a signed-in, non-anonymous web user (`AuthService.signedInAccount`) skips the account step and the
email-in-use check and goes straight to the card step once a plan is chosen. `billing-info` then calls
`AuthService.subscribeExistingOperator`, which never creates or deletes an account (`subscribeOperator`'s
`cleanupOrphanedAccount` is for new signups only). The page mirrors the server's refusals from the stored record
(`accountNoticeFor`): a live plan, or an ended (`canceled` or `incomplete_expired`) tier plan still for sale, links to
`/my-account` (Reactivate lives there, and offers both statuses); an ended plan Reactivate can't restart goes to the
card step, and a resident or staff account is told to sign out and use another email. The server decides
(`createOperatorSubscription` reads the stored record; see the callable contracts rule); a refusal at the card step
shows its message, with the `/my-account` link for `details.reason` `plan-exists` / `plan-ended`. `?from=app` hands back
after checkout as for a new signup. Without `from=app` the success card names the email to sign in with and shows the
App Store and Google Play links (AA-18; `APP_STORE_URL` / `PLAY_STORE_URL` from `app-link-landing.component.ts`). No
welcome email is sent: checkout emails only `admin@regroup-app.com` (`createOperatorSubscription` in
`../../functions/src/callable/subscriptions.ts`, and the `sendSubscriptionUpdateEmail` trigger); nothing goes to the
operator. There is no browser e2e harness in `regroup/web` (Protractor is dead); Karma specs cover the page.

### App-link landing page

`/invite`, `/checkout-return` and `/app/**` (the paths `regroup/app-links.json` claims) render
`AppLinkLandingComponent`: one "Open in Regroup" button with the same route and query on `regroup-app://`
(`/checkout-return` → `app/checkout-return`) plus the store links. It only shows when the OS didn't open the app. An
invitation's token is in the fragment (`/invite#token=…`), which the server never receives: the server render of
`/invite` shows neither the button nor the incomplete-link message, and the browser render moves the token into
`regroup-app://invite?token=…`.

### Account deletion (owner request, 2026-11-29)

my-account's Privacy section links every signed-in account (operator in any plan state, staff, resident) to
`/delete-account` (`DeleteAccountComponent`). The page:

- lists what is deleted and what the house keeps (`delete-account.copy.ts`, written from
  `../../functions/src/accountDeletion/`; change it when the orchestrator changes);
- warns an operator that deleting closes the houses they own, shown when the stored user doc has a `subscriptionId` or
  `customerId` (the server's `hasSubscription`; its other test, owning a house by `ownerId`/`superAdminId`, isn't
  readable from the web, because house reads need a house claim);
- takes the password and asks for a second confirmation; then `AccountDeletionService.deleteMyAccount` re-authenticates
  (`reauthenticateWithCredential`, email + password), force-refreshes the token and calls `deleteAccount`, the same
  callable as mobile (it refuses a sign-in older than 300 s).

It mirrors mobile `services/account.ts`: after a failure it reloads the Auth user, treats `auth/user-not-found` as an
earlier deletion that succeeded, and signs out with "couldn't confirm" when it can't tell. Callable messages are shown
as text for `failed-precondition` (stale sign-in, unverifiable billing), `permission-denied` (demo account) and
`internal` with `details.partial`; anything else gets a generic message. Success signs out and lands on
`/account-deleted`. Web sign-in is email + password only (anonymous accounts can't delete; an account with no
`password` provider is told to email support).

`/delete-account` has no `AuthGuard`: the guard needs the `users` doc, and an account a partial deletion left without
it must still be able to retry. The component requires a signed-in, non-anonymous Auth user itself and sends anyone else
to `/login?next=delete-account`; `LoginComponent` returns there after sign-in. Specs: `account-deletion.service.spec.ts`,
`delete-account.component.spec.ts` (run locally with `--include`; CI only typechecks them).

### 3-D Secure (S4)

Stripe.js comes from the `js.stripe.com/v3` script tag in `index.html` (always the current v3); ngx-stripe 9 wraps it
with the @stripe/stripe-js 1.5 types, which predate `handleNextAction`, so
`src/app/services/stripe/card-authentication.ts` reaches the raw instance through `StripeService.getInstance()`.

- **Checkout:** when `createOperatorSubscription` refuses with `details.reason` `card-authentication-required`,
  `AuthService.checkout` shows the bank's step (`stripeCardAuthenticator`, Stripe.js `handleNextAction` on
  `details.clientSecret`) and calls again with `details.setupIntentId`. A failed or cancelled step rejects with Stripe's
  message or a fixed fallback (Stripe.js's own thrown errors are developer text: logged to the console, not shown) and
  makes no second call (nothing is charged).
- Once the server has handed over the step, a new signup's account is never deleted, whether the step or the second
  call failed (`CardAuthenticationFailure`, `isCardAuthenticationFailure`): a long step can leave a sign-in too old for
  `deleteAccount` (300 s), and a second call that failed ambiguously may have left a subscription the record doesn't name
  yet, which `deleteAccount` wouldn't cancel (the retry is refused as `unrecorded-subscription` instead). The account is
  kept, signed in, and `billing-info` retries it as an existing account (`accountKept`); if the session is gone it says
  "Your account was created. Sign in to finish choosing a plan." with a link to `/login?next=signup` and the plan.
- **Reactivate:** when the result carries `paymentAction.clientSecret` (first payment needs confirming; plan recorded
  `incomplete`), `PlanReactivateComponent` shows the step; a failure, or a result with no step, points to Manage Billing
  with Stripe's 23-hour deadline (the subscription then ends `incomplete_expired`, nothing charged).
- `CARD_AUTHENTICATION_REASON` and `NOT_CONFIRMED_MESSAGE` must equal `CARD_AUTHENTICATION_REASON`
  (`../../functions/src/api/cardValidation.ts`) and `CARD_NOT_CONFIRMED_MESSAGE` (`../../functions/src/api/checkoutCardSetup.ts`).
- Both are click handlers, so they never run under SSR. Karma specs cover them (`auth-service.service.spec.ts`,
  `plan-reactivate.component.spec.ts`); the bank's challenge itself has no automated browser test (coverage row
  SUB-112).
