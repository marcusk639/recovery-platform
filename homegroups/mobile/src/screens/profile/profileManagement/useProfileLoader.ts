import {useEffect, useRef} from 'react';
import {Alert} from 'react-native';
import {StackNavigationProp} from '@react-navigation/stack';
import {useNavigation} from '@react-navigation/native';
import {getAuth} from '@react-native-firebase/auth';
import type {User} from '@react-native-firebase/auth';
import {RootStackParamList} from '../../../types';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchUserData,
  selectAuthError,
  selectAuthStatus,
  selectUserData,
} from '../../../store/slices/authSlice';
import {ProfileSource} from './profileManagementRules';

/** The store state the screen renders from. */
export function useProfileStore() {
  const userData = useAppSelector(selectUserData);
  const authStatus = useAppSelector(selectAuthStatus);
  const authError = useAppSelector(selectAuthError);
  return {userData, authStatus, authError, loading: authStatus === 'loading'};
}

type SyncForm = (userData: ProfileSource, currentUser: User) => void;

/**
 * Sends a signed-out user to Auth, fetches a missing user document, and
 * otherwise copies the document into the form through `syncForm`. It runs
 * whenever the document changes, so it overwrites unsaved drafts. A store
 * error is alerted when the status turns failed.
 *
 * Call it after the hooks that own the form state: these are the screen's
 * only effects, in the original order.
 */
export function useProfileSync({
  userData,
  authStatus,
  authError,
  syncForm,
}: {
  userData: ProfileSource | null;
  authStatus: string;
  authError: string | null;
  syncForm: SyncForm;
}) {
  const rootNavigation =
    useNavigation<StackNavigationProp<RootStackParamList>>();
  const dispatch = useAppDispatch();
  // The latest callback, read when the effect runs, so a new closure each
  // render does not re-run the effect (and overwrite drafts) on its own.
  const syncFormRef = useRef(syncForm);
  syncFormRef.current = syncForm;

  useEffect(() => {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      rootNavigation.navigate('Auth');
      return;
    }
    if (!userData) {
      dispatch(fetchUserData(currentUser.uid));
      return;
    }
    syncFormRef.current(userData, currentUser);
  }, [userData, rootNavigation, dispatch]);

  useEffect(() => {
    if (authError && authStatus === 'failed') {
      Alert.alert('Error', authError);
    }
  }, [authError, authStatus]);
}
