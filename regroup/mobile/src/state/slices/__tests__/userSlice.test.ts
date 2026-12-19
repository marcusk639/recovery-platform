// src/state/slices/__tests__/userSlice.test.ts

// Mock firebase-setup before any imports that depend on it
jest.mock("../../../../firebase-setup", () => ({
  firestore: {
    collection: jest.fn(() => ({
      doc: jest.fn(() => ({
        get: jest.fn(),
        set: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      })),
      get: jest.fn(),
      add: jest.fn(),
      where: jest.fn().mockReturnThis(),
    })),
  },
  functions: {
    httpsCallable: jest.fn(() => jest.fn()),
  },
}));

// Mock the users service so async thunks don't touch Firebase
jest.mock("../../../services/users", () => {
  const getUser = jest.fn();
  return {
  signInWithEmail: jest.fn(),
  anonymouslyLogin: jest.fn(),
  signOut: jest.fn(),
  getUser,
  // The login thunks load the user via getUserFinishingSetup; by default it
  // behaves like getUser (no setup recovery needed).
  getUserFinishingSetup: jest.fn(async (uid: string) => ({
    user: await getUser(uid),
    setupRecoveryFailed: false,
  })),
  createUser: jest.fn(),
  createAnonUser: jest.fn(),
  updateUser: jest.fn(),
  getAuthUser: jest.fn(),
  requestAccountVerification: jest.fn(),
  convertFirebaseUserToRatsUser: jest.fn(),
  userCollection: {},
  };
});

// Mock user utility
jest.mock("../../../util/user", () => ({
  getFirebaseUserFromUserCredential: jest.fn(),
}));

// Mock subscription utility
jest.mock("../../../util/subscription", () => ({
  subscriptionStatus: jest.fn(),
}));

// Mock Firebase Auth
jest.mock("@react-native-firebase/auth", () => () => ({
  signInWithEmailAndPassword: jest.fn(),
  signInAnonymously: jest.fn(),
  signOut: jest.fn(),
  currentUser: null,
}));

// Mock navigation service
jest.mock("../../../navigation/service", () => ({
  __esModule: true,
  default: {
    navigate: jest.fn(),
    reset: jest.fn(),
    goBack: jest.fn(),
  },
  navigationRef: { current: null },
  improvedNavigationService: {},
}));

// Mock @react-navigation/native
jest.mock("@react-navigation/native", () => ({
  CommonActions: {
    reset: jest.fn((payload) => payload),
    navigate: jest.fn(),
  },
  createRef: jest.fn(() => ({ current: null })),
}));

import { configureStore } from "@reduxjs/toolkit";
import * as userService from "../../../services/users";
import { subscriptionStatus } from "../../../util/subscription";
import { getFirebaseUserFromUserCredential } from "../../../util/user";
import userReducer, {
  clearError,
  setSignUpRole,
  setSubscriptionStatus,
  resetUserState,
  autoLogin,
  login,
} from "../userSlice";

describe("userSlice", () => {
  // Derive initialState from the reducer itself — no hardcoding
  const initialState = userReducer(undefined, { type: "@@INIT" });

  describe("Initial State", () => {
    it("returns the correct initial state shape", () => {
      expect(initialState.loggedIn).toBe(false);
      expect(initialState.user).toBeNull();
      expect(initialState.loading).toBe(true);
      expect(initialState.error).toBeNull();
      expect(initialState.loginFailed).toBe(false);
      expect(initialState.updatingFailed).toBe(false);
      expect(initialState.accountVerifyFailed).toBe(false);
      expect(initialState.signUpRole).toBeNull();
      expect(initialState.subscriptionStatus).toBeNull();
    });
  });

  describe("clearError", () => {
    it("clears error field", () => {
      const stateWithError = {
        ...initialState,
        error: { message: "Something went wrong" },
      };
      const state = userReducer(stateWithError, clearError());
      expect(state.error).toBeNull();
    });

    it("resets loginFailed to false", () => {
      const stateWithLoginFailed = {
        ...initialState,
        loginFailed: true,
      };
      const state = userReducer(stateWithLoginFailed, clearError());
      expect(state.loginFailed).toBe(false);
    });

    it("resets updatingFailed to false", () => {
      const stateWithUpdatingFailed = {
        ...initialState,
        updatingFailed: true,
      };
      const state = userReducer(stateWithUpdatingFailed, clearError());
      expect(state.updatingFailed).toBe(false);
    });

    it("resets accountVerifyFailed to false", () => {
      const stateWithVerifyFailed = {
        ...initialState,
        accountVerifyFailed: true,
      };
      const state = userReducer(stateWithVerifyFailed, clearError());
      expect(state.accountVerifyFailed).toBe(false);
    });

    it("clears all error fields at once", () => {
      const errorState = {
        ...initialState,
        error: "auth/wrong-password",
        loginFailed: true,
        updatingFailed: true,
        accountVerifyFailed: true,
      };
      const state = userReducer(errorState, clearError());
      expect(state.error).toBeNull();
      expect(state.loginFailed).toBe(false);
      expect(state.updatingFailed).toBe(false);
      expect(state.accountVerifyFailed).toBe(false);
    });

    it("is a no-op when there is no error", () => {
      const state = userReducer(initialState, clearError());
      expect(state.error).toBeNull();
      expect(state.loginFailed).toBe(false);
      expect(state.updatingFailed).toBe(false);
      expect(state.accountVerifyFailed).toBe(false);
    });
  });

  describe("setSignUpRole", () => {
    it("sets signUpRole to the provided role", () => {
      const state = userReducer(initialState, setSignUpRole("admin" as any));
      expect(state.signUpRole).toBe("admin");
    });

    it("overwrites a previously set signUpRole", () => {
      const stateWithRole = {
        ...initialState,
        signUpRole: "guest" as any,
      };
      const state = userReducer(stateWithRole, setSignUpRole("admin" as any));
      expect(state.signUpRole).toBe("admin");
    });
  });

  describe("setSubscriptionStatus", () => {
    it("sets subscriptionStatus to the provided value", () => {
      const state = userReducer(initialState, setSubscriptionStatus("active"));
      expect(state.subscriptionStatus).toBe("active");
    });

    it("sets subscriptionStatus to undefined when called with undefined", () => {
      const stateWithStatus = {
        ...initialState,
        subscriptionStatus: "active",
      };
      const state = userReducer(
        stateWithStatus,
        setSubscriptionStatus(undefined)
      );
      expect(state.subscriptionStatus).toBeUndefined();
    });

    it("overwrites an existing subscriptionStatus", () => {
      const stateWithStatus = {
        ...initialState,
        subscriptionStatus: "active",
      };
      const state = userReducer(
        stateWithStatus,
        setSubscriptionStatus("expired")
      );
      expect(state.subscriptionStatus).toBe("expired");
    });
  });

  describe("resetUserState", () => {
    it("resets loggedIn to false", () => {
      const loggedInState = {
        ...initialState,
        loggedIn: true,
        user: { uid: "user-123", email: "test@example.com" },
      };
      const state = userReducer(loggedInState, resetUserState());
      expect(state.loggedIn).toBe(false);
    });

    it("resets user to null", () => {
      const loggedInState = {
        ...initialState,
        user: { uid: "user-123", email: "test@example.com" },
      };
      const state = userReducer(loggedInState, resetUserState());
      expect(state.user).toBeNull();
    });

    it("resets entire state to initial values", () => {
      const dirtyState = {
        ...initialState,
        loggedIn: true,
        loading: false,
        updating: true,
        updatingFailed: true,
        updatingSuccessful: true,
        user: { uid: "user-123" },
        loggingIn: true,
        loggingOut: true,
        creatingUser: true,
        accountVerifyFailed: true,
        error: "some-error",
        houseCodeErrorMessage: "invalid code",
        signUpRole: "admin" as any,
        autoLoggingIn: true,
        anonLoggingIn: true,
        anonUser: { uid: "anon-456" },
        anonymous: true,
        invitation: { id: "inv-1" } as any,
        loginFailed: true,
        loggingOutSuccessful: true,
        token: { claims: { admin: true } },
        subscriptionStatus: "active",
      };
      const state = userReducer(dirtyState, resetUserState());
      expect(state).toEqual(initialState);
    });
  });

  // Regression coverage for 2026-07-05: autoLogin (the path virtually every
  // returning user takes, unlike the explicit email/password `login` thunk)
  // never dispatched setSubscriptionStatus, so state.subscriptionStatus
  // stayed null until the user explicitly logged out and back in.
  describe("autoLogin", () => {
    function buildStore() {
      return configureStore({ reducer: { user: userReducer } });
    }

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it("dispatches setSubscriptionStatus so subscriptionStatus is populated on the auto-login path", async () => {
      const fakeUser = { id: "user-1" };
      (userService.getUser as jest.Mock).mockResolvedValue(fakeUser);
      (userService.getAuthUser as jest.Mock).mockResolvedValue({
        claims: {},
      });
      (subscriptionStatus as jest.Mock).mockReturnValue("active");

      const store = buildStore();
      await store.dispatch(autoLogin({ uid: "user-1" } as any) as any);

      expect(subscriptionStatus).toHaveBeenCalledWith(fakeUser);
      expect(store.getState().user.subscriptionStatus).toBe("active");
    });
  });

  // An Auth account with no users doc (sign-up stopped between the Auth
  // create and the doc write) recreates the doc on either login path, as
  // autoLogin always meant to, instead of failing every sign-in.
  describe("a signed-in account with no users doc", () => {
    function buildStore() {
      return configureStore({ reducer: { user: userReducer } });
    }

    beforeEach(() => {
      jest.clearAllMocks();
      (userService.getUser as jest.Mock).mockResolvedValue(undefined);
      (userService.getAuthUser as jest.Mock).mockResolvedValue({ claims: {} });
    });

    it("login recreates the users doc from the Firebase user", async () => {
      const firebaseUser = { uid: "user-1", email: "a@example.com" };
      const recreated = { id: "user-1", uid: "user-1" };
      (userService.signInWithEmail as jest.Mock).mockResolvedValue({ user: firebaseUser });
      (getFirebaseUserFromUserCredential as jest.Mock).mockReturnValue(firebaseUser);
      (userService.convertFirebaseUserToRatsUser as jest.Mock).mockReturnValue(recreated);
      (userService.createAnonUser as jest.Mock).mockResolvedValue(recreated);

      const store = buildStore();
      const result = await store.dispatch(
        login({ email: "a@example.com", password: "pw" }) as any
      );

      expect(result.type).toBe("user/login/fulfilled");
      expect(userService.convertFirebaseUserToRatsUser).toHaveBeenCalledWith(
        {},
        { user: firebaseUser }
      );
      expect(userService.createAnonUser).toHaveBeenCalledWith(recreated);
      expect(store.getState().user.user).toEqual(recreated);
    });
  });
});

describe('logging back in after a logout', () => {
  const afterLogout = { loggingOutSuccessful: true } as any;

  it.each([
    ['login', { type: 'user/login/fulfilled', payload: { user: { id: 'u1' }, token: 't' } }],
    ['autoLogin', { type: 'user/autoLogin/fulfilled', payload: { user: { id: 'u1' }, token: 't' } }],
    ['createUser', { type: 'user/createUser/fulfilled', payload: { id: 'u1' } }],
  ])('%s clears the logged-out flag, or Personal spins forever', (_name, action) => {
    const initial = userReducer(undefined, { type: '@@init' });
    const state = userReducer({ ...initial, ...afterLogout }, action as any);
    expect(state.loggingOutSuccessful).toBe(false);
  });
});
