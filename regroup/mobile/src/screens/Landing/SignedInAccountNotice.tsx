import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useAppDispatch, useAppSelector } from '../../state/store';
import { logout } from '../../state/slices/userSlice';
import { RatsText } from '../../components/rats-text';
import { color, fontSize, normalize } from '../../styles/theme';

/**
 * AA-30: a signed-in account with no role (no resident, staff or operator
 * record, e.g. an invitation that failed after the account was created) is
 * routed to the landing screen (improved-navigation-service: NO_USER) while
 * still signed in. Say so, and offer Sign out like the paywall and the setup
 * panels do. Nothing for the app's anonymous session.
 */
const SignedInAccountNotice: React.FC = () => {
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.user.user);

  // The same test as getUserState's NO_USER. A sign-in with a role is reset
  // away from this screen a moment later; it must not flash the notice.
  const hasRole =
    !!user?.isGuest || !!user?.isAdmin || !!user?.isSuperAdmin || user?.potentialSuperAdmin === true;
  if (!user || user.isAnonymous || hasRole) return null;

  const who = user.email ? `You're signed in as ${user.email}` : "You're signed in";

  return (
    <View testID="landing-signed-in-notice" style={styles.container}>
      <RatsText
        translate={false}
        style={styles.body}
        text={`${who}, but this account isn't part of a house yet. If you were invited, open the invitation link again. To use another account, sign out.`}
      />
      <TouchableOpacity testID="landing-sign-out" onPress={() => dispatch(logout())}>
        <RatsText translate={false} text="Sign out" style={styles.signOut} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: color.light_grey,
    padding: normalize(12),
    borderRadius: normalize(5),
    marginBottom: normalize(10),
  },
  body: {
    fontSize: fontSize.regular,
    color: color.dark_grey,
    marginBottom: normalize(8),
  },
  signOut: {
    fontSize: fontSize.regular,
    color: color.baby_blue,
    textDecorationLine: 'underline',
  },
});

export default SignedInAccountNotice;
