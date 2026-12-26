import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {format} from 'date-fns';

import {styles} from './styles';

interface SavedReportBannerProps {
  createdAt: Date;
  onRegenerate: () => void;
}

/** Marks a saved report and offers a fresh one for the same month. */
export const SavedReportBanner: React.FC<SavedReportBannerProps> = ({
  createdAt,
  onRegenerate,
}) => (
  <View style={styles.savedReportBanner}>
    <Icon name="file-document-outline" size={16} color="#FF9800" />
    <Text style={styles.savedReportBannerText}>
      Viewing saved report from {format(createdAt, 'MMM d, yyyy')}
    </Text>
    <TouchableOpacity onPress={onRegenerate}>
      <Text style={styles.regenerateLink}>Regenerate</Text>
    </TouchableOpacity>
  </View>
);
