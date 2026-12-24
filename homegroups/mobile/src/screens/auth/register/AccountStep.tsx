import React from 'react';
import {Platform, Text, View} from 'react-native';
import {Button} from '../../../components/common/Button';
import {Input} from '../../../components/common/Input';
import SocialSignInButton from '../../../components/common/SocialSignInButton';
import {styles} from './styles';
import type {RegisterFormState} from './useRegisterForm';

type Props = {
  form: RegisterFormState;
  loading: boolean;
  onSocialSignIn: (provider: 'google' | 'apple') => void;
};

/** Step 1: account credentials, or Google/Apple sign-in instead. */
export default function AccountStep({form, loading, onSocialSignIn}: Props) {
  const {errors} = form;
  return (
    <View>
      <Text style={styles.stepTitle}>Create Your Account</Text>
      <Text style={styles.stepDescription}>
        Start your recovery journey with a secure account.
      </Text>

      <Input
        label="Email"
        value={form.values.email}
        onChangeText={text => form.setEmail(text)}
        placeholder="your.email@example.com"
        keyboardType="email-address"
        autoCapitalize="none"
        error={errors.email}
        testID="register-email-input"
      />

      <Input
        label="Password"
        value={form.values.password}
        onChangeText={text => form.setPassword(text)}
        placeholder="Create a secure password"
        secureTextEntry
        error={errors.password}
        testID="register-password-input"
      />
      <Text style={styles.helperText}>
        Password must be at least 8 characters and include a mix of letters and
        numbers.
      </Text>

      <Input
        label="Confirm Password"
        value={form.confirmPassword}
        onChangeText={text => form.setConfirmPassword(text)}
        placeholder="Confirm your password"
        secureTextEntry
        error={errors.confirmPassword}
        testID="register-confirm-password-input"
      />

      <View style={styles.socialSignInContainer}>
        <Text style={styles.orText}>- OR -</Text>
        <SocialSignInButton
          provider="google"
          onPress={() => onSocialSignIn('google')}
          disabled={loading}
        />
        {Platform.OS === 'ios' && (
          <SocialSignInButton
            provider="apple"
            onPress={() => onSocialSignIn('apple')}
            disabled={loading}
          />
        )}
      </View>

      <Button
        title="Continue"
        onPress={form.nextStep}
        disabled={loading}
        loading={loading}
        fullWidth
        testID="register-next-button"
      />
    </View>
  );
}
