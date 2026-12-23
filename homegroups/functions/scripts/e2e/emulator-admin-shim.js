/**
 * Preloaded into the functions emulator's workers only (NODE_OPTIONS in
 * functions/.secret.local, written by write-emulator-secrets.js). Never part of
 * a deploy.
 *
 * Why: the functions emulator wraps firebase-admin in a proxy whose getter
 * returns `admin.firestore.bind(admin)` (firebase-tools
 * lib/emulator/functionsEmulatorRuntime.js, Proxied.getOriginal). A bound
 * function has none of the original's properties, so under the emulator
 * `admin.firestore.FieldValue` and `admin.firestore.Timestamp` are undefined,
 * and the ~240 places that use them (the Stripe webhook's event lock among
 * them) throw. In production there is no proxy and they work.
 *
 * Fix: bound functions keep the original's own enumerable properties, which
 * restores `admin.firestore.FieldValue` etc. Bound functions normally have no
 * such properties, so nothing else changes. The lasting fix is importing from
 * "firebase-admin/firestore" in the functions code.
 */
'use strict';

const originalBind = Function.prototype.bind;

// eslint-disable-next-line no-extend-native
Function.prototype.bind = function bindKeepingStatics(...args) {
  const bound = originalBind.apply(this, args);
  for (const key of Object.keys(this)) {
    if (!(key in bound)) bound[key] = this[key];
  }
  return bound;
};
