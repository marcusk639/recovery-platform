/**
 * Push tap targets: where a tap on a push opens the app. The app reads
 * `screen` from the message data (regroup/mobile
 * src/services/notifications/notificationTap.ts, which keeps the same list and
 * checks the user's role before opening it). `houseId` names the house the
 * push is about. Dependency-free, so every sender can import it.
 */
export type PushScreen =
  | "residentPayment"
  | "paymentHistory"
  | "paymentDashboard"
  | "stripeSettings"
  | "houseDisputes"
  | "applicationList";

export interface PushTarget {
  screen: PushScreen;
  houseId?: string;
}

/** The message data for a tap target (FCM data values must be strings). */
export const pushData = (target: PushTarget): Record<string, string> => ({
  screen: target.screen,
  ...(target.houseId ? { houseId: target.houseId } : {}),
});

/**
 * The tap target of a /notifications doc (the `notify` trigger): a staff
 * dispute notice opens the house's disputes, a new application the
 * application list. Anything else opens the app on its start screen.
 */
export function notificationTarget(n: {
  type?: string;
  houseId?: unknown;
  adminNotification?: unknown;
}): PushTarget | undefined {
  const houseId = typeof n.houseId === "string" && n.houseId !== "" ? n.houseId : undefined;
  if (n.type === "dispute" && n.adminNotification === true) {
    return { screen: "houseDisputes", houseId };
  }
  if (n.type === "application-received") {
    return { screen: "applicationList", houseId };
  }
  return undefined;
}

