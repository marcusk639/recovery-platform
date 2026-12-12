import {useAppSelector} from '../../../store';
import {selectUser} from '../../../store/slices/authSlice';

/**
 * Whether the user already admins other groups, which the payment step's
 * description reads as a multi-group discount. Paired with
 * PaymentDescription; #387 replaces both with CreateGroupPaymentNotice.
 */
export function useIsMultiGroupUser(): boolean {
  const currentUser = useAppSelector(selectUser);
  const adminGroups: unknown =
    currentUser && 'adminGroups' in currentUser
      ? (currentUser as {adminGroups?: unknown}).adminGroups
      : undefined;
  return Array.isArray(adminGroups) && adminGroups.length > 0;
}
