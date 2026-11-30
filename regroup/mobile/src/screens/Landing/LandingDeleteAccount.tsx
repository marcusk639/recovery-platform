import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { auth } from '../../../firebase-setup';
import { useAppSelector } from '../../state/store';
import { RatsText } from '../../components/rats-text';
import { color, fontSize, normalize } from '../../styles/theme';
import { Routes } from '../../navigation/types';

/**
 * Delete account on the landing screen, for an account that is signed in but
 * has no role (AA-30: e.g. a resident whose invitation was for a different
 * email; owner decision 2026-11-29). The landing screen is shown only to
 * signed-out, anonymous and role-less sessions, so any non-anonymous account
 * here is role-less. It opens the same DeleteAccount screen as Personal (App
 * Store 5.1.1(v)), which re-checks the password, so an account without an
 * email gets nothing here. This component is only the delete link: telling
 * the account why it is here, and its Sign out, are not part of it.
 */
const LandingDeleteAccount: React.FC = () => {
  const navigation = useNavigation<any>();
  // The Redux user re-renders this when the session changes; Auth decides.
  useAppSelector((s) => s.user.user);
  const current = auth.currentUser;
  const signedIn = !!current && !current.isAnonymous && !!current.email;

  if (!signedIn) return null;

  return (
    <TouchableOpacity
      testID="landing-delete-account"
      style={styles.target}
      onPress={() => navigation.navigate(Routes.DeleteAccount)}
    >
      <RatsText translate={false} text="Delete account" style={styles.link} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  target: {
    alignSelf: 'center',
    marginTop: normalize(16),
  },
  link: {
    fontSize: fontSize.regular,
    color: color.dark_grey,
    textDecorationLine: 'underline',
  },
});

export default LandingDeleteAccount;
