import React, { useState, useEffect, useCallback, useRef } from "react";
import { View, StyleSheet } from "react-native";
import {
  AuthorizationStatus,
  getMessaging,
  getToken,
  onMessage as onFirebaseMessage,
  onTokenRefresh,
  requestPermission,
  setBackgroundMessageHandler,
} from "@react-native-firebase/messaging";
import { getAuth, onAuthStateChanged } from "@react-native-firebase/auth";
import { normalize } from "../../styles/theme";
import { RatsLogo } from "../../components/rats-logo";
import { getInitialLink, onLink } from "../../services/native-deep-links";
import { parseAppLink } from "../../services/appLinks/parseAppLink";
import { reportBrokenInvitationLink } from "../../services/appLinks/brokenInvitation";
import { refreshPlanState } from "../../services/planState";
import { queryClient } from "../../state/queryClient";
import {
  deliverAppLink,
  deliverPendingAppLink,
  isSignedInUser,
} from "../../services/appLinks/deliverAppLink";
import {
  anonymouslyLogin,
  autoLogin,
  loginFailedAction,
} from "../../state/slices/userSlice";
import { addMessagingToken } from "../../state/slices/userMessagingToken";
import { logException } from "../../util/logging";
import { subscriptionStatus } from "../../util/subscription";
import { User } from "../../entities/User";
import { NativeDeepLink } from "../../services/native-deep-links";
import { displayRemoteMessage } from "../../services/notifications/remoteMessage";
import {
  listenForNotificationTaps,
  onNotificationTap,
} from "../../services/notifications/notificationTaps";
import {
  openNotificationScreen,
  type TapTarget,
} from "../../services/notifications/notificationTap";
import { notificationTapEnv } from "../../services/notifications/notificationTapEnv";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RootStackParamList } from "../../navigation/types";
import { DeepLinkTester } from "../../components/DeepLinkTester";
import { isE2EBuild } from "../../config/env";
import { logDebug, logError, logWarn } from "../../util/simple-debug-logger";
import { wait } from "../../util/display";
import { useAppSelector, useAppDispatch } from "../../state/store";

export const splashStyles = StyleSheet.create({
  container: {
    flex: 1,
    padding: normalize(10),
    justifyContent: "center",
  },
});

interface SplashProps {
  navigation: NativeStackNavigationProp<RootStackParamList>;
}

/**
 * Splash Screen (HOC)
 *
 * Handles app initialization, authentication, and deep linking.
 *
 * @migrated Phase 2.2 - Converted from old Redux to RTK
 * Changes:
 * - Removed old Redux action imports (import * as userActions)
 * - Updated imports to use RTK thunks from userSlice
 * - Updated selector to use state.user (removed 'as any' cast)
 * - Replaced 6 dispatch calls with RTK thunks (.unwrap() for error handling)
 * - Added comments for missing thunks (updateUser, setSubscriptionStatus)
 */
/**
 * Push permission and the FCM token are for a real account only, never an
 * anonymous session (owner decision 2026-12-02): the user doc must not be
 * anonymous, and nor may Firebase Auth's user (an older anonymous doc may
 * lack the flag). Sign-up converts the session in place and replaces the
 * user in state, so the token effect runs again then.
 */
function isRealAccount(user: Parameters<typeof isSignedInUser>[0]): boolean {
  return isSignedInUser(user) && getAuth().currentUser?.isAnonymous !== true;
}

export const withSplash = <P extends object>(
  WrappedComponent: React.ComponentType<P>,
) => {
  /**
   * Shows Splash screen then navigates
   */
  const Splash: React.FC<SplashProps> = (props) => {
    const dispatch = useAppDispatch();
    const userState = useAppSelector((state) => state.user);

    const [appIsReady, setAppIsReady] = useState(false);
    const [secondsWithoutTransition, setSecondsWithoutTransition] = useState(0);
    const [subscriptionChecked, setSubscriptionChecked] = useState(false);
    const [permissions, setPermissions] = useState<any>(null);

    const authFlag = useRef(true);
    const authSubscriptionRef = useRef<(() => void) | null>(null);
    const onTokenRefreshListenerRef = useRef<(() => any) | null>(null);
    const linkSubscriptionRef = useRef<(() => void) | null>(null);
    // The token handlers outlive the render that created them (the refresh
    // listener is registered once at mount, before autoLogin sets the user),
    // so they read the user and dispatch from here, never from a render's
    // closure. That also keeps them stable, so the token is read once per user.
    const latest = useRef({ userState, dispatch });
    useEffect(() => {
      latest.current = { userState, dispatch };
    }, [userState, dispatch]);

    const initBackgroundMessageHandler = useCallback(() => {
      setBackgroundMessageHandler(getMessaging(), async (_message) => {
        // Background handler runs in headless JS context — keep it a
        // no-op here. If app-level handling is needed, dispatch a
        // structured action rather than logging the full payload
        // (FCM data may contain PII).
      });
    }, []);

    const updateTokenIfNecessary = useCallback(
      async (fcmToken: string) => {
        const { user, updating, loggingOut } = latest.current.userState;
        // iOS reports the current token at every launch, not only on rotation,
        // so a token already saved is skipped. The write adds to the stored
        // list (arrayUnion) instead of writing this device's copy of it, which
        // would drop a token another device saved since that copy was read.
        // While logging out, the user in state is the one leaving: logout
        // has just taken this device's token off them (M8), and FCM may
        // hand out a new one before the sign-out lands. An anonymous session
        // gets no token (owner decision 2026-12-02).
        if (
          !isRealAccount(user) ||
          updating ||
          loggingOut ||
          user?.messagingToken?.includes(fcmToken)
        ) {
          return;
        }
        try {
          await latest.current.dispatch(
            addMessagingToken({ user: user as User, token: fcmToken }),
          ).unwrap();
        } catch (error) {
          // The thunk declining (an anonymous Auth user) is not a failure.
          if ((error as { name?: string } | null)?.name === "ConditionError") return;
          logException(error, "Failed to persist messaging token");
        }
      },
      [],
    );

    const handleMessagingToken = useCallback(async () => {
      try {
        const authStatus = await requestPermission(getMessaging());
        const granted =
          authStatus === AuthorizationStatus.AUTHORIZED ||
          authStatus === AuthorizationStatus.PROVISIONAL;
        if (!granted) {
          logException(
            new Error("FCM permission denied"),
            "Splash - push notification permission denied",
          );
          return;
        }
        const messagingToken = await getToken(getMessaging());
        updateTokenIfNecessary(messagingToken);
      } catch (error) {
        logException(error, "Splash - failed to request FCM permission");
      }
    }, [updateTokenIfNecessary]);

    // What a delivered link or notification tap may do, read from `latest`
    // (the listeners are registered once, at mount). A tap opens its screen
    // for the user signed in when it opens, in the push's house (S9a).
    const deliveryContext = useCallback(
      () => ({
        signedIn: isSignedInUser(latest.current.userState.user),
        dispatch: latest.current.dispatch,
        onCheckoutReturn: () => refreshPlanState(queryClient, latest.current.userState.user),
        onNotificationTap: (target: TapTarget) => {
          openNotificationScreen(
            target,
            notificationTapEnv(
              () => ({
                user: latest.current.userState.user,
                token: latest.current.userState.token,
              }),
              latest.current.dispatch,
            ),
          );
        },
      }),
      [],
    );

    // Parses and delivers an app link (services/appLinks).
    const handleLink = useCallback((link: NativeDeepLink) => {
      const appLink = parseAppLink(link.url);
      logDebug("Splash - Link kind:", appLink?.kind ?? null);
      if (appLink) {
        deliverAppLink(appLink, deliveryContext());
      } else {
        reportBrokenInvitationLink(link.url);
      }
      return appLink;
    }, [deliveryContext]);

    const listenToLink = useCallback(() => {
      linkSubscriptionRef.current = onLink(handleLink);
    }, [handleLink]);

    const authUser = useCallback((): Promise<any> => {
      return new Promise((resolve, reject) => {
        authSubscriptionRef.current = onAuthStateChanged(
          getAuth(),
          async (_user) => {
            if (_user) {
              resolve(_user);
            } else {
              reject("Could not log in");
            }
          },
        );
      });
    }, []);

    const registerMessageTokenListener = useCallback(() => {
      onTokenRefreshListenerRef.current = onTokenRefresh(
        getMessaging(),
        updateTokenIfNecessary,
      );
    }, [updateTokenIfNecessary]);

    const anonymouslyLoginHandler = useCallback(async () => {
      try {
        await dispatch(anonymouslyLogin()).unwrap();
      } catch (error) {
        // do nothing
      }
    }, [dispatch]);

    const checkSubscriptionStatus = useCallback(() => {
      const { user } = userState;
      if (user && !subscriptionChecked) {
        // Note: setSubscriptionStatus should be imported from userSlice if available
        // dispatch(setSubscriptionStatus(subscriptionStatus(user as User) as string));
        setSubscriptionChecked(true);
      }
    }, [userState, subscriptionChecked, dispatch]);

    const loginIfNecessary = useCallback(async () => {
      const {
        user,
        anonLoggingIn,
        loggingIn,
        loginFailed: userLoginFailed,
      } = userState;
      if (!anonLoggingIn && !loggingIn && userLoginFailed && !user) {
        await anonymouslyLoginHandler();
      }
    }, [userState, anonymouslyLoginHandler]);

    const appIsReadyCheck = useCallback(() => {
      const user = userState.user;
      const invitation = userState.invitation;

      // Ready once auth state has RESOLVED: a real user, a pending invitation,
      // OR a confirmed no-user (loginFailed). Anonymous login still runs in the
      // background, but the unauthenticated landing/browse experience must not
      // be gated behind it — otherwise any anon-login hiccup traps the user on
      // the splash screen with no recourse.
      if (user || invitation || userState.loginFailed) {
        return true;
      } else {
        return false;
      }
    }, [userState]);

    // componentDidMount
    useEffect(() => {
      const initialize = async () => {
        const { invitation } = userState;
        logDebug("Splash - componentDidMount called");
        logDebug("Splash - invitation:", invitation);

        // Check for initial deep link FIRST, before authentication
        // This ensures invitation is in Redux state before initial route is determined
        if (!invitation) {
          logDebug(
            "Splash - No invitation in state, checking for initial deep link",
          );
          // Auth has not resolved yet, so this delivers as signed out: an
          // invitation is stored for the initial route decision (signup, or
          // the invitation screen for a signed-in user), anything else is held
          // until sign-in.
          const initialLink = await getInitialLink();
          const appLink = initialLink ? handleLink(initialLink) : null;
          if (appLink?.kind === "invitation" || appLink?.kind === "invitation-legacy") {
            // Wait a moment for Redux state to update
            await wait(100);
          }
        }

        registerMessageTokenListener();
        initBackgroundMessageHandler();
        listenToLink();

        try {
          logDebug("Splash - Starting authentication flow");
          const authenticatedUser = await authUser();
          logDebug("Splash - Authenticated user:", authenticatedUser);
          await dispatch(autoLogin(authenticatedUser)).unwrap();
          logDebug("Splash - Auto login completed");
        } catch (error) {
          logError("Splash - Authentication failed:", error);
          dispatch(loginFailedAction());
        }
      };

      initialize();

      // Cleanup
      return () => {
        if (authSubscriptionRef.current) {
          authSubscriptionRef.current();
        }
        if (onTokenRefreshListenerRef.current) {
          onTokenRefreshListenerRef.current();
        }
        if (linkSubscriptionRef.current) {
          linkSubscriptionRef.current();
        }
      };
    }, []); // Empty dependency array - only run once on mount

    // Notification taps (push or rent reminder): every source from mount, each
    // tap delivered like an app link, so one made signed out is held until
    // sign-in (services/notifications/notificationTaps.ts).
    useEffect(() => {
      const stopSources = listenForNotificationTaps();
      const stopTaps = onNotificationTap((target) =>
        deliverAppLink({ kind: "notification", ...target }, deliveryContext()),
      );
      return () => {
        stopTaps();
        stopSources();
      };
    }, [deliveryContext]);

    // Foreground pushes: one listener for the component's lifetime, removed on
    // unmount. (Before RN 0.88 this ran in the render body, adding a listener
    // on every render, so one push could show several banners.)
    useEffect(
      () =>
        onFirebaseMessage(getMessaging(), (message) =>
          displayRemoteMessage(message),
        ),
      [],
    );

    // componentDidUpdate equivalent
    useEffect(() => {
      loginIfNecessary();
      checkSubscriptionStatus();
    }, [loginIfNecessary, checkSubscriptionStatus]);

    // Push permission and the token are for a real account only, never an
    // anonymous session (owner decision 2026-12-02); a sign-in changes
    // userState.user, so this runs again then.
    useEffect(() => {
      if (isRealAccount(userState.user)) {
        handleMessagingToken();
      }
    }, [userState.user, handleMessagingToken]);

    // A link held while signed out is delivered once a user signs in.
    const signedIn = isSignedInUser(userState.user);
    const pendingAppLink = userState.pendingAppLink ?? null;
    const pendingAppLinkReceivedAt = userState.pendingAppLinkReceivedAt ?? null;
    useEffect(() => {
      deliverPendingAppLink(
        { pendingAppLink, pendingAppLinkReceivedAt },
        { ...deliveryContext(), signedIn, dispatch },
      );
    }, [signedIn, pendingAppLink, pendingAppLinkReceivedAt, dispatch, deliveryContext]);

    useEffect(() => {
      const checkResult = appIsReadyCheck();
      if (!appIsReady && checkResult) {
        setAppIsReady(true);
      }
    }, [appIsReady, appIsReadyCheck]);

    useEffect(() => {
      if (secondsWithoutTransition === 10 && !appIsReady) {
        logException(new Error("App took longer than 10 seconds to load."));
      }
    }, [secondsWithoutTransition, appIsReady]);

    if (!appIsReady) {
      return (
        <View style={splashStyles.container}>
          <RatsLogo />
          <DeepLinkTester visible={isE2EBuild()} />
        </View>
      );
    } else {
      return <WrappedComponent {...(props as unknown as P)} />;
    }
  };

  return Splash;
};

export default withSplash;
