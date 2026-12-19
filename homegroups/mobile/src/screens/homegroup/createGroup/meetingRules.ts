/**
 * Pure rules for the meeting drafts in step 2, moved verbatim from
 * CreateGroupScreen (shared added-meeting ids included).
 */
import type {Meeting, MeetingType} from '../../../types';
import {generateMeetingHash} from '../../../utils/hashUtils';

const DEFAULT_FORMAT = 'Open Discussion';

/** The wizard's draft of a meeting passed in through the route. */
export function meetingFromRoute(initial: Meeting): Meeting {
  return {
    id: initial.id || generateMeetingHash(initial),
    name: initial.name,
    day: initial.day,
    time: initial.time,
    format: initial.format || DEFAULT_FORMAT,
    online: initial.online,
    location: initial.location,
    address: initial.address || '',
    city: initial.city || '',
    state: initial.state || '',
    zip: initial.zip || '',
    link: initial.link || '',
    type: initial.type,
    country: initial.country || 'USA',
  };
}

/** The meeting step 2 opens with when there is none yet. */
export function defaultMeeting(groupName: string, type: MeetingType): Meeting {
  return {
    id: '',
    name: groupName,
    day: '',
    time: '',
    format: DEFAULT_FORMAT,
    online: false,
    location: '',
    address: '',
    city: '',
    state: '',
    zip: '',
    link: '',
    type,
  };
}

/**
 * A new meeting copied from the first one and named after the group. Its id
 * hashes only the group name, day and time, so added meetings share an id.
 */
export function addedMeeting(
  first: Meeting | undefined,
  groupName: string,
  addedBy: string,
  now: Date,
): Meeting {
  // Unreachable fallback kept from the screen: step 2 always has a meeting.
  // Its isOnline/onlineLink keys match no Meeting field.
  const base = (first || {
    name: groupName,
    day: '',
    time: '',
    format: DEFAULT_FORMAT,
    isOnline: false,
    location: '',
    address: '',
    city: '',
    state: '',
    zip: '',
    onlineLink: '',
    type: 'AA' as MeetingType,
  }) as Meeting;

  const id = generateMeetingHash({
    id: base.id || '',
    name: groupName,
    type: base.type,
    day: base.day,
    time: base.time,
    location: base.location,
    online: base.online,
    verified: true,
    addedBy,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    name: groupName,
    day: base.day,
    time: base.time,
    format: base.format,
    online: base.online,
    location: base.location,
    address: base.address,
    city: base.city,
    state: base.state,
    zip: base.zip,
    link: base.link,
    type: base.type,
  };
}

/** Sets one field, or merges several, on the meeting at `index`. */
export function withMeetingUpdate(
  meetings: Meeting[],
  index: number,
  field: keyof Meeting | Partial<Meeting>,
  value?: unknown,
): Meeting[] {
  const updated = [...meetings];
  updated[index] =
    typeof field === 'object'
      ? {...updated[index], ...field}
      : {...updated[index], [field]: value};
  return updated;
}

export function withoutMeeting(meetings: Meeting[], index: number): Meeting[] {
  const updated = [...meetings];
  updated.splice(index, 1);
  return updated;
}

/** The meeting tab to show after a removal leaves `remaining` meetings. */
export const indexAfterRemoval = (current: number, remaining: number) =>
  current >= remaining ? remaining - 1 : current;

/** What the meeting's LocationPicker starts from. */
export const meetingAddress = (meeting: Meeting) =>
  meeting.online ? meeting.link : meeting.address;
