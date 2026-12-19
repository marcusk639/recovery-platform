/**
 * What a client may write on an Oxford financial record (D27, owner decision
 * OD-10). firestore.rules allows exactly these fields: the content a
 * bookkeeper edits, plus who created, edited and submitted it. Approval and
 * rejection fields are written only by approveRecord and rejectRecord, and
 * approvedByVote is always false from a client.
 */
import { auth } from '../../firebase-setup';

export const CONTENT_FIELDS = [
  'period',
  'totalIncome',
  'totalExpenses',
  'balance',
  'breakdown',
  'incomeLines',
  'expenseLines',
  'beginningCheckingBalance',
  'endingCheckingBalance',
  'savingsBalance',
  'billsDue',
  'chapterId',
  'voteId',
  'submittedAt',
] as const;

/** The given fields that are in `allowed` and not undefined. */
export function pickFields(
  data: Record<string, unknown>,
  allowed: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(data).filter(([k, v]) => allowed.includes(k) && v !== undefined),
  );
}

/** The signed-in account's uid: the rules compare it with request.auth.uid. */
export function signedInUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  return uid;
}
