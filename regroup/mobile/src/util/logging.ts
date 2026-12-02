import * as Sentry from "@sentry/react-native";

// Hardened 2026-07-05: `message` was accepted but never passed through to
// Sentry — this is the app's only error sink, so every call site relying on
// the message for context (e.g. `logException(error, 'Error signing out')`)
// silently lost that context in production error triage.
//
// S15: the message goes as the `context` tag, not as free-text `extra`.
// beforeSend (src/config/sentryPrivacy.ts) keeps that tag only, redacted and
// cut to 100 characters, and drops every extra. Pass a short fixed label;
// never a name, email or other detail about a person.
export const logException = (error: any, message?: string) => {
  if (message) {
    return Sentry.captureException(error, { tags: { context: message } });
  }
  return Sentry.captureException(error);
};
