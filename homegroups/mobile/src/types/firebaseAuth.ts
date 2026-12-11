import type {User} from '@react-native-firebase/auth';

/**
 * The signed-in user object RNFB hands back (auth state listener,
 * UserCredential.user, getAuth().currentUser), typed as it was before 26.
 *
 * RNFB 26.4.1 removed the namespaced `FirebaseAuthTypes.User`. Its modular
 * `User` type leaves out `updateProfile`, which the native User class still
 * implements (`@react-native-firebase/auth` lib/User.ts). App code keeps it
 * as an instance call: the modular `updateProfile(user, …)` always sends both
 * displayName and photoURL, so a one-field update would also send the other.
 */
export type AuthUser = User & {
  updateProfile(updates: {
    displayName?: string | null;
    photoURL?: string | null;
  }): Promise<void>;
};
