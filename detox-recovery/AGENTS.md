# detox-recovery (NextStep Recovery)

Next.js 15 App Router site (React 19, TypeScript strict, Tailwind) for non-clinical peer-support detox navigation: marketing pages plus lead capture. Production is https://nextsteprecovery.io on Firebase App Hosting (backend `nextstep-recovery`, project `nextsteprecovery-1d5c2`, `us-central1`). No database and no CMS; it talks to other products only through recovery-api, and that path is disabled today.

## Commands

Run from `detox-recovery/`.

```bash
npm ci
npm run dev              # http://localhost:3000
npm run typecheck        # tsc --noEmit (CI)
npm test                 # Jest (CI runs npm test -- --forceExit)
npx jest __tests__/components/ContactForm.test.tsx   # one file
npm run test:coverage    # coverage floor in jest.config.ts
npm run lint             # ESLint (not run in CI)
npm run build            # production build
npm run pdfs             # regenerate the PDF products (scripts/generate-pdfs.mjs)
npm run setup:env        # create .env.local from env.example
npm run verify:services  # smoke-test the external service credentials
```

Deploy (production, owner approval only): `firebase deploy --project nextsteprecovery-1d5c2`. There is no `.firebaserc`. Secrets setup and smoke tests: `docs/operations/deployment.md`.

## Layout

- `app/`: pages (one directory per route) and the two API routes, `app/api/contact/route.ts` (Resend email) and `app/api/subscribe/route.ts` (MailerLite group chosen by a `tag` field).
- `lib/`: all site content as typed static data, plus the abuse-protection primitives:
  - `services-data.ts` (`SERVICE_TIERS`), `consulting-data.ts` (`B2B_OFFERS`), `products-data.ts` (`PRODUCTS`).
  - `referral-conditions.ts` (`REFERRAL_CONDITIONS`, rendered by `ReferralTriggers`).
  - `scope-of-practice.ts` (`CAN_HELP_WITH` / `CANNOT_HELP_WITH`, rendered by `TrustSignals` and `WhatICanHelp`).
  - `abuse-protection.ts` (`checkOrigin`, `checkRateLimit`, `checkHoneypot`).
- `middleware.ts`: a second, per-path rate limit on the two API routes (in-memory, single instance).
- `components/`: by domain (`home/`, `services/`, `consulting/`, `contact/`, `resources/`, `nav/`, `forms/`); shared primitives in `components/ui/`.
- `__tests__/`: mirrors the source (`api/`, `components/`, `lib/`, `pages/`), jsdom environment. API tests mock `resend` and `global.fetch`.
- `apphosting.yaml`: runtime env vars and secret references (names only).

## Conventions and invariants

- **Non-clinical scope.** Copy and UX must never imply medical advice, diagnosis or treatment. Conditions in `REFERRAL_CONDITIONS` always point to emergency or medical care, never to site services. Editing `scope-of-practice.ts` is a clinical-safety change; `__tests__/lib/scope-of-practice.test.tsx` keeps both components rendering every item.
- **Every POST route calls, in this order, before any handler logic:** `checkOrigin` (403), `checkRateLimit` (429 with `Retry-After`), parse the JSON body, `checkHoneypot` (silent `200 { success: true }`). Skipping one is a security regression.
- **Every user-facing form renders `<HoneypotInput />`** from `components/forms/HoneypotInput.tsx`.
- **Silent success is deliberate:** a honeypot trip, a missing Resend/MailerLite env var and a MailerLite duplicate all return `200 { success: true }`. Don't "fix" the honeypot drop by returning 400; it defeats the anti-bot design. Contract: `docs/technical/api.md`.
- **CTA links come from `NEXT_PUBLIC_*` env vars** read at module load with a `?? "#"` fallback. A new CTA adds its variable to `env.example` and reads it in the data file.
- **Paid PDFs sell through Lemon Squeezy** (`NEXT_PUBLIC_LEMONSQUEEZY_*`), which handles checkout, tax and file delivery. Stripe payment links (plain URLs, no Stripe.js) are for services and donations; never create one for a PDF.
- A product that isn't deliverable yet gets `availability: "coming-soon"`; `ProductCard` then renders a disabled "Available soon" button.
- `components/ui/Button` always renders a Next.js `Link`, not a `<button>`.
- `/contact?interest=<value>` pre-fills the contact form (`ContactForm`'s `defaultInterest`); B2B CTAs in `consulting-data.ts` encode it in `ctaHref`.

## Disabled integrations

`app/api/contact/route.ts` can send a referral to recovery-api for the interests in its `INTEREST_TO_APP` map. It is off on purpose: `fireReferral` no-ops while `RECOVERY_API_URL` and `RECOVERY_API_KEY` are unset, and they stay commented out in `apphosting.yaml` pending a partner agreement. Don't enable it without explicit instruction; the runbook is `../docs/ecosystem/referral-enablement.md`.

- When enabled, detox calls the `createReferral` callable as app-id `nextstep-recovery` with system uid `detox-anon` (no user accounts here), sending `X-Service-Key`, `X-App-Id` and `X-User-Uid`. `toApp` goes as a display name; recovery-api resolves it through its registry.
- The email and the referral run in `Promise.allSettled` and are both awaited; a referral failure is logged and never fails the response. **Don't change it to `void fireReferral(...)`**: App Hosting (Cloud Run) throttles CPU after the response, so a fire-and-forget request can be cut off. Rationale: `docs/technical/architecture.md`, "Referral Routing".

## Gotchas

- `.github/` inside this directory (a `ci.yml` and `CODEOWNERS`) does nothing: GitHub reads only the repo root's `.github/`. The real CI job is `detox-recovery` in `../.github/workflows/ci.yml`.
- `firebase.json`'s App Hosting `ignore` list keeps docs, tests, scripts and agent files out of the upload. Add new non-runtime top-level files there.
- `docs/_archive/` and `_legacy/` are historical; current business context is `docs/go-to-market/`.

## Before you finish

- `npm run typecheck && npm test` (what CI runs), and `npm run lint`.
- The Jest coverage floor (90/78/92/90 statements/branches/functions/lines) is a ratchet: raise it, never lower it.

## More detail

- `docs/technical/development.md`: local setup and env vars, before first run.
- `docs/technical/api.md`: request and response contracts of both API routes, before changing one.
- `docs/technical/architecture.md`: rendering, data flow and the referral design.
- `docs/technical/pdf-delivery.md` and `docs/operations/manual-tasks/2026-05-23-lemon-squeezy-migration.md`: PDF products and Lemon Squeezy.
