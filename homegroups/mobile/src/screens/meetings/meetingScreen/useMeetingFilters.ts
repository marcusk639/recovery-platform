import {useEffect, useRef, useState} from 'react';
import {useAppDispatch} from '../../../store';
import {filterMeetings} from '../../../store/slices/meetingsSlice';
import {filterPayload, optionValue, toggledType} from './meetingScreenRules';
import type {DayFilter, LocalFilters, TypeFilter} from './meetingScreenRules';

export type MeetingFilterState = LocalFilters & {timeOfDay: string | null};

/**
 * The finder's search box, favorites toggle and filter-modal state. Every
 * change except time of day re-filters the loaded meetings locally.
 */
export function useMeetingFilters(hasMeetings: boolean) {
  const dispatch = useAppDispatch();
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('All');
  const [showOnline, setShowOnline] = useState(true);
  const [showInPerson, setShowInPerson] = useState(true);
  const [day, setDay] = useState<DayFilter>(null);
  const [timeOfDay, setTimeOfDay] = useState<string | null>(null);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

  // Re-filter when a filter changes, not when meetings arrive: a fetch sets
  // the list itself, and re-filtering then would change what is shown.
  const hasMeetingsRef = useRef(hasMeetings);
  useEffect(() => {
    hasMeetingsRef.current = hasMeetings;
  });
  useEffect(() => {
    if (hasMeetingsRef.current) {
      dispatch(
        filterMeetings(
          filterPayload({
            searchQuery,
            typeFilter,
            showOnline,
            showInPerson,
            day,
            showFavoritesOnly,
          }),
        ),
      );
    }
  }, [
    dispatch,
    searchQuery,
    typeFilter,
    showOnline,
    showInPerson,
    day,
    showFavoritesOnly,
  ]);

  const reset = () => {
    setSearchQuery('');
    setTypeFilter('All');
    setShowOnline(true);
    setShowInPerson(true);
    setDay(null);
    setTimeOfDay(null);
    setShowFavoritesOnly(false);
  };

  const values: MeetingFilterState = {
    searchQuery,
    typeFilter,
    showOnline,
    showInPerson,
    day,
    timeOfDay,
    showFavoritesOnly,
  };

  return {
    values,
    setSearchQuery,
    toggleOnline: () => setShowOnline(!showOnline),
    toggleInPerson: () => setShowInPerson(!showInPerson),
    toggleFavoritesOnly: () => setShowFavoritesOnly(!showFavoritesOnly),
    pressType: (type: TypeFilter) =>
      setTypeFilter(toggledType(typeFilter, type)),
    pressDay: (label: string) => setDay(optionValue(label) as DayFilter),
    pressTimeOfDay: (label: string) => setTimeOfDay(optionValue(label)),
    reset,
  };
}

export type MeetingFilterControls = ReturnType<typeof useMeetingFilters>;
