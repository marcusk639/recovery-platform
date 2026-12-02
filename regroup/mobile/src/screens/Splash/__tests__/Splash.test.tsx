/**
 * Splash Screen Tests
 *
 * Covers:
 *  - Renders loading state (logo visible while appIsReady is false)
 *  - RatsLogo component is present during splash phase
 *  - Wrapped component renders once user state is ready (appIsReady = true)
 *  - Navigates to main app when authenticated user is present in Redux state
 *  - Stays on splash (shows logo) when no user is present
 *  - Firebase messaging permission is requested after user authenticates
 *  - Firebase messaging background handler is registered on mount
 *  - Auth subscription is cleaned up on unmount
 *  - Deep link listener is cleaned up on unmount
 *  - Deep link with invitation type dispatches initializeInvitation
 *  - Links go through parseAppLink/deliverAppLink: a signed-in invitation opens
 *    the invitation screen, a signed-out checkout return is held, and a held
 *    link is delivered once a user signs in
 */

// ─── Navigation mock ──────────────────────────────────────────────────────────
jest.mock("@react-navigation/native-stack", () => ({}));

jest.mock("@react-navigation/native", () => ({
  useNavigation: jest.fn(() => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    canGoBack: jest.fn(() => false),
  })),
  CommonActions: { reset: jest.fn((p: any) => p) },
}));

// ─── firebase-setup mock ──────────────────────────────────────────────────────
jest.mock("../../../firebase-setup", () => ({
  firestore: { collection: jest.fn(() => ({ doc: jest.fn(() => ({})) })) },
  functions: { httpsCallable: jest.fn() },
  auth: {
    currentUser: null,
    onAuthStateChanged: jest.fn((cb: any) => {
      cb(null);
      return jest.fn();
    }),
  },
}));

// ─── @react-native-firebase/auth mock ────────────────────────────────────────
// NOTE: jest.mock factories are hoisted to the top of the file by Babel. Variables
// that need to be referenced inside a factory must be declared with var (hoistable),
// not const/let, OR the factory must use require() to get them lazily.
// We use module-level var declarations so they are visible after hoisting.

jest.mock("@react-native-firebase/auth", () => {
  const authFn = jest.fn(() => ({
    // A test may set the Firebase Auth user (e.g. an anonymous one).
    get currentUser() {
      return (global as any).__splashTestAuthUser ?? null;
    },
    // onAuthStateChanged is pulled lazily from the module-level variable below
    get onAuthStateChanged() {
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      return (global as any).__splashTestOnAuthStateChanged;
    },
  }));
  return {
    __esModule: true,
    default: authFn,
    FirebaseAuthTypes: {},
    // Modular forms over the same instance and its lazy getters.
    getAuth: () => authFn(),
    onAuthStateChanged: (a: any, ...args: any[]) => a.onAuthStateChanged(...args),
  };
});

// ─── @react-native-firebase/messaging mock ────────────────────────────────────
jest.mock("@react-native-firebase/messaging", () => {
  const mockMessagingDefault: any = () => ({
    get requestPermission() {
      return (global as any).__splashTestRequestPermission;
    },
    get getToken() {
      return (global as any).__splashTestGetToken;
    },
    get onMessage() {
      return (global as any).__splashTestOnMessage;
    },
    get onNotificationOpenedApp() {
      return jest.fn(() => jest.fn());
    },
    get getInitialNotification() {
      return jest.fn().mockResolvedValue(null);
    },
    get setBackgroundMessageHandler() {
      return (global as any).__splashTestSetBGHandler;
    },
    get onTokenRefresh() {
      return (global as any).__splashTestOnTokenRefresh;
    },
  });
  // Static namespace member on the default export function itself, matching
  // the real SDK's shape (see @react-native-firebase/messaging/lib/index.d.ts).
  mockMessagingDefault.AuthorizationStatus = {
    NOT_DETERMINED: -1,
    DENIED: 0,
    AUTHORIZED: 1,
    PROVISIONAL: 2,
    EPHEMERAL: 3,
  };
  return {
    __esModule: true,
    default: mockMessagingDefault,
    AuthorizationStatus: mockMessagingDefault.AuthorizationStatus,
    // Modular forms over the same instance, so the global spies see every call.
    getMessaging: () => mockMessagingDefault(),
    requestPermission: (m: any, ...args: any[]) => m.requestPermission(...args),
    getToken: (m: any, ...args: any[]) => m.getToken(...args),
    onMessage: (m: any, ...args: any[]) => m.onMessage(...args),
    onNotificationOpenedApp: (m: any, ...args: any[]) => m.onNotificationOpenedApp(...args),
    getInitialNotification: (m: any) => m.getInitialNotification(),
    setBackgroundMessageHandler: (m: any, ...args: any[]) => m.setBackgroundMessageHandler(...args),
    onTokenRefresh: (m: any, ...args: any[]) => m.onTokenRefresh(...args),
  };
});

// ─── @react-native-firebase/firestore mock ────────────────────────────────────
jest.mock("@react-native-firebase/firestore", () => ({
  ...require("../../../../__mocks__/firebase-modular/namespaced-adapter"),
  firebase: {},
  FirebaseFirestoreTypes: {},
}));

// ─── Native deep links mock ───────────────────────────────────────────────────
jest.mock("../../../services/native-deep-links", () => ({
  get getInitialLink() {
    return (global as any).__splashTestGetInitialLink;
  },
  get onLink() {
    return (global as any).__splashTestOnLink;
  },
  get getLinkType() {
    return (global as any).__splashTestGetLinkType;
  },
  get createInvitationFromLink() {
    return (global as any).__splashTestCreateInvitationFromLink;
  },
}));

// ─── Linking mock ─────────────────────────────────────────────────────────────
jest.mock("react-native/Libraries/Linking/Linking", () => ({
  // RN 0.88's root export reads this module's default export.
  __esModule: true,
  default: {
    getInitialURL: jest.fn().mockResolvedValue(null),
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    canOpenURL: jest.fn().mockResolvedValue(false),
    openURL: jest.fn().mockResolvedValue(undefined),
  },
}));

// ─── Debug deep links service mock (used by DeepLinkTester) ──────────────────
jest.mock("../../../services/debug-deep-links", () => ({
  testDeepLinkCapability: jest.fn().mockResolvedValue(false),
  testOpenDeepLink: jest.fn().mockResolvedValue(undefined),
  debugConfig: {
    testUrls: {
      invitation: "regroup-app://?type=invitation",
      universalInvitation: "https://regroup-app.com/?type=invitation",
    },
  },
}));

// ─── SimpleDebugLogViewer mock ────────────────────────────────────────────────
jest.mock("../../../components/SimpleDebugLogViewer", () => ({
  SimpleDebugLogViewer: () => null,
}));

// ─── Util mocks ───────────────────────────────────────────────────────────────
jest.mock("../../../util/logging", () => ({ logException: jest.fn() }));

// ─── Notification taps (S9a) ──────────────────────────────────────────────────
const mockStopTapSources = jest.fn();
const mockListenForNotificationTaps = jest.fn(() => mockStopTapSources);
const mockOnNotificationTap = jest.fn((_l: (target: unknown) => void) => jest.fn());
const mockOpenNotificationScreen = jest.fn(async (..._args: unknown[]) => true);
jest.mock("../../../services/notifications/notificationTaps", () => ({
  listenForNotificationTaps: () => mockListenForNotificationTaps(),
  onNotificationTap: (l: (target: unknown) => void) => mockOnNotificationTap(l),
}));
jest.mock("../../../services/notifications/notificationTap", () => ({
  openNotificationScreen: (...args: unknown[]) => mockOpenNotificationScreen(...args),
}));
const mockRefreshPlanState = jest.fn();
jest.mock("../../../services/planState", () => ({
  refreshPlanState: (...args: unknown[]) => mockRefreshPlanState(...args),
}));

jest.mock("../../../util/simple-debug-logger", () => ({
  logDebug: jest.fn(),
  logError: jest.fn(),
  logWarn: jest.fn(),
  logInfo: jest.fn(),
  simpleDebugLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    getLogs: jest.fn(() => []),
    clearLogs: jest.fn(),
  },
}));

jest.mock("../../../util/subscription", () => ({
  subscriptionStatus: jest.fn().mockReturnValue("active"),
}));

// display.tsx exports `wait` — must be mocked to prevent real timers
jest.mock("../../../util/display.tsx", () => ({
  wait: jest.fn().mockResolvedValue(undefined),
  normalize: jest.fn((n: number) => n),
  dayIsAfter: jest.fn(() => false),
  getTodaysDate: jest.fn(() => new Date()),
  toDate: jest.fn((d: any) => d),
}));

// ─── Styles mock ──────────────────────────────────────────────────────────────
jest.mock("../../../styles/theme", () => ({
  normalize: jest.fn((n: number) => n),
  themes: { default: { primaryColor: "#000", secondaryColor: "#fff" } },
}));

// ─── Navigation service mock ──────────────────────────────────────────────────
jest.mock("../../../navigation/service", () => ({
  navigationRef: { current: null },
}));

// ─── Component stubs ──────────────────────────────────────────────────────────
jest.mock("../../../components/rats-logo", () => ({
  RatsLogo: () => {
    const { View } = require("react-native");
    return require("react").createElement(View, { testID: "rats-logo" });
  },
  RatsLogoHorizontal: () => {
    const { View } = require("react-native");
    return require("react").createElement(View, {
      testID: "rats-logo-horizontal",
    });
  },
}));

jest.mock("../../../components/DeepLinkTester", () => {
  const { View } = require("react-native");
  return {
    DeepLinkTester: ({ visible }: { visible: boolean }) =>
      visible ? <View testID="deep-link-tester" /> : null,
  };
});

// ─── Redux action creators mock ───────────────────────────────────────────────
// Full mock of the userSlice module prevents transitive imports from loading
// the real service layer (which would fail due to missing native modules).
jest.mock("../../../state/slices/userSlice", () => ({
  get autoLogin() {
    return (global as any).__splashTestAutoLogin;
  },
  get anonymouslyLogin() {
    return (global as any).__splashTestAnonLogin;
  },
  get loginFailedAction() {
    return (global as any).__splashTestLoginFailed;
  },
  get initializeInvitation() {
    return (global as any).__splashTestInitInvitation;
  },
  setPendingAppLink: (payload: any) => ({ type: "user/setPendingAppLink", payload }),
  clearPendingAppLink: () => ({ type: "user/clearPendingAppLink" }),
  get updateUser() {
    return (global as any).__splashTestUpdateUser;
  },
}));
jest.mock("../../../state/slices/userMessagingToken", () => ({
  get addMessagingToken() {
    return (global as any).__splashTestAddMessagingToken;
  },
}));

// ─── Redux store mock (useAppSelector / useAppDispatch) ───────────────────────
jest.mock("../../../state/store", () => ({
  useAppDispatch: () => (global as any).__splashTestDispatch,
  useAppSelector: (selector: (state: any) => any) =>
    selector({ user: (global as any).__splashTestUserState }),
}));

// ─── Imports (must come after all jest.mock() calls) ─────────────────────────
import React from "react";
import { View, Text } from "react-native";
import { render, act } from "@testing-library/react-native";

import { withSplash } from "../Splash";
import { logException } from "../../../util/logging";
import improvedNavigationService from "../../../navigation/improved-navigation-service";

// ─── Mock implementations (assigned as globals so lazy getters can access them)

const mockUnsubscribeAuth = jest.fn();
const mockOnAuthStateChanged = jest.fn();
const mockRequestPermission = jest.fn().mockResolvedValue(1);
const mockGetToken = jest.fn().mockResolvedValue("mock-fcm-token");
const mockOnMessage = jest.fn(() => jest.fn());
const mockSetBGHandler = jest.fn();
const mockOnTokenRefresh = jest.fn(() => jest.fn());
const mockGetInitialLink = jest.fn().mockResolvedValue(null);
const mockOnLink = jest.fn(() => jest.fn());
const mockGetLinkType = jest.fn().mockReturnValue(null);
const mockCreateInvitationFromLink = jest.fn();
const mockAutoLogin = jest.fn();
const mockAnonLogin = jest.fn();
const mockUpdateUser = jest.fn((arg: any) => ({
  type: "user/updateUser",
  arg,
  unwrap: jest.fn().mockResolvedValue({}),
}));
const mockAddMessagingToken = jest.fn((arg: any) => ({
  type: "user/addMessagingToken",
  arg,
  unwrap: jest.fn().mockResolvedValue("token"),
}));
const mockLoginFailed = jest.fn(() => ({ type: "user/loginFailed" }));
const mockInitInvitation = jest.fn((inv: any) => ({
  type: "user/initializeInvitation",
  payload: inv,
}));
const mockDispatch = jest.fn();

// Assign to global so lazy getters in jest.mock() factories can access them
(global as any).__splashTestOnAuthStateChanged = mockOnAuthStateChanged;
(global as any).__splashTestRequestPermission = mockRequestPermission;
(global as any).__splashTestGetToken = mockGetToken;
(global as any).__splashTestOnMessage = mockOnMessage;
(global as any).__splashTestSetBGHandler = mockSetBGHandler;
(global as any).__splashTestOnTokenRefresh = mockOnTokenRefresh;
(global as any).__splashTestGetInitialLink = mockGetInitialLink;
(global as any).__splashTestOnLink = mockOnLink;
(global as any).__splashTestGetLinkType = mockGetLinkType;
(global as any).__splashTestCreateInvitationFromLink =
  mockCreateInvitationFromLink;
(global as any).__splashTestAutoLogin = mockAutoLogin;
(global as any).__splashTestAnonLogin = mockAnonLogin;
(global as any).__splashTestUpdateUser = mockUpdateUser;
(global as any).__splashTestAddMessagingToken = mockAddMessagingToken;
(global as any).__splashTestLoginFailed = mockLoginFailed;
(global as any).__splashTestInitInvitation = mockInitInvitation;
(global as any).__splashTestDispatch = mockDispatch;
(global as any).__splashTestUserState = {};

// ─── Base user state fixture ──────────────────────────────────────────────────

const baseUserState = {
  user: null as any,
  loading: false,
  creatingUser: false,
  loggingIn: false,
  loggingOut: false,
  loggingOutSuccessful: false,
  loggedIn: false,
  error: null,
  updating: false,
  updatingFailed: false,
  updatingSuccessful: false,
  signUpRole: null,
  invitation: null as any,
  loginFailed: false,
  token: null,
  accountVerifyFailed: false,
  houseCodeErrorMessage: null,
  autoLoggingIn: false,
  anonLoggingIn: false,
  anonUser: null,
  anonymous: false,
  subscriptionStatus: null,
  pendingAppLink: null as any,
  pendingAppLinkReceivedAt: null as any,
};

// ─── Test component factory ────────────────────────────────────────────────────

const WrappedContent = () =>
  React.createElement(
    View,
    { testID: "wrapped-component" },
    React.createElement(Text, null, "Authenticated Content"),
  );

const SplashHOC = withSplash(WrappedContent);

function renderSplash(userState: Partial<typeof baseUserState> = {}) {
  (global as any).__splashTestUserState = { ...baseUserState, ...userState };
  const mockNavigation = {
    navigate: jest.fn(),
    goBack: jest.fn(),
    reset: jest.fn(),
  };
  const utils = render(<SplashHOC navigation={mockNavigation as any} />);
  return { mockNavigation, ...utils };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("Splash (withSplash HOC)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global as any).__splashTestUserState = { ...baseUserState };

    // Restore global refs after clearAllMocks() resets them
    (global as any).__splashTestOnAuthStateChanged = mockOnAuthStateChanged;
    (global as any).__splashTestRequestPermission = mockRequestPermission;
    (global as any).__splashTestGetToken = mockGetToken;
    (global as any).__splashTestOnMessage = mockOnMessage;
    (global as any).__splashTestSetBGHandler = mockSetBGHandler;
    (global as any).__splashTestOnTokenRefresh = mockOnTokenRefresh;
    (global as any).__splashTestGetInitialLink = mockGetInitialLink;
    (global as any).__splashTestOnLink = mockOnLink;
    (global as any).__splashTestGetLinkType = mockGetLinkType;
    (global as any).__splashTestCreateInvitationFromLink =
      mockCreateInvitationFromLink;
    (global as any).__splashTestAutoLogin = mockAutoLogin;
    (global as any).__splashTestAnonLogin = mockAnonLogin;
    (global as any).__splashTestUpdateUser = mockUpdateUser;
    (global as any).__splashTestAddMessagingToken = mockAddMessagingToken;
    (global as any).__splashTestLoginFailed = mockLoginFailed;
    (global as any).__splashTestInitInvitation = mockInitInvitation;
    (global as any).__splashTestDispatch = mockDispatch;

    // Default: auth fires with null (unauthenticated) and returns unsubscribe fn
    mockOnAuthStateChanged.mockImplementation((cb: (u: null) => void) => {
      cb(null);
      return mockUnsubscribeAuth;
    });

    // Default dispatch: passes through, supports thunk-like objects with .unwrap()
    mockDispatch.mockImplementation((action: any) => {
      if (action && typeof action.unwrap === "function") return action;
      return Promise.resolve({ payload: null });
    });

    // Default thunks return thunk-like objects with .unwrap()
    mockAutoLogin.mockReturnValue({
      type: "user/autoLogin",
      unwrap: jest.fn().mockResolvedValue({}),
    });
    mockAnonLogin.mockReturnValue({
      type: "user/anonymouslyLogin",
      unwrap: jest.fn().mockResolvedValue({}),
    });

    mockGetInitialLink.mockResolvedValue(null);
    mockOnLink.mockReturnValue(jest.fn());
    mockGetLinkType.mockReturnValue(null);
    mockRequestPermission.mockResolvedValue(1);
    mockGetToken.mockResolvedValue("mock-fcm-token");
    mockOnMessage.mockReturnValue(jest.fn());
    mockOnTokenRefresh.mockReturnValue(jest.fn());
  });

  // ─── Rendering: loading state ────────────────────────────────────────────────

  describe("initial render — loading state", () => {
    it("renders without crashing", () => {
      const { toJSON } = renderSplash();
      expect(toJSON()).not.toBeNull();
    });

    it("shows the RatsLogo while appIsReady is false (no user in state)", () => {
      const { getByTestId } = renderSplash({ user: null, invitation: null });
      expect(getByTestId("rats-logo")).toBeTruthy();
    });

    it("does not render the wrapped component while loading", () => {
      const { queryByTestId } = renderSplash({ user: null, invitation: null });
      expect(queryByTestId("wrapped-component")).toBeNull();
    });
  });

  // ─── E2E-only deep link tester ───────────────────────────────────────────────
  // Gated on the bundled e2e build variant, not __DEV__.

  describe("DeepLinkTester visibility", () => {
    const originalVariant = process.env.E2E_VARIANT;

    afterEach(() => {
      if (originalVariant === undefined) {
        delete process.env.E2E_VARIANT;
      } else {
        process.env.E2E_VARIANT = originalVariant;
      }
    });

    it("is hidden in a debug build that is not an e2e build", () => {
      delete process.env.E2E_VARIANT;
      expect(__DEV__).toBe(true);
      const { queryByTestId } = renderSplash({ user: null, invitation: null });
      expect(queryByTestId("deep-link-tester")).toBeNull();
    });

    it("is shown in an e2e build", () => {
      process.env.E2E_VARIANT = "emulator";
      const { getByTestId } = renderSplash({ user: null, invitation: null });
      expect(getByTestId("deep-link-tester")).toBeTruthy();
    });
  });

  // ─── Rendering: ready state ───────────────────────────────────────────────────

  describe("ready state — user present in Redux state", () => {
    it("renders the wrapped component when a user is in state", async () => {
      const { getByTestId } = renderSplash({
        user: { uid: "user-123", email: "test@example.com" },
      });
      await act(async () => {});
      expect(getByTestId("wrapped-component")).toBeTruthy();
    });

    it("hides the logo once the wrapped component is shown", async () => {
      const { queryByTestId } = renderSplash({
        user: { uid: "user-123", email: "test@example.com" },
      });
      await act(async () => {});
      expect(queryByTestId("rats-logo")).toBeNull();
    });

    it("shows wrapped component when an invitation is present (no user required)", async () => {
      const { getByTestId } = renderSplash({
        invitation: {
          id: "inv-1",
          type: "guest",
          houseId: "h1",
          inviterId: "",
          ownerId: "",
          email: "g@e.com",
          initialPhase: "Basic",
          expirationDate: new Date(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
      await act(async () => {});
      expect(getByTestId("wrapped-component")).toBeTruthy();
    });

    it("shows wrapped component once auth resolves to no-user (loginFailed) so a no-account user reaches the landing screen", async () => {
      // A prospective resident with no account must not be trapped on the
      // splash screen waiting for a background anonymous login. Once auth has
      // resolved to "no user" (loginFailed), the app is ready and renders the
      // unauthenticated stack (landing → browse).
      const { getByTestId } = renderSplash({
        user: null,
        invitation: null,
        loginFailed: true,
      });
      await act(async () => {});
      expect(getByTestId("wrapped-component")).toBeTruthy();
    });
  });

  // ─── Firebase messaging ──────────────────────────────────────────────────────

  describe("Firebase messaging", () => {
    it("registers a background message handler on mount", async () => {
      renderSplash();
      await act(async () => {});
      expect(mockSetBGHandler).toHaveBeenCalledTimes(1);
    });

    it("subscribes to foreground messages via onMessage on mount", async () => {
      renderSplash();
      await act(async () => {});
      expect(mockOnMessage).toHaveBeenCalledTimes(1);
    });

    // Regression coverage (RN 0.88 upgrade, Task 11): onMessage was called in
    // the component body, adding a listener on every render that was never
    // removed, so one foreground push could show several banners.
    it("keeps a single foreground message listener across re-renders", async () => {
      const { rerender } = renderSplash();
      await act(async () => {});
      rerender(<SplashHOC navigation={{} as any} />);
      rerender(<SplashHOC navigation={{} as any} />);
      await act(async () => {});
      expect(mockOnMessage).toHaveBeenCalledTimes(1);
    });

    it("removes the foreground message listener on unmount", async () => {
      const messageUnsub = jest.fn();
      mockOnMessage.mockReturnValueOnce(messageUnsub);

      const { unmount } = renderSplash();
      await act(async () => {});
      expect(messageUnsub).not.toHaveBeenCalled();
      act(() => {
        unmount();
      });

      expect(messageUnsub).toHaveBeenCalledTimes(1);
    });

    it("requests messaging permission when a user is present in state", async () => {
      renderSplash({ user: { uid: "user-123", email: "test@example.com" } });
      await act(async () => {});
      expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    });

    it("does not request messaging permission when no user is in state", async () => {
      renderSplash({ user: null });
      await act(async () => {});
      expect(mockRequestPermission).not.toHaveBeenCalled();
    });

    // Regression coverage: the permission request result (granted/denied) was
    // never checked and the call was unguarded by try/catch, so a denial or
    // a thrown error would either silently fetch a token anyway or crash the
    // splash flow uncaught.
    describe("messaging permission result handling", () => {
      it("does not fetch an FCM token when permission is denied", async () => {
        mockRequestPermission.mockResolvedValueOnce(0); // AuthorizationStatus.DENIED
        renderSplash({
          user: { uid: "user-123", email: "test@example.com" } as any,
        });
        await act(async () => {});

        expect(mockGetToken).not.toHaveBeenCalled();
      });

      it("logs via logException when permission is denied", async () => {
        mockRequestPermission.mockResolvedValueOnce(0); // AuthorizationStatus.DENIED
        renderSplash({
          user: { uid: "user-123", email: "test@example.com" } as any,
        });
        await act(async () => {});

        expect(logException).toHaveBeenCalled();
      });

      it("still fetches an FCM token when permission is provisional", async () => {
        mockRequestPermission.mockResolvedValueOnce(2); // AuthorizationStatus.PROVISIONAL
        renderSplash({
          user: { uid: "user-123", email: "test@example.com" } as any,
        });
        await act(async () => {});

        expect(mockGetToken).toHaveBeenCalledTimes(1);
      });

      it("logs via logException instead of throwing when requestPermission rejects", async () => {
        mockRequestPermission.mockRejectedValueOnce(new Error("boom"));
        renderSplash({
          user: { uid: "user-123", email: "test@example.com" } as any,
        });
        await act(async () => {});

        expect(logException).toHaveBeenCalled();
        expect(mockGetToken).not.toHaveBeenCalled();
      });
    });

    // Regression coverage for 2026-07-05: updateTokenIfNecessary had both its
    // branches commented out with a stale "should be imported if available"
    // note, so no messaging token was ever persisted anywhere — push
    // notifications could never reach any user.
    describe("messaging token persistence", () => {
      it("saves the token when the user has no messagingToken yet", async () => {
        renderSplash({
          user: { uid: "user-123", email: "test@example.com" } as any,
        });
        await act(async () => {});

        expect(mockAddMessagingToken).toHaveBeenCalledWith({
          user: { uid: "user-123", email: "test@example.com" },
          token: "mock-fcm-token",
        });
      });

      it("saves the token when the user has a different token", async () => {
        renderSplash({
          user: {
            uid: "user-123",
            email: "test@example.com",
            messagingToken: ["old-token"],
          } as any,
        });
        await act(async () => {});

        expect(mockAddMessagingToken).toHaveBeenCalledWith({
          user: {
            uid: "user-123",
            email: "test@example.com",
            messagingToken: ["old-token"],
          },
          token: "mock-fcm-token",
        });
      });

      it("does not save the token when it is already persisted", async () => {
        renderSplash({
          user: {
            uid: "user-123",
            email: "test@example.com",
            messagingToken: ["mock-fcm-token"],
          } as any,
        });
        await act(async () => {});

        expect(mockAddMessagingToken).not.toHaveBeenCalled();
      });

      it("does not save the token while a user update is already in progress", async () => {
        renderSplash({
          user: { uid: "user-123", email: "test@example.com" } as any,
          updating: true,
        });
        await act(async () => {});

        expect(mockAddMessagingToken).not.toHaveBeenCalled();
      });

      // Owner decision 2026-12-02 (M8 follow-up): an anonymous session gets
      // no push token; a real sign-in after it does.
      describe("anonymous sessions", () => {
        const anon = { uid: "anon-1", id: "anon-1", isAnonymous: true } as any;
        const signedIn = { uid: "user-123", email: "test@example.com" } as any;

        it("neither asks for push permission nor saves a token for an anonymous user", async () => {
          renderSplash({ user: anon, anonymous: true });
          await act(async () => {});
          const onRefresh = (mockOnTokenRefresh.mock.calls[0] as any[])[0];
          await act(async () => {
            await onRefresh("refreshed-token");
          });

          expect(mockRequestPermission).not.toHaveBeenCalled();
          expect(mockAddMessagingToken).not.toHaveBeenCalled();
        });

        afterEach(() => {
          (global as any).__splashTestAuthUser = undefined;
        });

        it("asks nothing while Firebase Auth's user is anonymous, even if the user doc isn't flagged", async () => {
          (global as any).__splashTestAuthUser = { uid: "anon-1", isAnonymous: true };
          renderSplash({ user: { uid: "anon-1", id: "anon-1" } as any });
          await act(async () => {});

          expect(mockRequestPermission).not.toHaveBeenCalled();
          expect(mockAddMessagingToken).not.toHaveBeenCalled();
        });

        // Sign-up converts the anonymous account in place (createUser);
        // whatever the state's anonymous flag says, the real user gets a token.
        it("saves the token once sign-up converts the anonymous session to a real account", async () => {
          const { rerender } = renderSplash({ user: anon, anonymous: true });
          await act(async () => {});

          (global as any).__splashTestUserState = {
            ...baseUserState,
            user: signedIn,
            anonymous: true,
          };
          rerender(<SplashHOC navigation={{} as any} />);
          await act(async () => {});

          expect(mockAddMessagingToken).toHaveBeenCalledWith({
            user: signedIn,
            token: "mock-fcm-token",
          });
        });

        it("doesn't log the thunk declining a token as a failure", async () => {
          mockAddMessagingToken.mockReturnValueOnce({
            type: "user/addMessagingToken",
            arg: {},
            unwrap: jest.fn().mockRejectedValue(
              Object.assign(new Error("Aborted due to condition callback returning false."), {
                name: "ConditionError",
              }),
            ),
          });
          renderSplash({ user: signedIn });
          await act(async () => {});

          expect(mockAddMessagingToken).toHaveBeenCalled();
          expect(logException).not.toHaveBeenCalledWith(
            expect.anything(),
            "Failed to persist messaging token",
          );
        });

        it("saves the token once a real account signs in after the anonymous session", async () => {
          const { rerender } = renderSplash({ user: anon, anonymous: true });
          await act(async () => {});
          expect(mockAddMessagingToken).not.toHaveBeenCalled();

          (global as any).__splashTestUserState = {
            ...baseUserState,
            user: signedIn,
            anonymous: false,
          };
          rerender(<SplashHOC navigation={{} as any} />);
          await act(async () => {});

          expect(mockAddMessagingToken).toHaveBeenCalledWith({
            user: signedIn,
            token: "mock-fcm-token",
          });
        });
      });

      // M8: logout deletes this device's token; FCM may hand out a new one
      // (onTokenRefresh) before the sign-out lands, while the signed-out
      // user is still in state. Saving it would put the token straight back
      // on the account that is leaving.
      it("does not save a refreshed token while logging out", async () => {
        renderSplash({
          user: { uid: "user-123", email: "test@example.com" } as any,
          loggingOut: true,
        });
        await act(async () => {});
        const onRefresh = (mockOnTokenRefresh.mock.calls[0] as any[])[0];
        await act(async () => {
          await onRefresh("refreshed-token");
        });

        expect(mockAddMessagingToken).not.toHaveBeenCalled();
      });

      // Regression coverage (2026-11-11, found by push.sh on the staging
      // build): on a real launch the user is null at mount and arrives after
      // autoLogin. The token handlers kept the mount-time closure, saw no
      // user and returned, so no token was ever saved.
      describe("when the signed-in user arrives after mount", () => {
        const signedIn = { uid: "user-123", email: "test@example.com" } as any;

        function signInAfterMount(rerender: (el: React.ReactElement) => void) {
          (global as any).__splashTestUserState = {
            ...baseUserState,
            user: signedIn,
          };
          rerender(<SplashHOC navigation={{} as any} />);
        }

        it("persists the FCM token for that user", async () => {
          const { rerender } = renderSplash({ user: null });
          await act(async () => {});
          expect(mockAddMessagingToken).not.toHaveBeenCalled();

          signInAfterMount(rerender);
          await act(async () => {});

          expect(mockAddMessagingToken).toHaveBeenCalledWith({
            user: signedIn,
            token: "mock-fcm-token",
          });
        });

        it("persists a refreshed FCM token for that user", async () => {
          const { rerender } = renderSplash({ user: null });
          await act(async () => {});
          const onRefresh = (mockOnTokenRefresh.mock.calls[0] as any[])[0];

          signInAfterMount(rerender);
          await act(async () => {});
          mockAddMessagingToken.mockClear();
          await act(async () => {
            await onRefresh("refreshed-token");
          });

          expect(mockAddMessagingToken).toHaveBeenCalledWith({
            user: signedIn,
            token: "refreshed-token",
          });
        });
      });
      // On a device the user arrives after Splash mounts (auto-login resolves
      // later), so the token callbacks must see the user in state now, not the
      // one from the first render.
      it("persists the token when the user signs in after Splash mounted", async () => {
        const { mockNavigation, rerender } = renderSplash();
        await act(async () => {});
        expect(mockAddMessagingToken).not.toHaveBeenCalled();

        (global as any).__splashTestUserState = {
          ...baseUserState,
          user: { uid: "user-123", email: "test@example.com" },
        };
        rerender(<SplashHOC navigation={mockNavigation as any} />);
        await act(async () => {});

        expect(mockAddMessagingToken).toHaveBeenCalledWith({
          user: { uid: "user-123", email: "test@example.com" },
          token: "mock-fcm-token",
        });
      });

      it("persists a refreshed token for a user who signed in after Splash mounted", async () => {
        const { mockNavigation, rerender } = renderSplash();
        await act(async () => {});
        const user = {
          uid: "user-123",
          email: "test@example.com",
          messagingToken: ["old-token"],
        };
        (global as any).__splashTestUserState = { ...baseUserState, user };
        rerender(<SplashHOC navigation={mockNavigation as any} />);
        await act(async () => {});

        const onRefresh = (mockOnTokenRefresh.mock.calls[0] as any)[0];
        await act(async () => {
          await onRefresh("refreshed-token");
        });

        expect(mockAddMessagingToken).toHaveBeenLastCalledWith({
          user,
          token: "refreshed-token",
        });
      });

      it("does not add a refreshed token the user already has", async () => {
        renderSplash({
          user: {
            uid: "user-123",
            email: "test@example.com",
            messagingToken: ["mock-fcm-token", "tok-a"],
          } as any,
        });
        await act(async () => {});
        mockAddMessagingToken.mockClear();

        const onRefresh = (mockOnTokenRefresh.mock.calls[0] as any)[0];
        await act(async () => {
          await onRefresh("tok-a");
        });

        expect(mockAddMessagingToken).not.toHaveBeenCalled();
      });
    });
  });

  // ─── Deep link handling ──────────────────────────────────────────────────────

  describe("deep link handling", () => {
    it("registers a deep link listener via onLink on mount", async () => {
      renderSplash();
      await act(async () => {});
      expect(mockOnLink).toHaveBeenCalledTimes(1);
    });

    it("checks for an initial deep link when no invitation exists in state", async () => {
      renderSplash({ invitation: null });
      await act(async () => {});
      expect(mockGetInitialLink).toHaveBeenCalledTimes(1);
    });

    it("skips initial deep link check when invitation already exists in state", async () => {
      renderSplash({
        invitation: {
          id: "inv-1",
          type: "guest",
          houseId: "h1",
          inviterId: "",
          ownerId: "",
          email: "g@e.com",
          initialPhase: "Basic",
          expirationDate: new Date(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
      await act(async () => {});
      expect(mockGetInitialLink).not.toHaveBeenCalled();
    });

    it("dispatches initializeInvitation when initial link has invitation type", async () => {
      const invitationLink = {
        url: "regroup-app://?type=invitation&house=h1&email=a@b.com",
      };
      mockGetInitialLink.mockResolvedValueOnce(invitationLink);

      renderSplash({ invitation: null });
      await act(async () => {});

      // parseAppLink + deliverAppLink build the invitation from the link.
      expect(mockInitInvitation).toHaveBeenCalledTimes(1);
      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "user/initializeInvitation",
          payload: expect.objectContaining({ houseId: "h1", email: "a@b.com" }),
        }),
      );
    });

    describe("links delivered through parseAppLink / deliverAppLink", () => {
      const signedInUser = { uid: "u1", isAnonymous: false, email: "g@rats-e2e.com" };
      let navigateToInvitation: jest.SpyInstance;
      beforeEach(() => {
        navigateToInvitation = jest
          .spyOn(improvedNavigationService, "navigateToInvitation")
          .mockImplementation(() => {});
      });
      afterEach(() => navigateToInvitation.mockRestore());

      const linkListener = () =>
        (mockOnLink.mock.calls[0] as any[])[0] as (link: { url: string }) => void;

      it("tells the user when an invitation link is broken, instead of doing nothing", async () => {
        const { Alert } = require("react-native");
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        renderSplash({ user: signedInUser, loggedIn: true });
        await act(async () => {});
        act(() => linkListener()({ url: "regroup-app://invite?token=bad!" }));

        expect(alert).toHaveBeenCalledTimes(1);
        expect(navigateToInvitation).not.toHaveBeenCalled();
        alert.mockRestore();
      });

      it("opens the invitation screen for an invitation link received while signed in", async () => {
        renderSplash({ user: signedInUser, loggedIn: true });
        await act(async () => {});
        act(() => linkListener()({ url: "regroup-app://?type=invitation&token=tok-1" }));

        expect(mockDispatch).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "user/initializeInvitation",
            payload: expect.objectContaining({ token: "tok-1" }),
          }),
        );
        expect(navigateToInvitation).toHaveBeenCalledTimes(1);
      });

      it("holds a checkout return received while anonymous and routes nothing", async () => {
        renderSplash({ user: { uid: "anon", isAnonymous: true }, loggedIn: true });
        await act(async () => {});
        act(() => linkListener()({ url: "regroup-app://app/checkout-return?result=success" }));

        expect(mockDispatch).toHaveBeenCalledWith({
          type: "user/setPendingAppLink",
          payload: { kind: "checkout-return", result: "success" },
        });
        expect(navigateToInvitation).not.toHaveBeenCalled();
      });

      // Task 10: the checkout hand-back refreshes the plan state once.
      it("refreshes the plan state for a checkout return received while signed in", async () => {
        mockRefreshPlanState.mockClear();
        renderSplash({ user: signedInUser, loggedIn: true });
        await act(async () => {});
        act(() => linkListener()({ url: "regroup-app://app/checkout-return?result=success" }));

        expect(mockRefreshPlanState).toHaveBeenCalledTimes(1);
        expect(mockRefreshPlanState.mock.calls[0][1]).toMatchObject({ uid: "u1" });
        expect(navigateToInvitation).not.toHaveBeenCalled();
      });

      it("refreshes the plan state once when a held checkout return is delivered at sign-in", async () => {
        mockRefreshPlanState.mockClear();
        renderSplash({
          user: signedInUser,
          loggedIn: true,
          pendingAppLink: { kind: "checkout-return", result: "portal" },
          pendingAppLinkReceivedAt: Date.now(),
        });
        await act(async () => {});

        expect(mockDispatch).toHaveBeenCalledWith({ type: "user/clearPendingAppLink" });
        expect(mockRefreshPlanState).toHaveBeenCalledTimes(1);
      });

      const tapListener = () =>
        (mockOnNotificationTap.mock.calls[0] as any[])[0] as (target: {
          screen: string;
          houseId?: string;
        }) => void;

      it("opens a notification tap's screen for the signed-in user", async () => {
        renderSplash({ user: signedInUser, loggedIn: true });
        await act(async () => {});
        act(() => tapListener()({ screen: "residentPayment" }));

        expect(mockOpenNotificationScreen).toHaveBeenCalledTimes(1);
        const [target, env] = mockOpenNotificationScreen.mock.calls[0] as [
          unknown,
          { getUser: () => unknown },
        ];
        expect(target).toEqual({ screen: "residentPayment" });
        expect(env.getUser()).toMatchObject({ uid: "u1" });
      });

      it("opens a tap for the push's house with the claims of state.user.token and the house switcher", async () => {
        renderSplash({
          user: signedInUser,
          loggedIn: true,
          token: { claims: { superAdmin: { hA: true, hB: true }, admin: {}, guest: {} } },
        } as any);
        await act(async () => {});
        act(() => tapListener()({ screen: "paymentDashboard", houseId: "hB" }));

        const [target, env] = mockOpenNotificationScreen.mock.calls[0] as [
          unknown,
          { getClaims: () => unknown; selectHouse: (houseId: string) => void },
        ];
        expect(target).toEqual({ screen: "paymentDashboard", houseId: "hB" });
        expect(env.getClaims()).toEqual({ superAdmin: { hA: true, hB: true }, admin: {}, guest: {} });
        env.selectHouse("hB");
        expect(mockDispatch).toHaveBeenCalledWith({ type: "houses/selectHouseById", payload: "hB" });
      });

      it("holds a notification tap made while anonymous and opens nothing", async () => {
        renderSplash({ user: { uid: "anon", isAnonymous: true }, loggedIn: true });
        await act(async () => {});
        act(() => tapListener()({ screen: "paymentDashboard" }));

        expect(mockDispatch).toHaveBeenCalledWith({
          type: "user/setPendingAppLink",
          payload: { kind: "notification", screen: "paymentDashboard" },
        });
        expect(mockOpenNotificationScreen).not.toHaveBeenCalled();
      });

      it("opens a held notification tap once a user is signed in", async () => {
        renderSplash({
          user: signedInUser,
          loggedIn: true,
          pendingAppLink: { kind: "notification", screen: "residentPayment" },
          pendingAppLinkReceivedAt: Date.now(),
        });
        await act(async () => {});

        expect(mockDispatch).toHaveBeenCalledWith({ type: "user/clearPendingAppLink" });
        expect(mockOpenNotificationScreen).toHaveBeenCalledTimes(1);
        expect(mockOpenNotificationScreen.mock.calls[0][0]).toEqual({ screen: "residentPayment" });
      });

      it("ignores a link parseAppLink does not claim", async () => {
        renderSplash({ user: signedInUser, loggedIn: true });
        await act(async () => {});
        act(() => linkListener()({ url: "https://evil.example/invite?token=abc" }));

        expect(mockInitInvitation).not.toHaveBeenCalled();
        expect(navigateToInvitation).not.toHaveBeenCalled();
      });

      it("delivers a held link once a user is signed in, clearing it", async () => {
        const held = { kind: "invitation", token: "tok-2" };
        renderSplash({
          user: signedInUser,
          loggedIn: true,
          pendingAppLink: held,
          pendingAppLinkReceivedAt: Date.now(),
        });
        await act(async () => {});

        expect(mockDispatch).toHaveBeenCalledWith({ type: "user/clearPendingAppLink" });
        expect(navigateToInvitation).toHaveBeenCalledTimes(1);
      });

      it("drops a held link older than 15 minutes on sign-in", async () => {
        renderSplash({
          user: signedInUser,
          loggedIn: true,
          pendingAppLink: { kind: "invitation", token: "tok-old" },
          pendingAppLinkReceivedAt: Date.now() - 16 * 60 * 1000,
        });
        await act(async () => {});

        expect(mockDispatch).toHaveBeenCalledWith({ type: "user/clearPendingAppLink" });
        expect(navigateToInvitation).not.toHaveBeenCalled();
      });

      it("keeps a held link while the user is anonymous", async () => {
        renderSplash({
          user: { uid: "anon", isAnonymous: true },
          loggedIn: true,
          pendingAppLink: { kind: "checkout-return", result: "success" },
        });
        await act(async () => {});

        expect(mockDispatch).not.toHaveBeenCalledWith({ type: "user/clearPendingAppLink" });
      });
    });
  });

  // ─── Cleanup on unmount ──────────────────────────────────────────────────────

  describe("cleanup on unmount", () => {
    it("calls the auth unsubscribe when component unmounts", async () => {
      mockOnAuthStateChanged.mockImplementationOnce((cb: (u: null) => void) => {
        cb(null);
        return mockUnsubscribeAuth;
      });

      const { unmount } = renderSplash();
      await act(async () => {});
      act(() => {
        unmount();
      });

      expect(mockUnsubscribeAuth).toHaveBeenCalledTimes(1);
    });

    it("listens for notification taps from mount and stops on unmount", async () => {
      const offTap = jest.fn();
      mockOnNotificationTap.mockReturnValueOnce(offTap);

      const { unmount } = renderSplash();
      await act(async () => {});
      expect(mockListenForNotificationTaps).toHaveBeenCalledTimes(1);
      act(() => {
        unmount();
      });

      expect(mockStopTapSources).toHaveBeenCalledTimes(1);
      expect(offTap).toHaveBeenCalledTimes(1);
    });

    it("calls the deep link unsubscribe when component unmounts", async () => {
      const linkUnsub = jest.fn();
      mockOnLink.mockReturnValueOnce(linkUnsub);

      const { unmount } = renderSplash();
      await act(async () => {});
      act(() => {
        unmount();
      });

      expect(linkUnsub).toHaveBeenCalledTimes(1);
    });
  });
});
