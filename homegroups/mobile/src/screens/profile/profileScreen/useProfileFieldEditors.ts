import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  updateDisplayName,
  updateUserPhoneNumber,
} from '../../../store/slices/authSlice';
import {logger} from '../../../utils/logger';
import {errorMessage} from './profileRules';
import type {EditableSection} from './types';

type Source = {
  user: {phoneNumber?: string | null} | null;
  userData: {displayName: string | null; phoneNumber?: string | null} | null;
  authStatus: string;
};

/**
 * Which field section is open (one at a time), and the display name and
 * phone number drafts with their saves. Drafts re-sync from Redux whenever
 * the user, their data or the auth status changes.
 */
export function useProfileFieldEditors({user, userData, authStatus}: Source) {
  const dispatch = useAppDispatch();
  const [editingSection, setEditingSection] = useState<EditableSection | null>(
    null,
  );
  const [newDisplayName, setNewDisplayName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState<string>('');
  const [saving, setSaving] = useState<{[key: string]: boolean}>({});

  useEffect(() => {
    if (userData) {
      setNewDisplayName(userData.displayName || '');
      setPhoneNumber(userData.phoneNumber || user?.phoneNumber || '');
    }
  }, [user, userData, authStatus]);

  const toggleSection = (section: EditableSection) =>
    setEditingSection(editingSection === section ? null : section);
  const closeEditor = () => setEditingSection(null);

  const runSave = async (
    key: 'name' | 'phone',
    save: () => Promise<unknown>,
    logFailure: (error: unknown) => void,
    fallback: string,
  ) => {
    setSaving(prev => ({...prev, [key]: true}));
    try {
      await save();
      setEditingSection(null);
    } catch (error) {
      logFailure(error);
      Alert.alert('Error', errorMessage(error, fallback));
    } finally {
      setSaving(prev => ({...prev, [key]: false}));
    }
  };

  const saveDisplayName = async () => {
    if (!newDisplayName.trim()) {
      Alert.alert('Error', 'Display name cannot be empty');
      return;
    }
    await runSave(
      'name',
      () =>
        dispatch(
          updateDisplayName({displayName: newDisplayName.trim()}),
        ).unwrap(),
      error => logger.error('Updating display name', error),
      'Failed to update display name. Please try again.',
    );
  };

  const savePhoneNumber = () =>
    runSave(
      'phone',
      () => dispatch(updateUserPhoneNumber(phoneNumber)).unwrap(),
      error => logger.error('Updating phone number', error),
      'Failed to update phone number. Please try again.',
    );

  return {
    editingSection,
    toggleSection,
    closeEditor,
    newDisplayName,
    setNewDisplayName,
    phoneNumber,
    setPhoneNumber,
    saving,
    saveDisplayName,
    savePhoneNumber,
  };
}
