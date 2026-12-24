import React from 'react';
import {Linking, Text, TouchableOpacity, View} from 'react-native';
import {Button} from '../../../components/common/Button';
import {PRIVACY_URL, TERMS_URL} from './registerRules';
import {styles} from './styles';
import type {RegisterFormState} from './useRegisterForm';

/** A tick box with "I agree to the <link>"; the link opens without ticking. */
function AgreementCheckbox({
  checked,
  onToggle,
  linkText,
  url,
  testID,
}: {
  checked: boolean;
  onToggle: () => void;
  linkText: string;
  url: string;
  testID?: string;
}) {
  return (
    <TouchableOpacity
      style={styles.checkboxContainer}
      onPress={onToggle}
      testID={testID}>
      <View style={[styles.checkbox, checked ? styles.checkboxChecked : {}]}>
        {checked && <Text style={styles.checkmark}>✓</Text>}
      </View>
      <View style={styles.checkboxTextContainer}>
        <Text style={styles.checkboxText}>
          I agree to the{' '}
          <Text style={styles.textLink} onPress={() => Linking.openURL(url)}>
            {linkText}
          </Text>
        </Text>
      </View>
    </TouchableOpacity>
  );
}

type Props = {
  form: RegisterFormState;
  loading: boolean;
  onRegister: () => void;
};

/** Step 3: the privacy commitment, both agreements, and Create Account. */
export default function TermsStep({form, loading, onRegister}: Props) {
  const {values, errors} = form;
  return (
    <View>
      <Text style={styles.stepTitle}>Terms of Service & Privacy</Text>
      <Text style={styles.stepDescription}>
        Please review and accept our terms to complete registration.
      </Text>

      <View style={styles.termsContainer}>
        <Text style={styles.termsTitle}>Our Commitment to Privacy</Text>
        <Text style={styles.termsText}>
          Homegroups is designed with your privacy and anonymity in mind. We
          adhere to the traditions of 12-step programs in how we handle your
          personal information.
        </Text>

        <Text style={styles.termsSubtitle}>What We Do:</Text>
        <Text style={styles.termsText}>
          • Store only the information you explicitly provide{'\n'}• Use first
          names or initials only by default{'\n'}• Provide granular privacy
          controls{'\n'}• Secure your communications with TLS encryption{'\n'}•
          Allow you to control who sees your recovery date
        </Text>

        <Text style={styles.termsSubtitle}>What We Don't Do:</Text>
        <Text style={styles.termsText}>
          • Sell your data to third parties{'\n'}• Integrate with social media
          {'\n'}• Track your location when not using the app{'\n'}• Reveal your
          identity to others without permission
        </Text>
      </View>

      <AgreementCheckbox
        checked={values.agreeToTerms}
        onToggle={form.toggleTerms}
        linkText="Terms of Service"
        url={TERMS_URL}
        testID="register-terms-checkbox"
      />

      <AgreementCheckbox
        checked={values.agreeToPrivacyPolicy}
        onToggle={form.togglePrivacyPolicy}
        linkText="Privacy Policy"
        url={PRIVACY_URL}
      />

      {errors.terms ? (
        <Text style={styles.errorText} testID="register-error-text">
          {errors.terms}
        </Text>
      ) : null}

      <View style={styles.buttonsContainer}>
        <Button
          title="Back"
          variant="outline"
          onPress={form.prevStep}
          style={styles.backButton}
          disabled={loading}
        />
        <Button
          title="Create Account"
          onPress={onRegister}
          style={styles.continueButton}
          loading={loading}
          disabled={loading}
          testID="register-create-account-button"
        />
      </View>
    </View>
  );
}
