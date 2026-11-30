/**
 * What deleting an account does, as the deleteAccount orchestrator does it
 * (regroup/functions/src/accountDeletion/: personalData.ts, memberRecords.ts
 * GUEST_ARCHIVE_SCRUBBED_FIELDS, houseRecords.ts, operatorRecords.ts). Mirrors
 * mobile's DELETE_ACCOUNT_DESCRIPTION (screens/Personal/DeleteAccount.tsx),
 * split into lists, plus the chore photos and staff removal the mobile copy
 * leaves out. Change this when the orchestrator changes.
 */
export const DELETED_ITEMS: readonly string[] = [
  'Your Regroup login and profile',
  'Your profile photo and chore photos',
  'Notifications, house applications, feedback and bug reports',
  'Documents uploaded to your resident profile',
  'Direct messages you sent',
];

export const KEPT_ITEMS: readonly string[] = [
  'Your name, move-in and move-out dates, rent and payment history, chores, meeting attendance, drug-test results and notes staff wrote stay with your house as its records.',
  'Your contact, recovery, health, legal and saved-card details are removed from those records.',
  'If a house keeps an archived staff record for you, your name and roles stay in it, without your contact details.',
  'Messages you posted in house group chat stay.',
];

export const OTHER_EFFECTS: readonly string[] = [
  'If you hold a house officer role, your seat is vacated. Votes you cast still count but are no longer linked to you.',
  'If you are house staff, you are removed from those houses. Notes you wrote stay with the house.',
  'If you have a Regroup subscription, it is cancelled immediately and houses you own are closed.',
];

/**
 * Operators only. operatorRecords.ts closes every house the operator owns
 * (subscriptionStatus canceled, Connect account unlinked); the paywall
 * (mobile util/entitlement.ts) then gives residents the limited view.
 */
export const OPERATOR_HOUSES_WARNING =
  "Deleting your account closes the houses you own. Residents keep their own payment history and documents, but house features stop and rent can't be paid in the app.";

export const WRONG_PASSWORD_MESSAGE = 'That password is incorrect.';
export const TOO_MANY_ATTEMPTS_MESSAGE = 'Too many attempts. Wait a few minutes, then try again.';
export const NO_PASSWORD_MESSAGE =
  "This account doesn't sign in with a password, so it can't be deleted here. Email admin@regroup-app.com and we'll delete it for you.";
export const GENERIC_MESSAGE = "We couldn't delete your account. Try again.";
