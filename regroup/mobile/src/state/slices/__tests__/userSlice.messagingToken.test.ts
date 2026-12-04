// The addMessagingToken thunk: the write goes through the arrayUnion service
// call, and the app's copy of the user gains the token once it lands.

jest.mock("../../../../firebase-setup", () => ({ firestore: {}, functions: {} }));
jest.mock("../../../services/users", () => ({ userCollection: {} }));
jest.mock("../../../services/messagingToken", () => ({ addMessagingToken: jest.fn() }));
jest.mock("../../../util/user", () => ({ getFirebaseUserFromUserCredential: jest.fn() }));
jest.mock("../../../util/subscription", () => ({ subscriptionStatus: jest.fn() }));
jest.mock("../../../navigation/service", () => ({
  __esModule: true,
  default: { navigate: jest.fn(), reset: jest.fn(), goBack: jest.fn() },
  navigationRef: { current: null },
}));
jest.mock("@react-navigation/native", () => ({
  CommonActions: { reset: jest.fn((payload) => payload), navigate: jest.fn() },
}));

import { configureStore } from "@reduxjs/toolkit";
import { getAuth } from "@react-native-firebase/auth";
import * as messagingTokenService from "../../../services/messagingToken";
import userReducer from "../userSlice";
import { addMessagingToken } from "../userMessagingToken";
import { User } from "../../../entities/User";

const mockAdd = messagingTokenService.addMessagingToken as jest.Mock;

function storeWith(messagingToken: string[] | undefined) {
  const initial = userReducer(undefined, { type: "@@INIT" });
  const user = { id: "u1", messagingToken } as unknown as User;
  return configureStore({
    reducer: { user: userReducer },
    preloadedState: { user: { ...initial, user } },
  });
}

beforeEach(() => {
  mockAdd.mockReset();
  mockAdd.mockResolvedValue(undefined);
});

describe("addMessagingToken thunk", () => {
  // Owner decision 2026-12-02 (M8 follow-up): anonymous sessions get no push
  // token, whatever path asks for one.
  it("never saves a token for an anonymous user", async () => {
    const store = storeWith([]);
    const anon = { id: "anon-1", isAnonymous: true, messagingToken: [] } as unknown as User;

    await store.dispatch(addMessagingToken({ user: anon, token: "tok-new" }));

    expect(mockAdd).not.toHaveBeenCalled();
    expect(store.getState().user.user?.messagingToken).toEqual([]);
  });

  // Sign-up converts the anonymous account in place; the state must stop
  // calling the session anonymous, or nothing keyed on it treats the new
  // account as real.
  it("a sign-up (createUser) ends the anonymous session in state", () => {
    const initial = userReducer(undefined, { type: "@@INIT" });
    const state = userReducer(
      { ...initial, anonymous: true },
      { type: "user/createUser/fulfilled", payload: { id: "u1", isAnonymous: false } },
    );

    expect(state.anonymous).toBe(false);
  });

  it("never saves a token while Firebase Auth's current user is anonymous", async () => {
    const auth = getAuth() as unknown as { currentUser: unknown };
    const before = auth.currentUser;
    auth.currentUser = { uid: "u1", isAnonymous: true };
    try {
      const store = storeWith([]);
      const user = store.getState().user.user as User;

      await store.dispatch(addMessagingToken({ user, token: "tok-new" }));

      expect(mockAdd).not.toHaveBeenCalled();
    } finally {
      auth.currentUser = before;
    }
  });

  it("saves the token for the user and adds it to the stored user", async () => {
    const store = storeWith(["tok-old"]);
    const user = store.getState().user.user as User;

    await store.dispatch(addMessagingToken({ user, token: "tok-new" })).unwrap();

    expect(mockAdd).toHaveBeenCalledWith("u1", "tok-new");
    expect(store.getState().user.user?.messagingToken).toEqual(["tok-old", "tok-new"]);
  });

  it("starts the list for a user with no tokens", async () => {
    const store = storeWith(undefined);
    const user = store.getState().user.user as User;

    await store.dispatch(addMessagingToken({ user, token: "tok-new" })).unwrap();

    expect(store.getState().user.user?.messagingToken).toEqual(["tok-new"]);
  });

  it("does not list a token twice in the stored user", async () => {
    const store = storeWith(["tok-a"]);
    const user = store.getState().user.user as User;

    await store.dispatch(addMessagingToken({ user, token: "tok-a" })).unwrap();

    expect(store.getState().user.user?.messagingToken).toEqual(["tok-a"]);
  });

  it("leaves the stored user unchanged and rejects when the write fails", async () => {
    mockAdd.mockRejectedValue(new Error("permission-denied"));
    const store = storeWith(["tok-old"]);
    const user = store.getState().user.user as User;

    await expect(
      store.dispatch(addMessagingToken({ user, token: "tok-new" })).unwrap(),
    ).rejects.toMatchObject({ message: "permission-denied" });
    expect(store.getState().user.user?.messagingToken).toEqual(["tok-old"]);
  });
});
