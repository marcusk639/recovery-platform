import {useState} from 'react';
import {Alert, Platform, Share} from 'react-native';
import {generatePDF} from 'react-native-html-to-pdf';
import {generateAnniversaryCardHTML} from '../../../components/milestones/AnniversaryCard';
import {logger} from '../../../utils/logger';
import {
  cardFileName,
  getDaysLabel,
  SharingMilestone,
} from './groupMilestonesRules';

/** The share-card dialog offered after a chip is recorded. */
export function useAnniversaryCard(groupName: string) {
  const [sharingMilestone, setSharingMilestone] =
    useState<SharingMilestone | null>(null);
  const [cardModalVisible, setCardModalVisible] = useState(false);
  const [cardAnonymous, setCardAnonymous] = useState(false);

  const offerCard = (milestone: SharingMilestone) => {
    setSharingMilestone(milestone);
    setCardModalVisible(true);
  };

  const handleShareCard = async () => {
    if (!sharingMilestone) return;
    const {doc, record} = sharingMilestone;
    const celebrationDate = new Date(record.chipGivenAt);

    try {
      const html = generateAnniversaryCardHTML(
        groupName,
        doc.displayName,
        record.days,
        celebrationDate,
        cardAnonymous,
      );

      const daysLabel = getDaysLabel(record.days);
      const pdf = await generatePDF({
        html,
        fileName: cardFileName(groupName, record.days),
        directory: Platform.OS === 'ios' ? 'Documents' : 'Downloads',
      });

      if (pdf?.filePath) {
        await Share.share({
          title: `${daysLabel} of Recovery`,
          url: Platform.OS === 'ios' ? `file://${pdf.filePath}` : pdf.filePath,
          message:
            Platform.OS === 'android'
              ? `Celebrating ${daysLabel} of Recovery!`
              : undefined,
        });
      }
    } catch (error: any) {
      logger.error('Error sharing anniversary card', error);
      Alert.alert('Error', 'Failed to generate anniversary card.');
    }
  };

  return {
    sharingMilestone,
    cardModalVisible,
    cardAnonymous,
    offerCard,
    handleShareCard,
    closeCard: () => setCardModalVisible(false),
    toggleAnonymous: () => setCardAnonymous(prev => !prev),
  };
}
