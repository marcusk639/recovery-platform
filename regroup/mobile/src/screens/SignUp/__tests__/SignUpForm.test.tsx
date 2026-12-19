/**
 * SignUpForm wrapper — updateUser .unwrap() regression
 *
 * Hardened 2026-07-05: `updateUser` dispatched the `updateUser` RTK thunk
 * without `.unwrap()`. dispatch(thunk) never rejects on its own — a failed
 * thunk resolves to a "rejected" action object instead of throwing — so the
 * surrounding `Promise.all([...]).catch(...)` in handleSubmit could never
 * catch a failed user update; the signup flow would navigate onward as if it
 * had succeeded. This test confirms the dispatched thunk's result is
 * unwrapped so a real failure propagates as a rejection.
 */

let capturedProps: any = null;
jest.mock("../SignUpFormView", () => (props: any) => {
  capturedProps = props;
  return null;
});

let mockInvitation: any = null;
let mockStateUser: any = { id: "user-1" };
const mockUnwrap = jest.fn((): Promise<any> => Promise.resolve({ id: "user-1" }));
const mockDispatch = jest.fn(() => ({ unwrap: mockUnwrap }));
jest.mock("../../../state/store", () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: any) =>
    selector({
      user: {
        user: mockStateUser,
        invitation: mockInvitation,
        signUpRole: null,
      },
    }),
}));

const mockCreateUserThunkCreator = jest.fn((arg: any) => ({
  type: "user/createUser",
  arg,
}));
const mockUpdateUserThunkCreator = jest.fn((arg: any) => ({
  type: "user/updateUser",
  arg,
}));
jest.mock("../../../state/slices/userSlice", () => ({
  createUser: (arg: any) => mockCreateUserThunkCreator(arg),
  updateUser: (arg: any) => mockUpdateUserThunkCreator(arg),
}));

const mockCreateGuest = jest.fn();
const mockCreateAdmin = jest.fn();
jest.mock("../../../state/queries/guestQueries", () => ({
  useCreateGuest: () => ({ mutateAsync: mockCreateGuest }),
}));
jest.mock("../../../state/queries/adminQueries", () => ({
  useCreateAdmin: () => ({ mutateAsync: mockCreateAdmin }),
}));

const mockRedeemInvitation = jest.fn();
jest.mock("../../../services/invitations", () => ({
  redeemInvitation: (token: string) => mockRedeemInvitation(token),
}));
const mockUpdateSubscriptionGuests = jest.fn();
jest.mock("../../../services/subscription", () => ({
  updateSubscriptionGuests: (arg: any) => mockUpdateSubscriptionGuests(arg),
}));
jest.mock("../../../services/users", () => ({
  getAuthUser: jest.fn(() => Promise.resolve({})),
}));

import React from "react";
import { render, act } from "@testing-library/react-native";
import SignUpFormWrapper from "../SignUpForm";
import { Routes } from "../../../navigation/types";
import { resetInvitationMembershipRetryState } from "../../../services/invitationMembership";
import { auth as realAuth } from "../../../../firebase-setup";

// The shared firebase-setup mock: currentUser is writable there.
const auth = realAuth as any;

describe("SignUpFormWrapper", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // The membership writer remembers finished writes per account for the session.
    resetInvitationMembershipRetryState();
    mockInvitation = null;
    mockStateUser = { id: "user-1" };
    auth.currentUser = null;
    mockRedeemInvitation.mockResolvedValue(undefined);
    mockCreateGuest.mockResolvedValue(undefined);
    mockCreateAdmin.mockResolvedValue(undefined);
    mockUnwrap.mockResolvedValue({ id: "user-1" });
  });

  it("unwraps the updateUser thunk dispatch so a real failure propagates as a rejection", async () => {
    render(<SignUpFormWrapper navigation={{} as any} />);

    const user = { id: "user-1" } as any;
    const values = { isGuest: true, guestId: "guest-1" } as any;
    await capturedProps.updateUser(user, values);

    expect(mockUpdateUserThunkCreator).toHaveBeenCalledWith({
      user,
      updates: values,
    });
    expect(mockUnwrap).toHaveBeenCalled();
  });

  it("propagates a rejected updateUser thunk as a real rejection instead of swallowing it", async () => {
    mockUnwrap.mockRejectedValueOnce(new Error("update failed"));
    render(<SignUpFormWrapper navigation={{} as any} />);

    await expect(
      capturedProps.updateUser({ id: "user-1" } as any, {} as any)
    ).rejects.toThrow("update failed");
  });

  it("unwraps the createUser thunk dispatch, so the created user (not the action envelope) is used", async () => {
    mockUnwrap.mockResolvedValueOnce({ id: "user-1", uid: "uid-1" });
    render(<SignUpFormWrapper navigation={{} as any} />);
    const created = await capturedProps.createUser({ email: "r@x.com" } as any);
    expect(mockCreateUserThunkCreator).toHaveBeenCalledWith({ email: "r@x.com" });
    expect(created).toEqual({ id: "user-1", uid: "uid-1" });
  });

  describe("token invitation signup", () => {
    const mockNavigate = jest.fn();
    const mockSetError = jest.fn();
    const mockSetSubmittingForm = jest.fn();

    const submit = async (email: string = mockInvitation.email) => {
      jest.useFakeTimers();
      try {
        render(
          <SignUpFormWrapper
            navigation={{ navigate: mockNavigate } as any}
            setError={mockSetError}
            setSubmittingForm={mockSetSubmittingForm}
          />
        );
        await act(async () => {
          await capturedProps.setValues({
            email,
            password: "Passw0rd!Strong1",
            confirmPassword: "Passw0rd!Strong1",
            termsOfService: true,
            firstName: "Rae",
            lastName: "Resident",
          });
        });
        await act(async () => {
          const done = capturedProps.submitForm();
          await jest.advanceTimersByTimeAsync(1500);
          await done;
        });
      } finally {
        jest.useRealTimers();
      }
    };

    it("guest token signup completes without calling updateSubscriptionGuests", async () => {
      mockInvitation = {
        type: "guest",
        token: "t1",
        houseId: "h1",
        ownerId: "",
        email: "r@x.com",
      };
      await submit();
      expect(mockRedeemInvitation).toHaveBeenCalledWith("t1");
      expect(mockUpdateSubscriptionGuests).not.toHaveBeenCalled();
      expect(mockCreateGuest).toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith(Routes.NewAccount);
      expect(mockSetError).not.toHaveBeenCalled();
    });

    it("builds the resident record from the created user's uid", async () => {
      mockInvitation = {
        type: "guest",
        token: "t1",
        houseId: "h1",
        ownerId: "",
        email: "r@x.com",
      };
      mockUnwrap.mockResolvedValue({ id: "user-1", uid: "uid-1", email: "r@x.com" });
      await submit();
      expect(mockCreateGuest).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "uid-1", houseId: "h1", createdBy: "uid-1" })
      );
    });

    it("senior-peer token signup completes", async () => {
      mockInvitation = {
        type: "senior-peer",
        token: "t2",
        houseId: "h1",
        ownerId: "",
        email: "r@x.com",
      };
      await submit();
      expect(mockRedeemInvitation).toHaveBeenCalledWith("t2");
      expect(mockUpdateSubscriptionGuests).not.toHaveBeenCalled();
      expect(mockCreateGuest).toHaveBeenCalledWith(
        expect.objectContaining({ isAdmin: true })
      );
      expect(mockNavigate).toHaveBeenCalledWith(Routes.NewAccount);
      expect(mockSetError).not.toHaveBeenCalled();
    });

    it("admin token signup is unchanged", async () => {
      mockInvitation = {
        type: "admin",
        token: "t3",
        houseId: "h1",
        ownerId: "",
        email: "a@x.com",
      };
      await submit();
      expect(mockRedeemInvitation).toHaveBeenCalledWith("t3");
      expect(mockCreateAdmin).toHaveBeenCalled();
      expect(mockUpdateUserThunkCreator).toHaveBeenCalled();
      expect(mockUpdateSubscriptionGuests).not.toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith(Routes.NewAccount);
      expect(mockSetError).not.toHaveBeenCalled();
    });

    // AA-31: the account is always created with the invited email, so
    // redeemInvitation's email check passes; the view locks the field to it.
    it("creates the account with the invited email, not a changed one", async () => {
      mockInvitation = {
        type: "guest",
        token: "t1",
        houseId: "h1",
        ownerId: "",
        email: "r@x.com",
      };
      await submit("someone-else@x.com");
      expect(mockCreateUserThunkCreator).toHaveBeenCalledWith(
        expect.objectContaining({ email: "r@x.com" })
      );
      expect(mockRedeemInvitation).toHaveBeenCalledWith("t1");
    });

    // AA-31: the locked field opens filled with the invited email.
    it("fills the email field with the invited email", () => {
      mockInvitation = {
        type: "guest",
        token: "t1",
        houseId: "h1",
        ownerId: "",
        email: "r@x.com",
      };
      render(
        <SignUpFormWrapper
          navigation={{ navigate: mockNavigate } as any}
          setError={mockSetError}
          setSubmittingForm={mockSetSubmittingForm}
        />
      );
      expect(capturedProps.values.email).toBe("r@x.com");
      expect(capturedProps.invitation).toEqual(mockInvitation);
    });

    // M1: a failure after the account exists (redeem, claims refresh, records)
    // is retried in the same session from the failed step; re-creating the
    // account would fail with email-already-in-use.
    describe("retry after the account was created", () => {
      const created = {
        id: "user-1",
        uid: "uid-1",
        email: "r@x.com",
        isAnonymous: false,
      };
      beforeEach(() => {
        mockInvitation = {
          type: "guest",
          token: "t1",
          houseId: "h1",
          ownerId: "",
          email: "r@x.com",
        };
        mockUnwrap.mockResolvedValue(created);
      });
      afterEach(() => {
        auth.currentUser = null;
      });

      const signedInAs = (user: any) => {
        mockStateUser = user;
        auth.currentUser = {
          uid: user.uid,
          email: user.email,
          isAnonymous: false,
        };
      };

      it("resumes at the redeem step instead of creating the account again", async () => {
        mockRedeemInvitation.mockRejectedValueOnce(new Error("redeem failed"));
        await submit();
        expect(mockSetError).toHaveBeenCalledWith("redeem failed");
        expect(mockNavigate).not.toHaveBeenCalled();

        signedInAs(created);
        await submit();
        expect(mockCreateUserThunkCreator).toHaveBeenCalledTimes(1);
        expect(mockRedeemInvitation).toHaveBeenCalledTimes(2);
        expect(mockCreateGuest).toHaveBeenCalledWith(
          expect.objectContaining({ userId: "uid-1", houseId: "h1" })
        );
        expect(mockNavigate).toHaveBeenCalledWith(Routes.NewAccount);
      });

      it("resumes at the records step after they failed", async () => {
        mockCreateGuest.mockRejectedValueOnce(
          Object.assign(new Error("denied"), { code: "permission-denied" })
        );
        await submit();
        expect(mockNavigate).not.toHaveBeenCalled();

        signedInAs(created);
        await submit();
        expect(mockCreateUserThunkCreator).toHaveBeenCalledTimes(1);
        expect(mockCreateGuest).toHaveBeenCalledTimes(2);
        expect(mockNavigate).toHaveBeenCalledWith(Routes.NewAccount);
      });

      it("still creates an account when the signed-in user is someone else", async () => {
        signedInAs({ ...created, uid: "uid-other", email: "other@x.com" });
        await submit();
        expect(mockCreateUserThunkCreator).toHaveBeenCalledTimes(1);
      });

      it("still creates an account when the session is anonymous", async () => {
        mockStateUser = { ...created, isAnonymous: true };
        auth.currentUser = { uid: "uid-1", email: null, isAnonymous: true };
        await submit();
        expect(mockCreateUserThunkCreator).toHaveBeenCalledTimes(1);
      });
    });

    it("a createGuest failure still surfaces an error", async () => {
      mockInvitation = {
        type: "guest",
        token: "t1",
        houseId: "h1",
        ownerId: "",
        email: "r@x.com",
      };
      mockCreateGuest.mockRejectedValueOnce(new Error("guest create failed"));
      await submit();
      expect(mockSetError).toHaveBeenCalledWith("guest create failed");
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });
});
