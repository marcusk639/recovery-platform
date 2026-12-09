import {useEffect} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchUserData,
  selectAuthError,
  selectAuthStatus,
  selectUser,
  selectUserData,
  signOut,
} from '../../../store/slices/authSlice';

/**
 * The signed-in user from Redux. Fetches the user document when it is missing
 * or the auth status is idle, and alerts any auth error.
 */
export function useProfileData() {
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectUser);
  const userData = useAppSelector(selectUserData);
  const authStatus = useAppSelector(selectAuthStatus);
  const authError = useAppSelector(selectAuthError);

  useEffect(() => {
    if (user && (!userData || authStatus === 'idle')) {
      dispatch(fetchUserData(user.uid));
    }
  }, [dispatch, user, userData, authStatus]);

  useEffect(() => {
    if (authError) {
      Alert.alert('Error', authError);
    }
  }, [authError]);

  return {user, userData, authStatus};
}

/** Asks for confirmation, then signs out (clearing the user's cache). */
export function useSignOutConfirm(userId: string | undefined) {
  const dispatch = useAppDispatch();
  return () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      {
        text: 'Cancel',
        style: 'cancel',
      },
      {
        text: 'Sign Out',
        onPress: () => {
          dispatch(signOut(userId));
        },
        style: 'destructive',
      },
    ]);
  };
}
