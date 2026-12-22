import {useState} from 'react';
import {Alert} from 'react-native';
import auth from '@react-native-firebase/auth';
import functions from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import {emailMatches} from './profileManagementRules';

/**
 * "Delete My Account": a confirm alert, then a modal that asks for the
 * account email before calling deleteUserAccount. Sign-out happens when the
 * user dismisses the success alert.
 */
export function useAccountDeletion() {
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState<string>('');
  const [deletingAccount, setDeletingAccount] = useState<boolean>(false);

  const closeModal = () => {
    setShowDeleteModal(false);
    setDeleteConfirmEmail('');
  };

  // Android back: ignored while the deletion runs.
  const requestClose = () => {
    if (!deletingAccount) {
      closeModal();
    }
  };

  const confirmDeletion = () => {
    Alert.alert(
      'Delete Account',
      'Are you sure you want to delete your account? This action cannot be undone and all your data will be permanently deleted.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => setShowDeleteModal(true),
        },
      ],
    );
  };

  const handleDeleteAccount = async () => {
    const currentUser = auth().currentUser;
    if (!currentUser?.email) {
      Alert.alert(
        'Error',
        'Unable to verify your account. Please sign in again.',
      );
      return;
    }

    if (!emailMatches(deleteConfirmEmail, currentUser.email)) {
      Alert.alert(
        'Email Mismatch',
        'The email you entered does not match your account email. Please try again.',
      );
      return;
    }

    setDeletingAccount(true);

    try {
      const deleteAccountFn = functions().httpsCallable('deleteUserAccount');
      await deleteAccountFn({confirmEmail: deleteConfirmEmail});

      closeModal();

      Alert.alert(
        'Account Deleted',
        'Your account and data have been successfully deleted.',
        [
          {
            text: 'OK',
            onPress: async () => {
              try {
                await auth().signOut();
              } catch (signOutError) {
                // The user is already deleted; navigation handles it.
              }
            },
          },
        ],
      );
    } catch (error: any) {
      logger.error('Deleting account', error);
      Alert.alert(
        'Error',
        error.message || 'Failed to delete account. Please try again.',
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  return {
    visible: showDeleteModal,
    email: deleteConfirmEmail,
    setEmail: setDeleteConfirmEmail,
    deleting: deletingAccount,
    confirmDeletion,
    closeModal,
    requestClose,
    deleteAccount: handleDeleteAccount,
  };
}

export type AccountDeletion = ReturnType<typeof useAccountDeletion>;
