/**
 * Pure display and ordering rules for the group schedule screen. Nothing here
 * touches React, Redux or Firebase, so every rule is unit-tested directly.
 */
import moment from 'moment';
import type {Meeting, MeetingInstance} from '../../../types';

const DAYS_OF_WEEK = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const DAY_ORDER: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

// Tried in order with moment's forgiving parser. "7:30 PM" matches the first
// (24-hour) format and loses its meridiem; that is the shipped behavior.
const TIME_FORMATS = ['HH:mm:ss', 'HH:mm', 'hh:mm:ss A', 'hh:mm A'];

function parseTime(timeString?: string): moment.Moment | undefined {
  if (!timeString) {
    return undefined;
  }
  for (const format of TIME_FORMATS) {
    const momentTime = moment(timeString, format);
    if (momentTime.isValid()) {
      return momentTime;
    }
  }
  return undefined;
}

export function formatMeetingTime(timeString?: string): string {
  return parseTime(timeString)?.format('h:mm A') ?? 'Time TBD';
}

/** Minutes since midnight, for sorting. Unparseable times sort as 0. */
export function parseTimeToMinutes(timeString?: string): number {
  const momentTime = parseTime(timeString);
  return momentTime ? momentTime.hours() * 60 + momentTime.minutes() : 0;
}

/** "Tuesday at 7:30 PM". A numeric day is 1-based from Sunday. */
export function formatDayAndTime(meeting: Meeting): string {
  if (!meeting.day) {
    return 'Schedule TBD';
  }
  let meetingDay: string | number = meeting.day;
  if (typeof meetingDay === 'number') {
    meetingDay = DAYS_OF_WEEK[meetingDay - 1];
  }
  const day = meetingDay.charAt(0).toUpperCase() + meetingDay.slice(1);
  return `${day} at ${formatMeetingTime(meeting.time)}`;
}

/** Sunday first, then by time; unknown or missing days last. Copies. */
export function sortMeetings(meetings: Meeting[]): Meeting[] {
  const dayIndex = (m: Meeting) => DAY_ORDER[m.day?.toLowerCase() || ''] ?? 7;
  return [...meetings].sort((a, b) => {
    const byDay = dayIndex(a) - dayIndex(b);
    if (byDay !== 0) {
      return byDay;
    }
    return parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time);
  });
}

/** Street line, newline, "City, State, Zip". */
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

/** The location line on a template row. */
export function templateLocation(meeting: Meeting): string {
  return meeting.online
    ? 'Online Meeting'
    : meeting.locationName || meeting.address || 'Location TBD';
}

/** The location line on an instance row (instances use isOnline). */
export function instanceLocation(instance: MeetingInstance): string {
  return instance.isOnline
    ? 'Online Meeting'
    : instance.locationName || instance.address || 'Location TBD';
}

/** The location name in the details sheet; falls back to the meeting name. */
export function detailsLocationName(meeting: Meeting): string {
  return meeting.online
    ? 'Online Meeting'
    : meeting.location || meeting.name || 'Location name not specified';
}

/** The step a step-study meeting is on, or null when no badge shows. */
export function stepBadgeNumber(meeting: Meeting): string | number | null {
  const currentStep = (meeting as {currentStep?: string | number}).currentStep;
  return meeting.format === 'step_study' && currentStep ? currentStep : null;
}

export function hasOverrides(instance: MeetingInstance): boolean {
  return Boolean(
    instance.overriddenFields &&
      Object.keys(instance.overriddenFields).length > 0,
  );
}

/** The group's instances that are loaded, soonest first. */
export function instancesForGroup(
  instanceIds: string[] | undefined,
  entities: Record<string, MeetingInstance | undefined>,
): MeetingInstance[] {
  return (
    instanceIds
      ?.map(id => entities[id])
      .filter((i): i is MeetingInstance => Boolean(i))
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()) || []
  );
}

export function isGroupAdmin(
  group: {admins?: string[]} | null | undefined,
  uid: string | undefined,
): boolean {
  return group?.admins?.includes(uid || '') ?? false;
}

/** A maps URL for the meeting; undefined off iOS and Android. */
export function directionsUrl(
  meeting: Meeting,
  os: string,
): string | undefined {
  const latLng = `${meeting.lat},${meeting.lng}`;
  const label = meeting.name;
  if (os === 'ios') {
    return `maps:0,0?q=${label}@${latLng}`;
  }
  if (os === 'android') {
    return `geo:0,0?q=${latLng}(${label})`;
  }
  return undefined;
}

/** What the Meeting Guide export hands to the share sheet. */
export function meetingGuideShare(
  data: {csv: string; instructions: string},
  groupName: string,
): {message: string; title: string} {
  return {
    message: `${data.instructions}\n\n--- CSV ---\n${data.csv}`,
    title: `${groupName} - Meeting Guide Export`,
  };
}

/** Redux Toolkit rejects a thunk whose condition() skipped it (data cached). */
export function isSkippedFetch(error: unknown): boolean {
  return (
    (error as {name?: unknown} | null | undefined)?.name === 'ConditionError'
  );
}
