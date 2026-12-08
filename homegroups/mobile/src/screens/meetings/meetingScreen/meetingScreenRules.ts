import moment from 'moment';
import type {
  DaysAndTimes,
  Location,
  Meeting,
  MeetingType,
} from '../../../types';

export type TypeFilter = MeetingType | 'All';
export type DayFilter = keyof DaysAndTimes | null;

export const MEETING_TYPE_OPTIONS: TypeFilter[] = [
  'All',
  'AA',
  'NA',
  'Celebrate Recovery',
  'Custom',
];

export const DAY_OPTIONS = [
  'All',
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const TIME_OF_DAY_OPTIONS = ['All', 'Morning', 'Afternoon', 'Evening'];

const TIME_FORMATS = ['HH:mm:ss', 'HH:mm', 'hh:mm:ss A', 'hh:mm A'];

/** "19:00" -> "7:00 PM". Non-strict parsing: "7:30 PM" matches HH:mm first. */
export function formatMeetingTime(time?: string): string {
  if (!time) {
    return 'Time TBD';
  }
  for (const format of TIME_FORMATS) {
    const parsed = moment(time, format);
    if (parsed.isValid()) {
      return parsed.format('h:mm A');
    }
  }
  return 'Time TBD';
}

/** Numeric days index DAY_OPTIONS from 1, so 1 reads "All" (kept as found). */
export function formatDayAndTime(meeting: Meeting): string {
  if (!meeting.day) {
    return 'Schedule TBD';
  }
  const raw: string | number = meeting.day;
  const meetingDay = typeof raw === 'number' ? DAY_OPTIONS[raw - 1] : raw;
  const day = meetingDay.charAt(0).toUpperCase() + meetingDay.slice(1);
  return `${day} at ${formatMeetingTime(meeting.time)}`;
}

export function formatAddress(meeting: Meeting): string {
  if (meeting.online) {
    return 'Online Meeting';
  }
  const streetLine = meeting.address || meeting.street || '';
  const cityStateZipLine = [meeting.city, meeting.state, meeting.zip]
    .filter(Boolean)
    .join(', ');
  if (!streetLine && !cityStateZipLine) {
    return 'Address not specified';
  }
  return `${streetLine}\n${cityStateZipLine}`;
}

const EARTH_RADIUS_MI = 3958.8;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle miles from `from` to the meeting, or '' when unknown. */
export function distanceText(meeting: Meeting, from: Location | null): string {
  if (!from || !meeting.lat || !meeting.lng) {
    return '';
  }
  const dLat = toRadians(meeting.lat - from.lat);
  const dLon = toRadians(meeting.lng - from.lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(from.lat)) *
      Math.cos(toRadians(meeting.lat)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return (EARTH_RADIUS_MI * c).toFixed(1) + ' mi';
}

export function detailsLocationName(meeting: Meeting): string {
  if (meeting.online) {
    return 'Online Meeting';
  }
  return meeting.location || meeting.name || 'Location name not specified';
}

export function locationChipText(
  usingCustom: boolean,
  address: string | null,
): string {
  if (usingCustom && address) {
    const addressPart = address.split(',')[0].trim();
    return addressPart.length > 15
      ? `${addressPart.substring(0, 15)}...`
      : addressPart;
  }
  return usingCustom ? 'Custom Location' : 'Near Me';
}

export function headerSubtitle(
  usingCustom: boolean,
  address: string | null,
  hasDeviceLocation: boolean,
): string {
  if (usingCustom && address) {
    return `Near ${address.split(',')[0] || 'selected location'}`;
  }
  return hasDeviceLocation
    ? 'Near your location'
    : 'Search for recovery meetings';
}

export function loadingSubtext(
  usingCustom: boolean,
  address: string | null,
): string {
  return usingCustom && address
    ? `Searching near ${address.split(',')[0]}`
    : 'Searching near your location';
}

export function emptySubtext(error: unknown, isSearching: boolean): string {
  if (error) {
    return 'There was an error loading meetings.';
  }
  return isSearching
    ? 'Searching for meetings...'
    : 'Try adjusting your search location or filters.';
}

/** A day or time chip label as a filter value: "All" is no filter. */
export function optionValue(label: string): string | null {
  return label === 'All' ? null : label.toLowerCase();
}

/** Pressing the selected type chip again clears it. */
export function toggledType(
  current: TypeFilter,
  pressed: TypeFilter,
): TypeFilter {
  return current === pressed ? 'All' : pressed;
}

export type LocalFilters = {
  searchQuery: string;
  typeFilter: TypeFilter;
  showOnline: boolean;
  showInPerson: boolean;
  day: DayFilter;
  showFavoritesOnly: boolean;
};

/** The filterMeetings payload. Time of day is not part of it. */
export function filterPayload(filters: LocalFilters) {
  return {
    searchQuery: filters.searchQuery,
    showOnline: filters.showOnline,
    showInPerson: filters.showInPerson,
    meetingType: filters.typeFilter === 'All' ? null : filters.typeFilter,
    day: filters.day,
    showFavoritesOnly: filters.showFavoritesOnly,
  };
}

/** The server-side filters sent with fetchMeetings. */
export function fetchFilters(day: DayFilter, typeFilter: TypeFilter) {
  return {
    day: day || undefined,
    type: typeFilter === 'All' ? undefined : typeFilter,
  };
}

/** A chosen place is searched unless it is the custom location already in use. */
export function shouldFetchCustomLocation(
  usingCustom: boolean,
  current: Location | null,
  next: Location,
): boolean {
  return (
    !usingCustom ||
    !current ||
    current.lat !== next.lat ||
    current.lng !== next.lng
  );
}

export const meetingCardTestID = (meeting: Meeting) =>
  `meeting-card-${meeting.id || meeting.name}`;

export const meetingKey = (meeting: Meeting, index: number) =>
  meeting.id ? `${meeting.id}-${index}` : `no-id-${index}`;

export function directionsUrl(
  meeting: Meeting,
  os: string,
): string | undefined {
  const latLng = `${meeting.lat},${meeting.lng}`;
  if (os === 'ios') {
    return `maps:0,0?q=${meeting.name}@${latLng}`;
  }
  if (os === 'android') {
    return `geo:0,0?q=${latLng}(${meeting.name})`;
  }
  return undefined;
}
