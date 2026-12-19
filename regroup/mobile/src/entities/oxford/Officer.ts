export type OfficerRole =
  | 'president'
  | 'treasurer'
  | 'secretary'
  | 'comptroller';

export interface Officer {
  id: string;
  houseId: string;
  role: OfficerRole;
  isActive: boolean;
  // Set during onboarding; may be a placeholder name until the officer creates an account
  name?: string;
  // Populated after formal election via the app — absent on onboarding-created records
  userId?: string;
  // D27: the holder's guest doc (an active resident of the house); set with userId
  guestId?: string;
  termStartDate?: string;
  termEndDate?: string;
  // D27: when the term ends (a Firestore Timestamp); the rules stop the seat then
  termEndsAt?: unknown;
  electedAt?: string;
  createdAt?: string;
}
