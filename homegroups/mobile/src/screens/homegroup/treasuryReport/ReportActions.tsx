import React from 'react';
import {View, Text, TouchableOpacity, ActivityIndicator} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

import {styles} from './styles';

interface ReportActionsProps {
  isSharing: boolean;
  isSaving: boolean;
  onSharePDF: () => void;
  onShareText: () => void;
  onSave: () => void;
}

/** Share as PDF, Share Text and Save Report. */
export const ReportActions: React.FC<ReportActionsProps> = ({
  isSharing,
  isSaving,
  onSharePDF,
  onShareText,
  onSave,
}) => (
  <View style={styles.actionsSection}>
    <TouchableOpacity
      style={[styles.actionButton, styles.primaryButton]}
      onPress={onSharePDF}
      disabled={isSharing}>
      {isSharing ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <>
          <Icon name="file-pdf-box" size={20} color="#FFFFFF" />
          <Text style={styles.primaryButtonText}>Share as PDF</Text>
        </>
      )}
    </TouchableOpacity>

    <View style={styles.secondaryActions}>
      <TouchableOpacity
        style={[styles.actionButton, styles.secondaryButton]}
        onPress={onShareText}
        disabled={isSharing}>
        <Icon name="share-variant" size={20} color="#1976D2" />
        <Text style={styles.secondaryButtonText}>Share Text</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.actionButton, styles.secondaryButton]}
        onPress={onSave}
        disabled={isSaving}>
        {isSaving ? (
          <ActivityIndicator size="small" color="#1976D2" />
        ) : (
          <>
            <Icon name="content-save" size={20} color="#1976D2" />
            <Text style={styles.secondaryButtonText}>Save Report</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  </View>
);
