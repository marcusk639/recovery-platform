import {useState} from 'react';
import {Alert} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import {plural, toggleGroupSelection} from './announcementRules';

type CreateMultiGroupResult = {
  createdCount: number;
  announcementIds: string[];
};

export type MultiGroupAnnouncement = ReturnType<
  typeof useMultiGroupAnnouncement
>;

/**
 * State and handlers for posting one announcement to several of the admin's
 * groups. Closing the modal keeps the typed text; opening it resets only the
 * group selection.
 */
export function useMultiGroupAnnouncement(
  groupId: string,
  onPosted: () => void,
) {
  const [visible, setVisible] = useState(false);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([groupId]);
  const [submitting, setSubmitting] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const open = () => {
    setSelectedGroupIds([groupId]);
    setVisible(true);
  };
  const toggleGroup = (gId: string) =>
    setSelectedGroupIds(prev => toggleGroupSelection(prev, gId, groupId));

  const submit = async () => {
    if (!title.trim() || !content.trim()) {
      Alert.alert('Error', 'Please enter both a title and content.');
      return;
    }
    if (selectedGroupIds.length === 0) {
      Alert.alert('Error', 'Select at least one group to post to.');
      return;
    }
    setSubmitting(true);
    try {
      const callable = httpsCallable(
        getFunctions(),
        'createMultiGroupAnnouncement',
      );
      const result = await callable({
        groupIds: selectedGroupIds,
        title: title.trim(),
        content: content.trim(),
      });
      const data = result.data as CreateMultiGroupResult;
      setVisible(false);
      setTitle('');
      setContent('');
      setSelectedGroupIds([groupId]);
      Alert.alert(
        'Posted!',
        `Announcement posted to ${data.createdCount} group${plural(
          data.createdCount,
        )}.`,
      );
      onPosted();
    } catch (error: any) {
      logger.error('Posting a multi-group announcement', error);
      Alert.alert(
        'Error',
        error.message || 'Failed to post announcement. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return {
    visible,
    open,
    close: () => setVisible(false),
    title,
    setTitle,
    content,
    setContent,
    selectedGroupIds,
    toggleGroup,
    submitting,
    canSubmit: Boolean(title.trim() && content.trim()) && !submitting,
    submit,
  };
}
