import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StackNavigationProp} from '@react-navigation/stack';
import {AuthStackParamList} from '../../types';
import AccountStep from './register/AccountStep';
import ProfileStep from './register/ProfileStep';
import ProgressIndicator from './register/ProgressIndicator';
import TermsStep from './register/TermsStep';
import {styles} from './register/styles';
import {useRegisterForm} from './register/useRegisterForm';
import {useRegisterSubmit} from './register/useRegisterSubmit';

// Define RegisterScreen props
type RegisterScreenProps = {
  navigation: StackNavigationProp<AuthStackParamList, 'Register'>;
};

const RegisterScreen: React.FC<RegisterScreenProps> = ({navigation}) => {
  const form = useRegisterForm();
  const {loading, handleRegister, handleSocialSignIn} = useRegisterSubmit(
    form.values,
    form.validateStep3,
  );

  // Render different steps based on current step state
  const renderStepContent = (): React.ReactElement => {
    switch (form.step) {
      case 1:
        return (
          <AccountStep
            form={form}
            loading={loading}
            onSocialSignIn={handleSocialSignIn}
          />
        );
      case 2:
        return <ProfileStep form={form} />;
      case 3:
        return (
          <TermsStep
            form={form}
            loading={loading}
            onRegister={handleRegister}
          />
        );
      default:
        return <View />;
    }
  };

  return (
    <SafeAreaView style={styles.container} testID="register-screen">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardContainer}>
        <ScrollView contentContainerStyle={styles.scrollContainer}>
          {/* Logo and App Name */}
          <View style={styles.logoContainer}>
            <View style={styles.logo}>
              <Image
                source={require('../../assets/images/logo-2.jpg')}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.appName}>Homegroups</Text>
          </View>

          {/* Registration Form Card */}
          <View style={styles.formCard}>
            {/* Progress Indicator */}
            <ProgressIndicator step={form.step} />

            {/* Step Content */}
            {renderStepContent()}
          </View>

          {/* Sign In Link */}
          <View style={styles.signInContainer}>
            <Text style={styles.signInText}>Already have an account?</Text>
            <TouchableOpacity
              onPress={() => navigation.navigate('Login')}
              testID="register-login-link">
              <Text style={styles.signInLink}>Sign in</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default RegisterScreen;
