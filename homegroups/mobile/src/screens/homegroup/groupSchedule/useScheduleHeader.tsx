import React, {useCallback, useEffect} from 'react';
import {Alert, Share} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import {meetingGuideShare} from './scheduleRules';
import {ScheduleHeaderButtons} from './ScheduleHeaderButtons';

type HeaderNavigation = {
  setOptions: (options: {headerRight: () => React.ReactNode}) => void;
};

/**
 * Puts the export and calendar buttons in the navigation header, and owns the
 * Meeting Guide export they trigger.
 */
export function useScheduleHeader(
  navigation: HeaderNavigation,
  groupId: string,
  groupName: string,
  isAdmin: boolean,
  openCalendar: () => void,
) {
  const handleExportMeetingGuide = useCallback(async () => {
    try {
      Alert.alert(
        'Export for Meeting Guide',
        'Generating CSV and JSON for your intergroup or district...',
      );
      const result = await httpsCallable(
        getFunctions(),
        'exportMeetingGuideFormat',
      )({
        groupId,
      });
      const {csv, instructions} = result.data as {
        csv: string;
        json: string;
        instructions: string;
      };
      // Share CSV + instructions
      await Share.share(meetingGuideShare({csv, instructions}, groupName));
    } catch (error: any) {
      logger.error('Exporting meeting guide', error);
      Alert.alert(
        'Export Failed',
        error.message || 'Could not export meeting guide. Please try again.',
      );
    }
  }, [groupId, groupName]);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <ScheduleHeaderButtons
          isAdmin={isAdmin}
          onExport={handleExportMeetingGuide}
          onOpenCalendar={openCalendar}
        />
      ),
    });
  }, [navigation, isAdmin, handleExportMeetingGuide, openCalendar]);
}
