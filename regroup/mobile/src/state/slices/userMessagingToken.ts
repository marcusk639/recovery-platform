import { createAsyncThunk } from "@reduxjs/toolkit";
import { getAuth } from "@react-native-firebase/auth";
import { User } from "../../entities/User";
import * as messagingTokenService from "../../services/messagingToken";

/**
 * Saves this device's FCM token for the user. The write adds to the stored
 * array (see services/messagingToken.ts), so it never drops a token another
 * device saved. userSlice adds the token to the app's copy of the user once
 * the write lands.
 *
 * Never for an anonymous session (owner decision 2026-12-02): the thunk
 * doesn't run for a user marked anonymous, or while Firebase Auth's current
 * user is anonymous, whichever path dispatches it. Splash doesn't ask then.
 */
export const addMessagingToken = createAsyncThunk(
  "user/addMessagingToken",
  async ({ user, token }: { user: User; token: string }) => {
    await messagingTokenService.addMessagingToken(user.id, token);
    return token;
  },
  {
    condition: ({ user }) =>
      !user.isAnonymous && getAuth().currentUser?.isAnonymous !== true,
  },
);
