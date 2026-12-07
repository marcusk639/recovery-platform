# React Native 0.88 upgrade: decision record

Upgrade of `homegroups/mobile` from React Native 0.72.9 to 0.88.2. Plan:
[`../superpowers/plans/2026-12-07-react-native-0.88-upgrade.md`](../superpowers/plans/2026-12-07-react-native-0.88-upgrade.md).
Regroup's record of the same upgrade, cited as **RG-DR**: `regroup/mobile/docs/build/react-native-0.88-upgrade.md`.
Kept current task by task; sections not yet reached say so.

## 1. Summary

In progress. Branch `chore/homegroups-mobile-rn-088`, from `main` at `b29c3c23`.

## 2. Baseline (RN 0.72.9, measured 2026-12-07 at `d4611f20`)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | 0 errors |
| `npx jest --ci` | 27 suites, 145 tests, all passing |
| Install | `npm ci --ignore-scripts && npx patch-package` (1 warning: the datetimepicker 7.6.2 patch on 7.7.0) |

Inventory of what the upgrade touches (`src/`, tests excluded):

| Pattern | Count | Why it matters |
| --- | --- | --- |
| Files importing RNFirebase, all namespaced | models 15, store/slices 21, screens 62, components 8, services 5 | Task 7 moves every one to the modular API |
| `.exists` read as a property | 97 reads in 30 files, 0 calls | A method since RNFB 22: the property is always truthy (RG-DR:654) |
| `KeyboardAvoidingView` | 23 files | Task 10 keyboard audit |
| RN `<Modal>` | 43 files | Edge-to-edge insets inside Android modals (RG-DR:1652) |
| `width: '100%'` | 42 occurrences | Collapsed cards under the new layout engine (RG-DR:1620) |
| Negative `zIndex` | 2 | Drawn behind the screen under Fabric (RG-DR:1627) |
| `react-native-vector-icons` imports | 116 files | Task 4 |
| `@react-navigation/stack` imports | 92 files | v7 JS stack needs gesture-handler at the root |

## 3. Characterization (Task 1)

The operation-log harness is copied unchanged from Regroup (`__mocks__/firebase-modular/`, 14 files). Both API shapes
write the same normalized log, so a suite written against the namespaced code must pass byte-for-byte after the
modular migration. Suites opt in per file (`jest.mock('@react-native-firebase/<pkg>', () => require(<harness>))`);
the global mocks in `jest.setup.js` are unchanged.

## 4. Versions

Not yet reached (Task 2).

## 5. Deviations from the plan

None yet. Executor rulings are in the run ledger and are copied here at the end.

## 6. Verification

Not yet reached.

## 7. Risks

Not yet reached.

## 8. Rollback

Revert the squash commit. No store build has shipped, so there is no installed base to migrate.

## 9. Follow-ups

Not yet reached.
