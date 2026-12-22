import React from 'react';
import {StyleSheet} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {useAppSelector} from '../../store';
import {
  selectFavoriteMeetingsCount,
  selectFilteredMeetings,
  selectMeetingsError,
  selectMeetingsStatus,
} from '../../store/slices/meetingsSlice';
import OfflineBanner from '../../components/common/OfflineBanner';
import type {Meeting} from '../../types';
import {LocationPickerModal} from './meetingScreen/LocationPickerModal';
import {MeetingDetailsModal} from './meetingScreen/MeetingDetailsModal';
import {MeetingFilterModal} from './meetingScreen/MeetingFilterModal';
import {MeetingResults} from './meetingScreen/MeetingResults';
import {
  LocationErrorBanner,
  MeetingScreenHeader,
} from './meetingScreen/MeetingScreenHeader';
import {MeetingSearchControls} from './meetingScreen/MeetingSearchControls';
import * as rules from './meetingScreen/meetingScreenRules';
import {useMeetingDetails} from './meetingScreen/useMeetingDetails';
import {useMeetingFinder} from './meetingScreen/useMeetingFinder';

/** The 12-step meeting finder: search near the device or a chosen place. */
const MeetingsScreen: React.FC = () => {
  const navigation = useNavigation<StackNavigationProp<any>>();
  const meetings = useAppSelector(selectFilteredMeetings);
  const status = useAppSelector(selectMeetingsStatus);
  const error = useAppSelector(selectMeetingsError);
  const favoritesCount = useAppSelector(selectFavoriteMeetingsCount);
  const finder = useMeetingFinder();
  const details = useMeetingDetails();
  const {filters, location, hasMeetings, filterModal, locationPicker} = finder;
  const {customAddress, usingCustom, deviceLocation} = location;

  const isLoading = status === 'loading';
  // Reloading with meetings already shown: keep the list, spin in the search box.
  const isSearching = isLoading && hasMeetings;

  const createGroup = (meeting: Meeting) => {
    navigation.navigate('Home', {screen: 'CreateGroup', params: {meeting}});
    details.close();
  };

  return (
    <SafeAreaView style={styles.container} testID="meetings-screen">
      <OfflineBanner />
      <MeetingScreenHeader
        subtitle={rules.headerSubtitle(
          usingCustom,
          customAddress,
          !!deviceLocation,
        )}
      />
      <MeetingSearchControls
        filters={filters}
        isSearching={isSearching}
        favoritesCount={favoritesCount}
        onOpenFilters={filterModal.open}
        locationLabel={rules.locationChipText(usingCustom, customAddress)}
        onOpenLocation={locationPicker.open}
        onReset={finder.resetAll}
      />
      {location.locationError && !deviceLocation && (
        <LocationErrorBanner
          message={location.locationError}
          onSearchLocation={locationPicker.open}
        />
      )}
      <MeetingResults
        meetings={meetings}
        showLoader={isLoading && !hasMeetings}
        loadingSubtext={rules.loadingSubtext(usingCustom, customAddress)}
        isSearching={isSearching}
        error={error}
        from={deviceLocation}
        refreshing={finder.refreshing}
        onRefresh={finder.refresh}
        onReset={finder.resetAll}
        onOpenMeeting={details.open}
      />
      <MeetingFilterModal
        visible={filterModal.visible}
        filters={filters}
        onClose={filterModal.close}
        onApply={filterModal.apply}
      />
      <LocationPickerModal
        visible={locationPicker.visible}
        initialAddress={customAddress}
        onChoose={locationPicker.choose}
        onClose={locationPicker.close}
      />
      <MeetingDetailsModal
        meeting={details.meeting}
        visible={details.visible}
        group={details.group}
        from={deviceLocation}
        onClose={details.close}
        onCreateGroup={createGroup}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
});

export default MeetingsScreen;
