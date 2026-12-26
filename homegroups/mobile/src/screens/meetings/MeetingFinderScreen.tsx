// mobile/src/screens/meetings/MeetingFinderScreen.tsx
// V3.2 Task 2.1 — Location-Based Meeting Finder with Map toggle
//
// react-native-maps IS installed (react-native-maps ~1.10.0),
// react-native-qrcode-svg is NOT installed.
//
// This screen replaces the existing MeetingScreen.tsx as the Meetings tab
// content when wired in — it adds:
//   • List | Map toggle
//   • Meeting type filter chips (All, AA, NA, Celebrate Recovery, IOP).
//     Religious and Al-Anon stay valid MeetingTypes but have no chip:
//     findMeetings has no data source for them.
//   • Day-of-week filter chips
//   • Favorite star on each card
//   • "Is this your group? Get it on Homegroups" CTA for external meetings
//   • Navigates to MeetingDetailScreen on card press
//
// Its parts live in ./meetingFinder/: the location hook, the pure rules
// (chips, formatting, distance), the presentational components and styles.

import React, {useState, useEffect, useCallback} from 'react';
import {View, Text, FlatList, ActivityIndicator} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {TAB_ROOT_EDGES} from '../../navigation/safeAreaEdges';
import {Region} from 'react-native-maps';
import {useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';

import {useAppDispatch, useAppSelector} from '../../store';
import {
  filterMeetings,
  toggleFavoriteMeeting,
  selectFilteredMeetings,
  selectMeetingsStatus,
  selectMeetingsError,
  selectUserLocation as selectReduxUserLocation,
  selectFavoriteMeetingsCount,
  selectFavoriteIds,
} from '../../store/slices/meetingsSlice';
import OfflineBanner from '../../components/common/OfflineBanner';
import LocationPickerModal from '../../components/groups/search/LocationPickerModal';
import MeetingLocationBar from './meetingFinder/MeetingLocationBar';
import MeetingFinderHeader from './meetingFinder/MeetingFinderHeader';
import MeetingFinderSearchRow from './meetingFinder/MeetingFinderSearchRow';
import ViewModeToggle from './meetingFinder/ViewModeToggle';
import {DayChipRow, TypeChipRow} from './meetingFinder/FinderChipRows';
import MeetingFinderCard from './meetingFinder/MeetingFinderCard';
import MeetingFinderMap from './meetingFinder/MeetingFinderMap';
import MeetingFinderEmpty from './meetingFinder/MeetingFinderEmpty';
import {useMeetingFinderLocation} from './meetingFinder/useMeetingFinderLocation';
import {calculateDistance, ViewMode} from './meetingFinder/meetingFinderRules';
import {styles} from './meetingFinder/styles';

import {Meeting, DaysAndTimes, MeetingType} from '../../types';
import {GroupStackParamList} from '../../types/navigation';

type NavigationProp = StackNavigationProp<GroupStackParamList>;

const MeetingFinderScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const dispatch = useAppDispatch();

  const filteredMeetings = useAppSelector(selectFilteredMeetings);
  const status = useAppSelector(selectMeetingsStatus);
  const error = useAppSelector(selectMeetingsError);
  const reduxUserLocation = useAppSelector(selectReduxUserLocation);
  const favoritesCount = useAppSelector(selectFavoriteMeetingsCount);
  const favoriteIds = useAppSelector(selectFavoriteIds);
  const hasMeetings = useAppSelector(
    state => state.meetings.filteredIds.length > 0,
  );

  // UI state
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<'All' | MeetingType>('All');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

  // Location state; asks for the device location on mount.
  const {
    currentUserLocation,
    locationError,
    searchPlace,
    searchLocation,
    placePickerOpen,
    setPlacePickerOpen,
    handlePlacePicked,
    handleUseMyLocation,
  } = useMeetingFinderLocation(reduxUserLocation, selectedDay, selectedType);

  // Map state
  const [mapRegion, setMapRegion] = useState<Region | null>(null);

  const isLoading = status === 'loading';

  // Apply filters whenever filter state changes
  useEffect(() => {
    if (hasMeetings || status === 'succeeded') {
      dispatch(
        filterMeetings({
          searchQuery,
          showOnline: true,
          showInPerson: true,
          meetingType: selectedType === 'All' ? null : selectedType,
          day: (selectedDay as keyof DaysAndTimes) ?? null,
          showFavoritesOnly,
        }),
      );
    }
    // Not on a status change alone, as before the split.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, selectedType, selectedDay, showFavoritesOnly, hasMeetings]);

  // Update map region when location or meetings change
  useEffect(() => {
    if (searchLocation && viewMode === 'map') {
      setMapRegion({
        latitude: searchLocation.lat,
        longitude: searchLocation.lng,
        latitudeDelta: 0.1,
        longitudeDelta: 0.1,
      });
    }
    // searchLocation is derived from these two each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserLocation, searchPlace, viewMode]);

  const handleToggleFavorite = useCallback(
    (meetingId: string) => {
      if (meetingId) {
        dispatch(toggleFavoriteMeeting(meetingId));
      }
    },
    [dispatch],
  );

  const handleMeetingPress = useCallback(
    (meeting: Meeting) => {
      navigation.navigate('MeetingDetail', {
        meetingId: meeting.id ?? '',
        groupId: meeting.groupId,
        source: meeting.groupId ? 'recoveryconnect' : 'external',
      });
    },
    [navigation],
  );

  const renderMeetingCard = ({item}: {item: Meeting}) => (
    <MeetingFinderCard
      item={item}
      isFav={favoriteIds.includes(item.id ?? '')}
      distanceText={calculateDistance(item, searchLocation)}
      onPress={handleMeetingPress}
      onToggleFavorite={handleToggleFavorite}
    />
  );

  return (
    <SafeAreaView
      edges={TAB_ROOT_EDGES}
      style={styles.container}
      testID="meeting-finder-screen">
      <OfflineBanner />

      <MeetingFinderHeader
        searchPlace={searchPlace}
        locationError={locationError}
        currentUserLocation={currentUserLocation}
      />

      <MeetingFinderSearchRow
        searchQuery={searchQuery}
        onChangeSearchQuery={setSearchQuery}
        showFavoritesOnly={showFavoritesOnly}
        onToggleFavoritesOnly={() => setShowFavoritesOnly(prev => !prev)}
        favoritesCount={favoritesCount}
      />

      <MeetingLocationBar
        placeLabel={searchPlace?.address ?? null}
        onOpenSearch={() => setPlacePickerOpen(true)}
        onUseMyLocation={handleUseMyLocation}
      />

      <ViewModeToggle viewMode={viewMode} onChange={setViewMode} />

      <TypeChipRow selectedType={selectedType} onSelect={setSelectedType} />

      <DayChipRow selectedDay={selectedDay} onSelect={setSelectedDay} />

      {/* Content: list or map */}
      {isLoading && !hasMeetings ? (
        <View style={styles.loaderContainer} testID="meeting-finder-loader">
          <ActivityIndicator size="large" color="#2196F3" />
          <Text style={styles.loadingText}>Finding meetings...</Text>
        </View>
      ) : viewMode === 'map' ? (
        <MeetingFinderMap
          mapRegion={mapRegion}
          meetings={filteredMeetings}
          onMeetingPress={handleMeetingPress}
        />
      ) : (
        <FlatList
          data={filteredMeetings}
          renderItem={renderMeetingCard}
          keyExtractor={(item, index) =>
            item.id ? `${item.id}-${index}` : `no-id-${index}`
          }
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <MeetingFinderEmpty
              error={error}
              searchLocation={searchLocation}
              onChooseLocation={() => setPlacePickerOpen(true)}
            />
          }
          testID="meeting-finder-list"
        />
      )}

      <LocationPickerModal
        visible={placePickerOpen}
        onClose={() => setPlacePickerOpen(false)}
        onLocationSelect={handlePlacePicked}
        title="Find Meetings Near"
        label="Search for a city, address or place"
        initialAddress={searchPlace?.address}
      />
    </SafeAreaView>
  );
};

export default MeetingFinderScreen;
