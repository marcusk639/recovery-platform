/**
 * EditUserInfoForm — silent failure on profile-update rejection
 *
 * Bug: `updateUser` dispatched the `updateUser` RTK thunk without
 * `.unwrap()`, so dispatch(thunk) resolved to the action envelope
 * (fulfilled OR rejected) instead of rejecting on failure. handleSubmit's
 * `await updateUser(user, values)` therefore never threw on a real failure,
 * so a failed profile update did nothing visible to the user: no error
 * alert, and the form still called navigation.goBack() as if the save had
 * succeeded.
 *
 * Mirrors the established test pattern from NewAccountForm.test.tsx /
 * SignUpForm.test.tsx (mock the inner *View component to capture the props
 * Formik injects, mock state/store + userSlice to control the dispatch
 * result).
 */

let capturedProps: any = null;
jest.mock("../EditUserInfoFormView", () => (props: any) => {
  capturedProps = props;
  return null;
});

const mockUnwrap = jest.fn(() => Promise.resolve({ id: "user-1" }));
const mockDispatch = jest.fn(() => ({ unwrap: mockUnwrap }));
let mockUserAsGuest: any = null;
let mockUserAsAdmin: any = null;
jest.mock("../../../state/store", () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: any) =>
    selector({
      user: { user: { id: "user-1" } },
      guests: { userAsGuest: mockUserAsGuest },
      admin: { userAsAdmin: mockUserAsAdmin },
    }),
}));

const mockUpdateUserThunkCreator = jest.fn((arg: any) => ({
  type: "user/updateUser",
  arg,
}));
jest.mock("../../../state/slices/userSlice", () => ({
  updateUser: (arg: any) => mockUpdateUserThunkCreator(arg),
}));

const mockGuestMutateAsync = jest.fn((_args: any) => Promise.resolve({}));
jest.mock("../../../state/queries/guestQueries", () => ({
  useUpdateGuest: () => ({ mutateAsync: mockGuestMutateAsync }),
}));
const mockAdminMutateAsync = jest.fn((_args: any) => Promise.resolve({}));
jest.mock("../../../state/queries/adminQueries", () => ({
  useUpdateAdmin: () => ({ mutateAsync: mockAdminMutateAsync }),
}));
jest.mock("../../../hooks/useSelectedHouse", () => ({
  useSelectedHouse: () => ({ house: null }),
}));

const mockAlert = jest.spyOn(require("react-native").Alert, "alert");

import React from "react";
import { render, act, waitFor } from "@testing-library/react-native";
import EditUserInfoFormWrapper from "../EditUserInfoForm";

describe("EditUserInfoFormWrapper", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("sends only the fields being updated, never the whole guest doc", async () => {
    // The payload spread the entire guest, so rentOwed rode along with whatever
    // value the screen loaded. mergeGuestStats max-merges rentOwed as an
    // accumulator, so a stale higher figure beats the real post-payment balance
    // and silently re-bills rent the resident already paid. The only writer that
    // lowers rentOwed is services/payments.ts (FieldValue.increment(-amount)),
    // and this screen is navigation-registered as Routes.EditUserInfo.
    mockUserAsGuest = {
      id: "guest-1",
      houseId: "house-1",
      rentOwed: 50000,
      choreFees: 2500,
      phoneNumber: "5550000000",
    };
    render(<EditUserInfoFormWrapper navigation={{} as any} />);

    await capturedProps.updateGuest(mockUserAsGuest, {
      phoneNumber: "5551234567",
    });

    const payload = mockGuestMutateAsync.mock.calls[0][0] as any;
    expect(payload.updatedGuest.phoneNumber).toBe("5551234567");
    expect("rentOwed" in payload.updatedGuest).toBe(false);
    expect("choreFees" in payload.updatedGuest).toBe(false);
    mockUserAsGuest = null;
  });

  // XL-6 / D3: the rules let a resident change only some profile fields on
  // their guest record; sending the others refused the whole guest update.
  it("copies to the guest record only the profile fields a resident may change there", async () => {
    mockUserAsGuest = { id: "guest-1", houseId: "house-1" };
    render(<EditUserInfoFormWrapper navigation={{ goBack: jest.fn() } as any} />);

    act(() => {
      capturedProps.setFieldValue("maritalStatus", "single");
      capturedProps.setFieldValue("housingStatus", "stable");
      capturedProps.setFieldValue("phoneNumber", "5551234567");
    });
    act(() => {
      capturedProps.handleSubmit();
    });

    await waitFor(() => expect(mockGuestMutateAsync).toHaveBeenCalled());
    const { updatedGuest } = mockGuestMutateAsync.mock.calls[0][0] as any;
    expect(updatedGuest.phoneNumber).toBe("5551234567");
    for (const field of ["dateOfBirth", "maritalStatus", "housingStatus", "ethnicity"]) {
      expect(field in updatedGuest).toBe(false);
    }
    mockUserAsGuest = null;
  });

  // Every resident of the house can read the admins doc: it gets the photo
  // and phone only, never date of birth or sobriety date.
  it("copies to the admins record only the photo and phone number", async () => {
    mockUserAsAdmin = { id: "admin-1", houseIds: ["house-1"] };
    render(<EditUserInfoFormWrapper navigation={{ goBack: jest.fn() } as any} />);

    act(() => {
      capturedProps.setFieldValue("sobrietyDate", "2020-01-01");
      capturedProps.setFieldValue("maritalStatus", "single");
      capturedProps.setFieldValue("phoneNumber", "5551234567");
    });
    act(() => {
      capturedProps.handleSubmit();
    });

    await waitFor(() => expect(mockAdminMutateAsync).toHaveBeenCalled());
    const { updates } = mockAdminMutateAsync.mock.calls[0][0] as any;
    expect(updates.phoneNumber).toBe("5551234567");
    for (const field of ["dateOfBirth", "sobrietyDate", "maritalStatus", "housingStatus", "ethnicity"]) {
      expect(field in updates).toBe(false);
    }
    mockUserAsAdmin = null;
  });

  it("unwraps the updateUser thunk dispatch instead of resolving to the raw action envelope", async () => {
    render(<EditUserInfoFormWrapper navigation={{} as any} />);

    const user = { id: "user-1" } as any;
    const values = { phoneNumber: "5551234567" } as any;
    const result = await capturedProps.updateUser(user, values);

    expect(mockUpdateUserThunkCreator).toHaveBeenCalledWith({
      user,
      updates: values,
    });
    expect(mockUnwrap).toHaveBeenCalled();
    expect(result).toEqual({ id: "user-1" });
  });

  it("propagates a rejected updateUser thunk as a real rejection instead of swallowing it", async () => {
    mockUnwrap.mockRejectedValueOnce(new Error("update failed"));
    render(<EditUserInfoFormWrapper navigation={{} as any} />);

    await expect(
      capturedProps.updateUser({ id: "user-1" } as any, {} as any),
    ).rejects.toThrow("update failed");
  });

  it("shows a visible error and does not navigate away when the profile update fails", async () => {
    mockUnwrap.mockRejectedValueOnce(new Error("network down"));
    const mockGoBack = jest.fn();
    render(
      <EditUserInfoFormWrapper navigation={{ goBack: mockGoBack } as any} />,
    );

    // Formik's own handleSubmit, injected as a prop into EditUserInfoFormView.
    // Formik's handleSubmit() promise doesn't reliably chain through to the
    // config handleSubmit's completion (see MiscellaneousForm.test.tsx for
    // the same caveat) — poll instead of awaiting it directly.
    act(() => {
      capturedProps.handleSubmit();
    });

    await waitFor(() =>
      expect(mockAlert).toHaveBeenCalledWith(
        "Update Failed",
        expect.any(String),
      ),
    );
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  // #183 item 13: an unset date must stay unset when the profile is saved
  // without touching it (the picker's today default is only a display value).
  it("saves unset Date of Birth and Sobriety Date as unset, not today", async () => {
    render(<EditUserInfoFormWrapper navigation={{ goBack: jest.fn() } as any} />);

    act(() => {
      capturedProps.handleSubmit();
    });

    await waitFor(() => expect(mockUpdateUserThunkCreator).toHaveBeenCalled());
    const { updates } = mockUpdateUserThunkCreator.mock.calls[0][0];
    expect(updates.dateOfBirth).toBeUndefined();
    expect(updates.sobrietyDate).toBeUndefined();
  });

  it("navigates back after a successful profile update, without showing an error", async () => {
    const mockGoBack = jest.fn();
    render(
      <EditUserInfoFormWrapper navigation={{ goBack: mockGoBack } as any} />,
    );

    act(() => {
      capturedProps.handleSubmit();
    });

    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(mockAlert).not.toHaveBeenCalled();
  });
});
