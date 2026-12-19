/**
 * Who a weekly compliance report is for and why (owner decision 2026-12-15),
 * and what a failed export tells the user. No Firebase or React Native
 * imports: the phone's form and the operator portal's print view share it.
 *
 * The limits match the recordWeeklyReportExport callable
 * (regroup/functions src/callable/weeklyReportExport.ts), which checks them
 * again.
 */

export const RECIPIENT_MAX = 200;
export const PURPOSE_MAX = 500;

export interface WeeklyReportBasis {
  recipient: string;
  purpose: string;
}

/** What the report prints above its figures: the basis and the server's notice. */
export interface WeeklyReportDisclosure extends WeeklyReportBasis {
  /** The 42 CFR part 2 notice, as the server returned it. */
  notice: string;
}

/** The trimmed basis, or the first thing wrong with it. */
export function checkWeeklyReportBasis(
  values: WeeklyReportBasis,
): { basis: WeeklyReportBasis } | { error: string } {
  const recipient = values.recipient.trim();
  const purpose = values.purpose.trim();
  if (!recipient) return { error: 'Enter who the report is for.' };
  if (!purpose) return { error: 'Enter why the report is being shared.' };
  if (recipient.length > RECIPIENT_MAX) return { error: 'Keep the recipient to 200 characters.' };
  if (purpose.length > PURPOSE_MAX) return { error: 'Keep the purpose to 500 characters.' };
  return { basis: { recipient, purpose } };
}

// Also a coded failure from the device's PDF step, so it names no step.
const EXPORT_FAILED = "Couldn't export the report. Please try again.";
const MESSAGES_BY_CODE: Record<string, string> = {
  'permission-denied': "Only the house's owners and managers can export compliance reports.",
  'not-found': 'This resident is no longer in this house.',
  'invalid-argument': 'Check who the report is for and why, then try again.',
};

export const PDF_UNAVAILABLE_MESSAGE =
  'PDF export is temporarily unavailable on iOS. Please try again from the web or Android app.';

/**
 * The app's own messages, written for the user, shown as they are:
 * services/localFiles.ts saveFileToDevice's, and PDF export being off on iOS.
 */
const APP_MESSAGES = new Set(['Could not save the file.', PDF_UNAVAILABLE_MESSAGE]);

/**
 * What a failed export shows. A callable or network failure carries a code
 * and gets a fixed message, never its own text. Of the rest, only the app's
 * own messages are shown; any other text (a native PDF or file error can name
 * a path holding the resident's id) gives the fixed fallback.
 */
export function weeklyReportErrorMessage(error: unknown): string {
  const err = (error ?? {}) as { code?: unknown; message?: unknown };
  if (typeof err.code === 'string' && err.code) {
    // Bare from @react-native-firebase, "functions/"-prefixed from the web SDK.
    return MESSAGES_BY_CODE[err.code.replace(/^functions\//, '')] ?? EXPORT_FAILED;
  }
  return typeof err.message === 'string' && APP_MESSAGES.has(err.message)
    ? err.message
    : EXPORT_FAILED;
}
