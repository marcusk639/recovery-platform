import React from 'react';
import {Text, TouchableOpacity, ActivityIndicator} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

interface Props {
  saving: boolean;
  onPress: () => void;
}

/** The bottom Save Draft button; a spinner while saving. */
const SaveDraftButton: React.FC<Props> = ({saving, onPress}) => (
  <TouchableOpacity
    style={styles.saveButton}
    onPress={onPress}
    disabled={saving}
    testID="save-minutes-button">
    {saving ? (
      <ActivityIndicator size="small" color="#FFF" />
    ) : (
      <>
        <Icon
          name="content-save"
          size={18}
          color="#FFF"
          style={styles.saveButtonIcon}
        />
        <Text style={styles.saveButtonText}>Save Draft</Text>
      </>
    )}
  </TouchableOpacity>
);

export default SaveDraftButton;
