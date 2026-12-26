import React from 'react';
import {View, Text, TouchableOpacity, Modal} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {getDaysLabel} from './groupMilestonesRules';
import {modalStyles as styles} from './modalStyles';
import type {useAnniversaryCard} from './useAnniversaryCard';

interface Props {
  groupName: string;
  card: ReturnType<typeof useAnniversaryCard>;
}

/** Previews the anniversary card and shares it, optionally anonymously. */
const ShareCardModal: React.FC<Props> = ({groupName, card}) => {
  const {
    sharingMilestone,
    cardModalVisible,
    cardAnonymous,
    handleShareCard,
    closeCard,
    toggleAnonymous,
  } = card;

  return (
    <Modal
      visible={cardModalVisible}
      animationType="fade"
      transparent
      onRequestClose={() => closeCard()}
      testID="share-card-modal">
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>Share Anniversary Card</Text>

          {sharingMilestone && (
            <View style={styles.cardPreview}>
              <View style={styles.cardPreviewInner}>
                <View style={styles.cardAccent} />
                <Text style={styles.cardGroupName}>{groupName}</Text>
                <Text style={styles.cardCelebrating}>CELEBRATING</Text>
                <Text style={styles.cardDays}>
                  {getDaysLabel(sharingMilestone.record.days)}
                </Text>
                <Text style={styles.cardSubtitle}>OF RECOVERY</Text>
                <Text style={styles.cardMemberName}>
                  {cardAnonymous
                    ? `A Member of ${groupName}`
                    : sharingMilestone.doc.displayName}
                </Text>
                <View style={styles.cardAccent} />
              </View>
            </View>
          )}

          {/* Anonymous option */}
          <TouchableOpacity
            style={styles.anonymousToggle}
            onPress={() => toggleAnonymous()}>
            <Icon
              name={
                cardAnonymous ? 'checkbox-marked' : 'checkbox-blank-outline'
              }
              size={20}
              color="#2196F3"
            />
            <Text style={styles.anonymousText}>Share anonymously</Text>
          </TouchableOpacity>

          <View style={styles.modalButtons}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => closeCard()}>
              <Text style={styles.cancelButtonText}>Skip</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.submitButton}
              onPress={handleShareCard}
              testID="share-card-button">
              <Icon
                name="share-variant"
                size={16}
                color="#FFFFFF"
                style={styles.shareIcon}
              />
              <Text style={styles.submitButtonText}>Share Card</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

export default ShareCardModal;
