import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { auth } from '../../../firebase-setup';
import { useAppSelector } from '../../state/store';
import { RatsText } from '../../components/rats-text';
import { color, fontSize, normalize } from '../../styles/theme';
import { Routes } from '../../navigation/types';
import { isRolelessSignedIn } from '../../util/rolelessAccount';

/**
 * Delete account on the landing screen, for an account that is signed in but
 * has no role (AA-30: e.g. a resident whose invitation was for a different
 * email; owner decision 2026-11-29). Shown only when the Redux user is
 * role-less by isRolelessSignedIn, the same test as getUserState's NO_USER and
 * SignedInAccountNotice, so a sign-in with a role never shows it while it is
 * being reset away from the landing screen. It opens the same DeleteAccount
 * screen as Personal (App Store 5.1.1(v)), which re-checks the password, so
 * it also needs a non-anonymous Auth user with an email. This component is
 * only the delete link: telling the account why it is here, and its Sign out,
 * are SignedInAccountNotice's.
 */
const LandingDeleteAccount: React.FC = () => {
  const navigation = useNavigation<any>();
  const user = useAppSelector((s) => s.user.user);
  const current = auth.currentUser;
  const canDelete =
    isRolelessSignedIn(user) && !!current && !current.isAnonymous && !!current.email;

  if (!canDelete) return null;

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
