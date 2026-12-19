import React, { useCallback } from 'react';
import { Alert } from 'react-native';
import { withFormik } from 'formik';
import { useSelectedGuest } from '../../hooks/useSelectedGuest';
import { useGuests, useUpdateGuest } from '../../state/queries/guestQueries';
import { useMayEditGuestMoney } from '../../state/queries/houseTierQueries';
import GuestUpdateFormView from './GuestUpdateFormView';
import { Guest } from '../../entities/Guest';
import {
  choreFeeCreditWarning,
  GuestFormValues,
  guestMoneyUpdate,
  guestToFormValues,
} from './guestFormValues';
import { Guests } from '../../types';
import type { MoneyEdits } from '../../services/guest';
import { logException } from '../../util/logging';
import { asCents, formatCents } from '../../util/money';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';

export interface GuestUpdateProps {
  guest: Guest;
  guests: Guests;
  updateGuest: (
    guest: Partial<Guest>,
    authoritativeFields?: ReadonlyArray<keyof Guest>,
    moneyEdits?: MoneyEdits,
  ) => any;
  navigation: NativeStackNavigationProp<RootStackParamList>;
  /** Manager or above: the rules refuse anyone else's rentOwed/choreFees change. */
  canEditMoney?: boolean;
  /** Only the balance fields (the profile's Balance edit). */
  moneyOnly?: boolean;
  /** Called after a save went through. */
  onSaved?: () => void;
}

type SaveArgs = {
  payload: Partial<Guest>;
  authoritativeFields: ReadonlyArray<keyof Guest>;
  moneyEdits: MoneyEdits;
};

/**
 * Saves, and when the balance moved since the form opened (a payment or a rent
 * charge landed) says what it is now and asks before saving the typed figure
 * against it (rent spec §4.6). Confirming re-runs the save from the new balance.
 */
async function saveGuest(
  props: GuestUpdateProps,
  args: SaveArgs,
  setStatus: (status: object) => void,
): Promise<void> {
  try {
    await props.updateGuest(args.payload, args.authoritativeFields, args.moneyEdits);
    setStatus({ succeeded: true });
    props.onSaved?.();
  } catch (err) {
    // status is rendered nowhere (see validate above), so say it here. A refusal by the
    // rules is not worth retrying: below a manager, rent and balances can't be changed.
    logException(err, 'GuestUpdateForm: save failed');
    const changed = err as { kind?: string; field?: keyof MoneyEdits; currentCents?: number };
    const code = String((err as { code?: unknown })?.code ?? '');
    const field = changed?.field;
    const edit = field ? args.moneyEdits[field] : undefined;
    if (changed?.kind === 'balance-changed' && typeof changed.currentCents === 'number' && field && edit) {
      const label = field === 'choreFees' ? 'Chore fees are' : 'Rent owed is';
      const typed = formatCents(asCents(edit.to));
      const now = changed.currentCents;
      const retry: SaveArgs = {
        ...args,
        moneyEdits: { ...args.moneyEdits, [field]: { from: now, to: edit.to } },
      };
      Alert.alert(
        'The balance changed',
        `${label} now ${formatCents(asCents(now))}, probably from a payment or a rent charge. Save ${typed} anyway?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: `Save ${typed}`, onPress: () => saveGuest(props, retry, setStatus) },
        ],
      );
    } else {
      Alert.alert(
        'Not saved',
        code.endsWith('permission-denied')
          ? "You don't have permission to make this change to this resident."
          : "Couldn't save these changes. Check your connection and try again.",
      );
    }
    setStatus({ failed: true });
  }
}

const GuestUpdateForm = withFormik<GuestUpdateProps, GuestFormValues>({
  enableReinitialize: true,
  // rentOwed/choreFees are stored in cents but edited in dollars — see
  // guestFormValues.ts. Passing the guest through unconverted is what made an
  // operator typing "500" set a $5.00 balance.
  mapPropsToValues: ({ guest }) => guestToFormValues(guest),
  // Formik's own channel. `status` is rendered nowhere in this app — all three
  // pre-existing setStatus calls on this form were already going nowhere — but
  // `errors[field]` is rendered inline with a red border by RatsTextInput,
  // which this form already uses for these fields. Returning a non-empty
  // object here also stops Formik calling handleSubmit at all.
  //
  // withFormik wires this as validate(values, props) — see formik 2.4.9
  // formik.cjs.development.js:1471 — and SUBMIT_ATTEMPT marks every field
  // touched, which is the gate RatsTextInput:423 needs before it renders.
  validate: (values: GuestFormValues, props: GuestUpdateProps) => {
    const result = guestMoneyUpdate(props.guest, values);
    if (result.ok) {
      return {};
    }
    const errors: Record<string, string> = {};
    for (const field of result.malformedFields) {
      errors[field as string] = 'Enter an amount like 1234.56';
    }
    return errors;
  },
  handleSubmit: async (values, { props, setStatus, setSubmitting }) => {
    setStatus({});
    setSubmitting(true);
    try {
      const result = guestMoneyUpdate(props.guest, values);
      // Defence in depth, deliberately redundant with validate above. It is
      // load-bearing if anyone later sets validateOnChange: false, adds a
      // validationSchema that deep-merges over this result, or reaches
      // submitForm down a path that skips validation. It is also what narrows
      // the type. Deleting this guard is a compile error, not a test failure,
      // because payload does not exist on the ok: false arm.
      if (!result.ok) {
        setSubmitting(false);
        return;
      }
      const args: SaveArgs = {
        payload: result.payload,
        authoritativeFields: result.authoritativeFields,
        moneyEdits: result.moneyEdits,
      };
      // OD-4: lowering chore fees leaves a rent credit in place; say so first.
      const creditWarning = choreFeeCreditWarning(props.guest, result.moneyEdits);
      if (creditWarning) {
        Alert.alert('Rent credit', creditWarning, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save', onPress: () => saveGuest(props, args, setStatus) },
        ]);
        return;
      }
      await saveGuest(props, args, setStatus);
    } finally {
      setSubmitting(false);
    }
  },
  // validationSchema: guestSchema
})(GuestUpdateFormView);

/**
 * Guest Update Form Wrapper
 *
 * Wires the useUpdateGuest React Query mutation into the Formik form.
 * Previously this file imported `updateGuest`/`addGuest` from guestsSlice —
 * those exports no longer exist (removed in Phase C thunk cleanup), which
 * meant props.updateGuest was undefined at runtime and the form crashed on
 * submit. The RQ mutation is the canonical write path and handles cache
 * invalidation + optimistic updates internally.
 */
const GuestUpdateFormWrapper: React.FC<any> = props => {
  const { guest } = useSelectedGuest();
  // React Query is the source of truth for guests; see .full-review [A2].
  // Scope the fetch to the guest's house — there's no separate house selector
  // available in this wrapper.
  const { data: guests = {} } = useGuests(guest?.houseId ?? '');
  const { mutateAsync: updateGuestMutation } = useUpdateGuest();
  // A manager or above, never on their own record (rules: ownMoneyUnchanged).
  const canEditMoney = useMayEditGuestMoney(guest);

  const updateGuest = useCallback(
    async (
      updatedGuest: Partial<Guest>,
      authoritativeFields?: ReadonlyArray<keyof Guest>,
      moneyEdits?: MoneyEdits,
    ) => {
      // The mutation expects a { guest, updatedGuest } pair — guest is the
      // pre-update snapshot used for rollback in onError.
      if (!guest) return;
      // Balance edits carry the figure the form showed; the save is refused if
      // the stored balance moved, so a payment made meanwhile stands.
      return updateGuestMutation({
        guest,
        updatedGuest,
        authoritativeFields,
        moneyEdits,
      });
    },
    [guest, updateGuestMutation],
  );

  return (
    <GuestUpdateForm
      {...props}
      guest={guest}
      guests={guests}
      updateGuest={updateGuest}
      canEditMoney={canEditMoney}
    />
  );
};

export default GuestUpdateFormWrapper;
