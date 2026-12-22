import {useState} from 'react';
import {useAppDispatch, useAppSelector} from '../../../store';
import {fetchMeetings} from '../../../store/slices/meetingsSlice';
import type {Location} from '../../../types';
import {fetchFilters} from './meetingScreenRules';
import {useMeetingFilters} from './useMeetingFilters';
import {useMeetingLocation} from './useMeetingLocation';
import type {PickedPlace} from './useMeetingLocation';

/**
 * Ties filters and location together: which place a search runs near, and
 * the Apply, Reset, refresh and picker actions that start one.
 */
export function useMeetingFinder() {
  const dispatch = useAppDispatch();
  const hasMeetings = useAppSelector(
    state => state.meetings.filteredIds.length > 0,
  );
  const filters = useMeetingFilters(hasMeetings);
  const {day, typeFilter} = filters.values;

  // Server-side search near a place, with the day and type chosen so far.
  const fetchNear = (location: Location) => {
    dispatch(fetchMeetings({location, filters: fetchFilters(day, typeFilter)}));
  };

  const location = useMeetingLocation(hasMeetings, fetchNear);
  const [refreshing, setRefreshing] = useState(false);
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [locationPickerVisible, setLocationPickerVisible] = useState(false);

  const applyFilters = () => {
    setFilterModalVisible(false);
    if (location.activeLocation) {
      fetchNear(location.activeLocation);
    }
  };

  // Searches near the device with the day and type from before the reset.
  const resetAll = () => {
    filters.reset();
    location.clearCustomLocation();
    if (location.deviceLocation) {
      fetchNear(location.deviceLocation);
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    if (location.activeLocation) {
      await fetchNear(location.activeLocation);
    }
    setRefreshing(false);
  };

  const choosePlace = (place: PickedPlace) => {
    location.chooseCustomLocation(place);
    setLocationPickerVisible(false);
  };

  return {
    hasMeetings,
    filters,
    location,
    refreshing,
    refresh,
    resetAll,
    filterModal: {
      visible: filterModalVisible,
      open: () => setFilterModalVisible(true),
      close: () => setFilterModalVisible(false),
      apply: applyFilters,
    },
    locationPicker: {
      visible: locationPickerVisible,
      open: () => setLocationPickerVisible(true),
      close: () => setLocationPickerVisible(false),
      choose: choosePlace,
    },
  };
}
