import React, {useMemo, useState} from 'react';
import {StyleSheet} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {TAB_ROOT_EDGES} from '../../navigation/safeAreaEdges';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {HomeGroup} from '../../types';
import {useAppSelector} from '../../store';
import {selectUserData} from '../../store/slices/authSlice';
import {LocationPickerModal} from '../../components/groups/search';
import AuthModal from '../../components/onboarding/AuthModal';
import {
  emptyMessage,
  filterGroups,
  headerSubtitle,
  locationChipText,
  typeFilterLabel,
  type TypeFilter,
} from './groupSearch/searchRules';
import {useLocationSearch} from './groupSearch/useLocationSearch';
import {useGroupJoin} from './groupSearch/useGroupJoin';
import {SearchHeader} from './groupSearch/SearchHeader';
import {SearchControls} from './groupSearch/SearchControls';
import {GroupResults} from './groupSearch/GroupResults';
import {RadiusFilterModal, TypeFilterModal} from './groupSearch/FilterModals';

// The screen opens GroupOverview inside the Home tab's stack.
type CompositeParamList = {
  Home: {
    screen: 'GroupOverview';
    params: {groupId: string; groupName: string};
  };
  Meetings: undefined;
  Treasury: undefined;
  Profile: undefined;
  GroupSearch: undefined;
};

type GroupSearchScreenNavigationProp = StackNavigationProp<
  CompositeParamList,
  'GroupSearch'
>;

const GroupSearchScreen: React.FC = () => {
  const navigation = useNavigation<GroupSearchScreenNavigationProp>();
  const search = useLocationSearch();
  const {customLocation, userLocation, place, searchRadius} = search;

  const [selectedTypeFilter, setSelectedTypeFilter] =
    useState<TypeFilter>('All');
  const [showTypeFilterModal, setShowTypeFilterModal] = useState(false);
  const [showRadiusFilterModal, setShowRadiusFilterModal] = useState(false);

  const userData = useAppSelector(selectUserData);
  const userJoinedGroups = userData?.homeGroups || [];

  const viewGroup = (group: HomeGroup) =>
    navigation.navigate('Home', {
      screen: 'GroupOverview',
      params: {groupId: group.id!, groupName: group.name},
    });
  const join = useGroupJoin(viewGroup);

  const filteredGroups = useMemo(
    () =>
      filterGroups(search.nearbyGroups, selectedTypeFilter, search.searchQuery),
    [search.nearbyGroups, selectedTypeFilter, search.searchQuery],
  );

  const openLocationPicker = () => search.setShowLocationPicker(true);

  return (
    <SafeAreaView edges={TAB_ROOT_EDGES} style={styles.container}>
      <SearchHeader
        subtitle={headerSubtitle(place, userLocation, searchRadius)}
        bannerError={userLocation ? null : search.locationError}
        onSearchLocation={openLocationPicker}
      />

      <SearchControls
        query={search.searchQuery}
        onQueryChange={search.setSearchQuery}
        typeLabel={typeFilterLabel(selectedTypeFilter)}
        onOpenTypeFilter={() => setShowTypeFilterModal(true)}
        showRadius={Boolean(userLocation || place)}
        searchRadius={searchRadius}
        onOpenRadiusFilter={() => setShowRadiusFilterModal(true)}
        locationChipText={locationChipText(place)}
        onOpenLocationPicker={openLocationPicker}
        showUseMyLocation={Boolean(place)}
        onUseMyLocation={search.resetToDevice}
      />

      <GroupResults
        isLoading={search.isLoading}
        groups={filteredGroups}
        joinedGroupIds={userJoinedGroups}
        joining={join.joining}
        onJoin={join.handleJoinGroup}
        onViewDetails={viewGroup}
        emptyMessage={emptyMessage({
          userLocation,
          customLocation,
          groupsError: search.groupsError,
          nearbyCount: search.nearbyGroups.length,
          searchRadius,
        })}
        showRetry={Boolean(search.groupsError)}
        onRetry={search.retry}
      />

      <LocationPickerModal
        visible={search.showLocationPicker}
        onClose={() => search.setShowLocationPicker(false)}
        onLocationSelect={search.selectLocation}
        title="Search Location"
        label="Search for groups near..."
        initialAddress={customLocation?.address}
      />

      <TypeFilterModal
        visible={showTypeFilterModal}
        selected={selectedTypeFilter}
        onSelect={type => {
          setSelectedTypeFilter(type);
          setShowTypeFilterModal(false);
        }}
        onClose={() => setShowTypeFilterModal(false)}
      />

      <RadiusFilterModal
        visible={showRadiusFilterModal}
        selected={searchRadius}
        onSelect={radius => {
          search.changeRadius(radius);
          setShowRadiusFilterModal(false);
        }}
        onClose={() => setShowRadiusFilterModal(false)}
      />

      <AuthModal
        visible={join.showAuthModal}
        onClose={join.closeAuthModal}
        onAuthSuccess={join.handleAuthSuccess}
        title="Create Account to Join"
        subtitle={
          join.pendingJoinGroup
            ? `Sign up to join ${join.pendingJoinGroup.name}`
            : 'Sign up to join this group'
        }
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

export default GroupSearchScreen;
