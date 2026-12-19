import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { User } from "../../entities/User";
import { Role } from "../../entities/Roles";
import { Invitation } from "../../entities/Invite";
import * as userService from "../../services/users";
import { getFirebaseUserFromUserCredential } from "../../util/user";
import { subscriptionStatus } from "../../util/subscription";
import type { User as FirebaseUser, UserCredential } from "@react-native-firebase/auth";
import { navigationRef } from "../../navigation/service";
import { CommonActions } from "@react-navigation/native";
import { Routes } from "../../navigation/types";
import { retrySetupRecovery } from "./setupRecoveryThunk";
import type { AppLink } from "../../services/appLinks/parseAppLink";
import { addMessagingToken } from "./userMessagingToken";
import { releaseDevicePushToken } from "../../services/pushTokenRelease";

/**
 * User State Interface
 * Manages authentication and user data
 */
interface UserState {
  loggedIn: boolean;
  loading: boolean;
  updating: boolean;
  updatingFailed: boolean;
  updatingSuccessful: boolean;
  user: Partial<User> | null;
  loggingIn: boolean;
  loggingOut: boolean;
  creatingUser: boolean;
  accountVerifyFailed: boolean;
  error: any;
  houseCodeErrorMessage: string | null;
  signUpRole: Role | null;
  autoLoggingIn: boolean;
  anonLoggingIn: boolean;
  anonUser: Partial<User> | null;
  anonymous: boolean;
  invitation: Invitation | null;
  // An app link that arrived while signed out (or anonymous), held until a
  // user signs in; services/appLinks/deliverAppLink.ts delivers it once, if
  // it is still fresh (received less than 15 minutes ago, epoch ms).
  pendingAppLink: AppLink | null;
  pendingAppLinkReceivedAt: number | null;
  loginFailed: boolean;
  loggingOutSuccessful: boolean;
  token: any;
  subscriptionStatus?: string | null;
  // finishOperatorSetup threw on login: OrgSetup blocks the wizard until Retry.
  setupRecoveryFailed: boolean;
}

const initialState: UserState = {
  loggedIn: false,
  loading: true,
  updating: false,
  updatingFailed: false,
  updatingSuccessful: false,
  user: null,
  loggingIn: false,
  loggingOut: false,
  creatingUser: false,
  accountVerifyFailed: false,
  error: null,
  houseCodeErrorMessage: null,
  signUpRole: null,
  autoLoggingIn: false,
  anonLoggingIn: false,
  anonUser: null,
  anonymous: false,
  invitation: null,
  pendingAppLink: null,
  pendingAppLinkReceivedAt: null,
  loginFailed: false,
  loggingOutSuccessful: false,
  token: { claims: {} },
  subscriptionStatus: null,
  setupRecoveryFailed: false,
};

/**
 * A signed-in account with no users doc (sign-up stopped between the Auth
 * create and the doc write) gets one built from its Firebase user, so it can
 * sign in again instead of failing every time.
 */
const recreateUserDoc = (firebaseUser: FirebaseUser) =>
  userService.createAnonUser(
    userService.convertFirebaseUserToRatsUser({}, {
      user: firebaseUser,
    } as UserCredential)
  );

// Async Thunks
export const login = createAsyncThunk(
  "user/login",
  async (
    { email, password }: { email: string; password: string },
    { dispatch }
  ) => {
    let user: any = await userService.signInWithEmail(email, password);
    user = getFirebaseUserFromUserCredential(user);
    const { user: found, setupRecoveryFailed } =
      await userService.getUserFinishingSetup(user.uid);
    const userEntity = found ?? (await recreateUserDoc(user));
    const token = await userService.getAuthUser(true);
    dispatch(setSubscriptionStatus(subscriptionStatus(userEntity)));
    return { user: userEntity, token, setupRecoveryFailed };
  }
);

export const anonymouslyLogin = createAsyncThunk(
  "user/anonymouslyLogin",
  async () => {
    let anonUser: any = await userService.anonymouslyLogin();
    anonUser = getFirebaseUserFromUserCredential(anonUser);
    let userEntity = await userService.getUser(anonUser.uid);
    if (userEntity === undefined) {
      userEntity = await userService.createAnonUser(anonUser);
    }
    return { user: userEntity };
  }
);

export const autoLogin = createAsyncThunk(
  "user/autoLogin",
  async (signedInUser: FirebaseUser, { dispatch }) => {
    let { user: userEntity, setupRecoveryFailed } =
      await userService.getUserFinishingSetup(signedInUser.uid);
    if (!userEntity) {
      userEntity = await recreateUserDoc(signedInUser);
    }
    const token = await userService.getAuthUser(true);
    // Hardened 2026-07-05: only the explicit email/password `login` thunk
    // dispatched setSubscriptionStatus — autoLogin (the path virtually every
    // returning user takes) never did, so state.user.subscriptionStatus
    // stayed null until the user explicitly logged out and back in, breaking
    // any paywall-gated UI reading this field.
    dispatch(setSubscriptionStatus(subscriptionStatus(userEntity)));
    return { user: userEntity, token, setupRecoveryFailed };
  }
);

export const logout = createAsyncThunk(
  "user/logout",
  async (_, { dispatch }) => {
    // Takes this device's push token off the account while its own
    // credentials can still write the users doc, and deletes it at FCM, so
    // the next person to sign in here doesn't get this account's pushes
    // (M8). Best effort: it never stops the sign-out.
    await releaseDevicePushToken().catch(() => undefined);
    await userService.signOut();
    // Cached server data (house, guests, paywall) belongs to the account that
    // signed out; the next account fetches its own. Required here, not
    // imported at the top, so importing this slice doesn't construct the
    // client.
    const { queryClient } = require("../queryClient") as typeof import("../queryClient");
    queryClient.clear();
    const result = await dispatch(anonymouslyLogin()).unwrap();

    // Reset navigation to the landing screen. InitialLanding lives in the auth
    // stack (PriorAuth), not the root stack, so the reset names both; a root
    // reset to InitialLanding alone left callers outside Profile (the
    // subscription gate's Sign out) in the main stack.
    setTimeout(() => {
      if (navigationRef.current) {
        navigationRef.current.dispatch(
          CommonActions.reset({
            index: 0,
            routes: [
              { name: Routes.PriorAuth, state: { index: 0, routes: [{ name: Routes.InitialLanding }] } },
            ],
          })
        );
      }
    }, 100);

    return result;
  }
);

export const updateUser = createAsyncThunk(
  "user/updateUser",
  async ({ user, updates }: { user: User; updates: Partial<User> }) => {
    const updatedUser = await userService.updateUser(user, updates);
    return updatedUser;
  }
);

export const createUser = createAsyncThunk(
  "user/createUser",
  async (userData: Partial<User>) => {
    const newUser = await userService.createUser(userData);
    return newUser;
  }
);

export const initialSignUp = createAsyncThunk(
  "user/initialSignUp",
  async ({
    user,
    potentialUserType,
  }: {
    user: Partial<User>;
    potentialUserType: string;
  }) => {
    const updatedUser = await userService.updateUser(user, {
      isAdmin: potentialUserType !== "guest",
    });
    return updatedUser;
  }
);

export const requestAccountVerification = createAsyncThunk(
  "user/requestAccountVerification",
  async ({
    houseCode,
    firstName,
    lastName,
    userId,
  }: {
    houseCode: string;
    firstName: string;
    lastName: string;
    userId: string;
  }) => {
    await userService.requestAccountVerification(
      houseCode,
      firstName,
      lastName,
      userId
    );
    return { houseCode, firstName, lastName, userId };
  }
);

// Slice
const userSlice = createSlice({
  name: "user",
  initialState,
  reducers: {
    loginFailed: (state) => {
      state.loginFailed = true;
      state.loading = false;
      state.loggingIn = false;
    },
    initializeInvitation: (state, action: PayloadAction<Invitation>) => {
      state.invitation = action.payload;
    },
    // Cleared once used (sign-up finished, accepted or left as a signed-in
    // user), on login and on logout: App.tsx routes with it.
    clearInvitation: (state) => {
      state.invitation = null;
    },
    setPendingAppLink: {
      reducer: (state, action: PayloadAction<{ link: AppLink; receivedAt: number }>) => {
        state.pendingAppLink = action.payload.link;
        state.pendingAppLinkReceivedAt = action.payload.receivedAt;
      },
      prepare: (link: AppLink, receivedAt: number = Date.now()) => ({
        payload: { link, receivedAt },
      }),
    },
    clearPendingAppLink: (state) => {
      state.pendingAppLink = null;
      state.pendingAppLinkReceivedAt = null;
    },
    setSignUpRole: (state, action: PayloadAction<Role>) => {
      state.signUpRole = action.payload;
    },
    setSubscriptionStatus: (
      state,
      action: PayloadAction<string | undefined>
    ) => {
      state.subscriptionStatus = action.payload;
    },
    clearError: (state) => {
      state.error = null;
      state.loginFailed = false;
      state.updatingFailed = false;
      state.accountVerifyFailed = false;
    },
    // The token after a forced refresh (claims-updates listener,
    // src/hooks/useClaimsUpdateRefresh.ts): role checks read its claims.
    tokenRefreshed: (state, action: PayloadAction<UserState["token"]>) => {
      state.token = action.payload;
    },
    resetUserState: () => {
      return initialState;
    },
  },
  extraReducers: (builder) => {
    // Login
    builder
      .addCase(login.pending, (state) => {
        state.loggingIn = true;
        state.loading = false;
        state.loginFailed = false;
        state.error = null;
      })
      .addCase(login.fulfilled, (state, action) => {
        // An invitation that arrived signed out survives the login (launch
        // spec §4.2, P5 Task 3): LoginForm then opens the invitation screen,
        // where the user accepts it or continues to the app.
        state.loggingOutSuccessful = false;
        state.user = action.payload.user;
        state.setupRecoveryFailed = action.payload.setupRecoveryFailed;
        state.token = action.payload.token;
        state.loggedIn = true;
        state.loggingIn = false;
        state.loading = false;
        state.loginFailed = false;
        state.anonymous = false;
        state.error = null;
      })
      .addCase(login.rejected, (state, action) => {
        state.loggingIn = false;
        state.loading = false;
        state.loginFailed = true;
        state.error = action.error;
      });

    // Anonymous Login
    builder
      .addCase(anonymouslyLogin.pending, (state) => {
        state.anonLoggingIn = true;
        state.loading = false;
      })
      .addCase(anonymouslyLogin.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.anonUser = action.payload.user;
        state.loggedIn = true;
        state.anonLoggingIn = false;
        state.loading = false;
        state.anonymous = true;
        state.loginFailed = false;
      })
      .addCase(anonymouslyLogin.rejected, (state, action) => {
        state.anonLoggingIn = false;
        state.loading = false;
        state.loginFailed = true;
        state.error = action.error;
      });

    // Auto Login
    builder
      .addCase(autoLogin.pending, (state) => {
        state.autoLoggingIn = true;
        state.loading = false;
      })
      .addCase(autoLogin.fulfilled, (state, action) => {
        state.loggingOutSuccessful = false;
        state.user = action.payload.user;
        state.setupRecoveryFailed = action.payload.setupRecoveryFailed;
        state.token = action.payload.token;
        state.loggedIn = true;
        state.anonymous = false;
        state.autoLoggingIn = false;
        state.loading = false;
        state.loginFailed = false;
      })
      .addCase(autoLogin.rejected, (state, action) => {
        state.autoLoggingIn = false;
        state.loading = false;
        state.loginFailed = true;
        state.error = action.error;
      });

    // Logout
    builder
      .addCase(logout.pending, (state) => {
        state.loggingOut = true;
        state.loggingOutSuccessful = false;
      })
      .addCase(logout.fulfilled, (state, action) => {
        // Nothing the signed-out user received survives into the next account.
        state.invitation = null;
        state.pendingAppLink = null;
        state.pendingAppLinkReceivedAt = null;
        state.user = action.payload.user;
        state.anonUser = action.payload.user;
        state.loggingOut = false;
        state.loggingOutSuccessful = true;
        state.loggedIn = true;
        state.anonymous = true;
        state.setupRecoveryFailed = false;
        state.subscriptionStatus = initialState.subscriptionStatus;
        state.token = initialState.token;
      })
      .addCase(logout.rejected, (state, action) => {
        state.loggingOut = false;
        state.error = action.error;
      });

    // SetupRecoveryPanel Retry (rejection keeps the flag set)
    builder.addCase(retrySetupRecovery.fulfilled, (state, action) => {
      state.user = action.payload.user;
      if (action.payload.token) state.token = action.payload.token;
      state.setupRecoveryFailed = false;
    });

    // Update User
    builder
      .addCase(updateUser.pending, (state) => {
        state.updating = true;
        state.updatingSuccessful = false;
        state.updatingFailed = false;
      })
      .addCase(updateUser.fulfilled, (state, action) => {
        state.user = action.payload;
        state.updating = false;
        state.updatingSuccessful = true;
      })
      .addCase(updateUser.rejected, (state, action) => {
        state.updating = false;
        state.updatingFailed = true;
        state.error = action.error;
      });

    builder.addCase(addMessagingToken.fulfilled, (state, action) => {
      const tokens = state.user?.messagingToken ?? [];
      if (state.user && !tokens.includes(action.payload)) {
        state.user.messagingToken = [...tokens, action.payload];
      }
    });

    // Create User
    builder
      .addCase(createUser.pending, (state) => {
        state.creatingUser = true;
      })
      .addCase(createUser.fulfilled, (state, action) => {
        state.loggingOutSuccessful = false;
        // Sign-up converts the anonymous session into a real account.
        state.anonymous = false;
        state.user = action.payload;
        state.creatingUser = false;
        state.loggedIn = true;
      })
      .addCase(createUser.rejected, (state, action) => {
        state.creatingUser = false;
        state.error = action.error;
      });

    // Account Verification
    builder
      .addCase(requestAccountVerification.pending, (state) => {
        state.accountVerifyFailed = false;
      })
      .addCase(requestAccountVerification.fulfilled, (state) => {
        state.accountVerifyFailed = false;
      })
      .addCase(requestAccountVerification.rejected, (state, action) => {
        state.accountVerifyFailed = true;
        state.error = action.error;
      });
  },
});

export const {
  loginFailed: loginFailedAction,
  initializeInvitation,
  clearInvitation,
  setPendingAppLink,
  clearPendingAppLink,
  setSignUpRole,
  setSubscriptionStatus,
  clearError,
  resetUserState,
  tokenRefreshed,
} = userSlice.actions;

export default userSlice.reducer;
