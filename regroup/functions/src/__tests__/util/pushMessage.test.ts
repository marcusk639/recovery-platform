// src/__tests__/util/pushMessage.test.ts
//
// pushMessage builds the part of every FCM message the app depends on
// (regroup/mobile src/services/notifications/remoteMessage.ts and
// notificationTaps.ts): the notification block the OS shows in the
// background, the channel, and the `notifee` JSON the app shows itself in the
// Android foreground, where FCM shows nothing. A push without `notifee` is
// never shown on an Android phone with the app open (S16).

import { DEFAULT_CHANNEL_ID, pushMessage } from "../../util/pushMessage";

const notifeeOf = (message: ReturnType<typeof pushMessage>) =>
  JSON.parse(message.data.notifee);

describe("pushMessage", () => {
  it("sends the notification block and the channel the app creates", () => {
    const message = pushMessage({ title: "Rent Payment Received", body: "$100.00 received" });

    expect(DEFAULT_CHANNEL_ID).toBe("default-channel-id");
    expect(message.notification).toEqual({
      title: "Rent Payment Received",
      body: "$100.00 received",
    });
    expect(message.android).toEqual({ notification: { channelId: "default-channel-id" } });
  });

  it("carries the notifee payload the app shows in the Android foreground", () => {
    const message = pushMessage({ title: "Rent Payment Received", body: "$100.00 received" });

    expect(notifeeOf(message)).toEqual({
      title: "Rent Payment Received",
      body: "$100.00 received",
      android: { channelId: "default-channel-id", pressAction: { id: "default" } },
    });
  });

  it("names the press action that opens the app, so a tap on the app-shown push routes", () => {
    // Upstream Notifee opens nothing on a tap without a pressAction (no PRESS
    // event, so no routing). react-native-notify-kit 10.10.0 defaults it, but
    // the payload says so itself, as rentReminder.ts does, so a library change
    // can't silently break taps.
    const message = pushMessage({ title: "T", body: "B", data: { screen: "paymentDashboard" } });

    expect(notifeeOf(message).android.pressAction).toEqual({ id: "default" });
  });

  it("puts the routing data at the top level and in the notifee data", () => {
    const message = pushMessage({
      title: "Payment Failed",
      body: "Body",
      data: { screen: "paymentDashboard", houseId: "h1" },
    });

    // Top level: what a tap on the OS-shown notification hands the app.
    expect(message.data).toEqual({
      screen: "paymentDashboard",
      houseId: "h1",
      notifee: expect.any(String),
    });
    // notifee data: what a tap on the app-shown one does.
    expect(notifeeOf(message).data).toEqual({ screen: "paymentDashboard", houseId: "h1" });
  });

  it("adds notifee-only data under the routing data, which wins", () => {
    const message = pushMessage({
      title: "T",
      body: "B",
      data: { screen: "houseDisputes" },
      notifeeOnly: { screen: "other", extra: "x" },
    });

    expect(notifeeOf(message).data).toEqual({ screen: "houseDisputes", extra: "x" });
    expect(message.data).toEqual({ screen: "houseDisputes", notifee: expect.any(String) });
  });

  it("sends only the notifee key when there is no data", () => {
    const message = pushMessage({ title: "T", body: "B" });

    expect(Object.keys(message.data)).toEqual(["notifee"]);
    expect(notifeeOf(message)).not.toHaveProperty("data");
  });

  it("keeps every top-level data value a string, as FCM requires", () => {
    const message = pushMessage({ title: "T", body: "B", data: { screen: "webBilling" } });

    Object.values(message.data).forEach((value) => expect(typeof value).toBe("string"));
  });
});
