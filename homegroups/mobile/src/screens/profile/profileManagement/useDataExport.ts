import {useState} from 'react';
import {Alert} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import {ExportedUserData, exportSummary} from './profileManagementRules';

type ExportResult = {
  success: boolean;
  message: string;
  data?: ExportedUserData & {exportedAt: string};
};

/** "Download My Data": confirm, call exportUserData, show a summary. */
export function useDataExport() {
  const [exportingData, setExportingData] = useState<boolean>(false);

  const runExport = async () => {
    setExportingData(true);
    try {
      const exportUserData = httpsCallable(getFunctions(), 'exportUserData');
      const result = await exportUserData({});
      const {success, data} = result.data as ExportResult;

      if (success && data) {
        Alert.alert('Your Data Summary', exportSummary(data), [{text: 'OK'}]);
      } else {
        Alert.alert('Error', 'Failed to export data. Please try again.');
      }
    } catch (error: any) {
      logger.error('Exporting user data', error);
      Alert.alert(
        'Export Failed',
        error.message || 'An error occurred while exporting your data.',
      );
    } finally {
      setExportingData(false);
    }
  };

  const confirmExport = () => {
    Alert.alert(
      'Export Your Data',
      'This will compile all your personal data stored in Homegroups. Continue?',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Export', onPress: runExport},
      ],
    );
  };

  return {exportingData, confirmExport};
}
