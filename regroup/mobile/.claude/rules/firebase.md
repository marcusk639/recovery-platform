---
description: Collection refs, timestamps, transactions, React Query, security rules
paths: 'src/**/*.{ts,tsx},firebase/**'
---

# Firebase / Firestore Patterns

## Modular API only

RNFirebase 26 (since the RN 0.88 upgrade) has only the modular API. Import functions from the package and pass the instances exported by `firebase-setup.ts` (`firestore`, `auth`, `functions`, `storage`, `messaging`). The namespaced forms (`firestore().collection(...)`, `firestore.collection(...)`, `FirebaseFirestore.*`, default imports) no longer exist, and `tsc` rejects them. One exception still works: the `Functions` instance keeps its `httpsCallable(name)` method (26.4.1 types it on `Functions`, and the modular `httpsCallable(functions, name)` just calls it), so `services/houseTiers.ts`'s `functions.httpsCallable('myHouseTiers')` type-checks and runs; the portal's `adapter/firebase-setup.ts` shims that method. New code uses the modular form below.

```ts
import { collection, doc, getDoc, query, where, orderBy, limit } from '@react-native-firebase/firestore';
import { firestore } from '../../firebase-setup';
```

`snapshot.exists()` is a method, not a property.

## Collection References

Export collection refs as module-level constants from their owning service file. Never construct `collection(firestore, 'guests')` inline elsewhere.

```ts
// src/services/guest.tsx — define once
export const guestCollection = collection(firestore, 'guests');

// elsewhere — import, don't reconstruct
import { guestCollection } from '../services/guest';
```

Subcollections are accessed dynamically via the parent doc path:

```ts
collection(doc(collection(firestore, 'houses'), houseId), 'votes');
```

## Timestamps

- **Writes** — `serverTimestamp()` (from `@react-native-firebase/firestore`) for audit fields (`createdAt`, `lastUpdated`, `loggedAt`). A client-chosen time that is sorted or range-queried is written as `Timestamp.fromDate(date)`, never an ISO string: Firestore orders every string above every Timestamp, so mixing the two in one field breaks `orderBy` (see #168, `payments.createdAt`). Keep ISO strings only for display-only values, and only where that field is a string everywhere.
- **Reads** — Always use the `.toDate()` fallback: Firestore timestamps may arrive as `Timestamp`, plain `{ seconds, _seconds }`, or `Date` depending on cache state:

```ts
timestamp: doc.data().timestamp?.toDate?.() || doc.data().timestamp;
```

## Error Handling in Services

Every service function touching Firestore:

```ts
try {
  // Firestore operation
} catch (error) {
  logException(error); // Sentry via src/util/logging.ts
  throw new Error('User-friendly message');
}
```

Never swallow Firebase errors. Never use `console.error`.

## Transactions & Batches

- **Transactions** (`runTransaction(firestore, async tx => …)`) — read-modify-write that must be atomic (vote tallying, stat merging). Include retry logic with exponential backoff for `'aborted'` / `'failed-precondition'`.
- **Batch writes** (`writeBatch(firestore)`) — multiple atomic writes without reads (creating a house with admins, bulk EES records). Max 500 ops per batch.
- Prefer transactions when the write depends on current document state.

## Cloud Functions

```ts
import { httpsCallable } from '@react-native-firebase/functions';
import { functions } from '../../firebase-setup';

const response = await httpsCallable(functions, 'createPaymentIntent')({
  guestId,
  houseId,
  amount,
});
return response.data;
```

`callHttpsFunction` wrapper in `firebase-setup.ts` is also acceptable — be consistent within a service file. Cloud Functions live in `../functions/` (sibling directory within the recovery-platform monorepo).

## React Query Patterns

Query files in `src/state/queries/` must follow:

1. **Key factories** — `keys` object at top of each query file:

```ts
export const activityKeys = {
  all: ['activities'],
  lists: () => [...activityKeys.all, 'list'],
  list: (filters) => [...activityKeys.lists(), filters],
};
```

2. **staleTime** — Activities/Guests: `30000` (30s). Houses: `60000` (60s).

3. **Optimistic updates** — snapshot in `onMutate`, rollback in `onError`, invalidate in `onSettled`.

4. **enabled guards** — `enabled: !!guestId && !!houseId`

## Offline Support

There is no offline write queue (`offlineQueue.ts` no longer exists). Network errors surface as `error.code` `'unavailable'` or `'deadline-exceeded'`. `firebase-setup.ts` sets no persistence option (only `ignoreUndefinedProperties`), so the native SDK's default cache applies.

## Security Rules

Rules: `firebase/firestore.rules`. Tests: `firebase/__tests__/firestore.rules.test.ts`. **Always update tests when modifying rules.**

Key conventions:

- Helpers at top: `signedIn()`, `isHouseAdmin()`, `isHouseGuest()`, `isAdmin()`, `isSameUser()`
- `isAdmin()` covers both `admin` and `superAdmin` — use it, never check individual roles
- Ownership for subcollections: use `get()` to resolve parent doc's `userId`, not path params alone
- Governance docs (votes): `allow update, delete: if false` — explicitly immutable
- Server-only collections (webhookEvents): `allow read, write: if false`
- Oxford writes gated by `houseOxfordActive(houseId)` helper
- The shared App Review demo account is `isDemoAccount()` (the server-set `demo: true` claim only, never its email, which its users can change): its house roles count only in `isDemoHouse` houses, and it may not change `users/{uid}.email`. Keep that helper as short as it is: it runs inside every house-role check, and the guest rules sit at the 1000-expression limit (`guestShadow.rules.test.ts`). The app's own demo popovers (`src/util/user.ts` `isDemo`) still go by the email
- `users/{uid}.messagingTokenAddedAt`: when written, must be a timestamp no later than `request.time` (create and update); it may be removed. A future stamp would let a stale copy keep a token; an older one or none only weakens the writer's own doc. Profile saves strip it (`updateOptionalInfo`), and sign-up's whole-doc `setDoc` drops it. The app stamps it with `serverTimestamp()` when it adds a push token; the functions' push token backstop (M8) trusts it to tell which account registered a token last. Don't give the `User` entity a default for it: `createUser` writes the whole entity
- `claims-updates/{uid}`: server-stamped after every claims change, readable by its own account only; `src/services/claimsUpdates.ts` listens and force-refreshes the ID token (S5). The refresh is cooperative: a modified client can use its old token until it expires (up to an hour)

Storage rules: `firebase/storage.rules`, tests in `firebase/__tests__/storage*.rules.test.ts`. Every write rule starts with `notDemo()` (the demo account never uploads or deletes). `users/{uid}/avatar` is read and written by its owner only (others show the stored download URL): the profile form (`screens/Profile/EditUserInfoForm.tsx`, `profileAvatar.ts` `avatarForSave`) uploads a newly picked photo there with `uploadUserAvatarAndGetUrl` and saves the URL, with a `v=` version parameter so a replaced photo is a new URL past the one-year cache, to the users, guests and admins docs; a failed upload saves nothing and says so, and removing the photo deletes the file once the profile saved (`deleteRemovedAvatar`, best effort). Older builds saved the phone's file path; a re-save leaves an unchanged stored value alone, and `RatsAvatar` shows the initials for any image that fails to load. Chore photos live at `houses/{houseId}/chore-evidence/{uid}/{file}`: written only by that resident while holding the house's guest claim, read by house members (`services/storage.tsx` `uploadChoreEvidencePhoto`). Images only, with a size cap, on every image path.

## Pagination

Cursor-based: `query(ref, ...constraints, startAfter(cursor), limit(pageSize + 1))`. The `+1` detects whether more pages exist. Pair with `useInfiniteQuery` and `getNextPageParam: (lastPage) => lastPage.nextCursor`.

## Real-Time Listeners

`onSnapshot()` for live data (chat, guest status). Always return and call the unsubscribe function on unmount or subscription change. Handle errors in the error callback.

## Gotcha: Emulator Host

Firebase emulator must connect to `127.0.0.1`, not `localhost` (IPv6 issues on macOS). See `src/config/firebase-emulator.ts`.
