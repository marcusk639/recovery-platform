import { Guest } from '../../entities/Guest';

/**
 * The resident's name on the staff drug-test screens (M5: a test listed without
 * whose it is is useless to staff). These screens sit behind the staff guard
 * (navigation/guardedScreens.ts) and the rules let only the house's admins, or
 * the observer, read a test: no resident ever sees another's test here.
 */
export function residentName(guest: Partial<Guest> | null | undefined): string | null {
  const name = `${guest?.firstName ?? ''} ${guest?.lastName ?? ''}`.trim();
  return name || null;
}

/** For a test whose resident is not on the house's list (moved out, or removed). */
export const FORMER_RESIDENT = 'Former resident';
