/**
 * Pure rules for the create-group wizard: step validation and the group
 * document sent to createGroup (meeting drafts live in meetingRules). Moved
 * verbatim from CreateGroupScreen; the known bugs the characterization
 * suites pin (for example the length check counting spaces) are kept.
 */
import type {HomeGroup, Meeting, MeetingType} from '../../../types';

export type FormErrors = {
  groupName: string;
  groupDescription: string;
  meetingDay: string;
  meetingTime: string;
  location: string;
  address: string;
  link: string;
  groupType: string;
  groupLocation: string;
};

export const EMPTY_ERRORS: FormErrors = {
  groupName: '',
  groupDescription: '',
  meetingDay: '',
  meetingTime: '',
  location: '',
  address: '',
  link: '',
  groupType: '',
  groupLocation: '',
};

export type GroupLocationForm = {
  address: string;
  city: string;
  state: string;
  zip: string;
  latitude?: number;
  longitude?: number;
  locationName: string;
};

export const EMPTY_GROUP_LOCATION: GroupLocationForm = {
  address: '',
  city: '',
  state: '',
  zip: '',
  locationName: '',
};

type Validation = {errors: FormErrors; isValid: boolean};

/** Step 1. */
export function validateBasics(
  input: {groupName: string; groupDescription: string; groupType: string},
  errors: FormErrors,
): Validation {
  const next = {...errors};
  if (!input.groupName.trim()) {
    next.groupName = 'Group name is required';
  } else if (input.groupName.length < 3) {
    next.groupName = 'Group name must be at least 3 characters';
  } else {
    next.groupName = '';
  }
  next.groupDescription = input.groupDescription.trim()
    ? ''
    : 'Group description is required';
  next.groupType = input.groupType.trim() ? '' : 'Group type is required';
  const isValid = !next.groupName && !next.groupDescription && !next.groupType;
  return {errors: next, isValid};
}

/** Step 2, for the meeting on screen: the messages are the alert's lines. */
export function validateMeeting(
  meeting: Meeting,
  errors: FormErrors,
): {errors: FormErrors; messages: string[]} {
  const next = {...errors};
  const messages: string[] = [];
  const check = (key: keyof FormErrors, ok: unknown, message: string) => {
    next[key] = ok ? '' : message;
    if (!ok) {
      messages.push(message);
    }
  };
  check('meetingDay', meeting.day, 'Meeting day is required');
  check('meetingTime', meeting.time, 'Meeting time is required');
  if (meeting.online) {
    check(
      'link',
      meeting.link?.trim(),
      'Meeting link is required for online meetings',
    );
  } else {
    check('location', meeting.location?.trim(), 'Location name is required');
    check('address', meeting.address?.trim(), 'Address is required');
  }
  return {errors: next, messages};
}

/** Step 3. `alert` is the message to show when it fails. */
export function validateGroupLocation(
  useCustom: boolean,
  location: GroupLocationForm,
  meetingCount: number,
  errors: FormErrors,
): Validation & {alert: string | null} {
  const next = {...errors};
  if (useCustom) {
    if (!location.address) {
      next.groupLocation = 'Group address is required';
    } else if (!location.locationName) {
      next.groupLocation = 'Group location name is required';
    } else {
      next.groupLocation = '';
    }
    const alert = next.groupLocation || null;
    return {errors: next, isValid: !alert, alert};
  }
  if (meetingCount === 0) {
    return {
      errors: next,
      isValid: false,
      alert:
        'You must add at least one meeting or specify a custom group location',
    };
  }
  return {errors: next, isValid: true, alert: null};
}

/**
 * The group document for createGroup, or null when it has neither a custom
 * location nor a meeting. `meetings` is shared, not copied.
 */
export function buildGroupData(
  input: {
    groupName: string;
    groupDescription: string;
    groupType: MeetingType;
    useCustomGroupLocation: boolean;
    groupLocation: GroupLocationForm;
    meetings: Meeting[];
  },
  adminUid: string,
  now: Date,
): Partial<HomeGroup> | null {
  const data: Partial<HomeGroup> = {
    name: input.groupName,
    description: input.groupDescription,
    type: input.groupType,
    createdAt: new Date(now.getTime()),
    updatedAt: new Date(now.getTime()),
    memberCount: 1,
    admins: [adminUid],
  };
  const {groupLocation: custom, meetings} = input;
  if (input.useCustomGroupLocation) {
    data.location = custom.locationName;
    data.address = custom.address;
    data.city = custom.city;
    data.state = custom.state;
    data.zip = custom.zip;
    if (custom.latitude && custom.longitude) {
      data.lat = custom.latitude;
      data.lng = custom.longitude;
    }
  } else if (meetings.length > 0) {
    const first = meetings[0];
    data.location = first.location;
    data.address = first.address;
    data.city = first.city;
    data.state = first.state;
    data.zip = first.zip;
    if (first.lat && first.lng) {
      data.lat = first.lat;
      data.lng = first.lng;
    }
  } else {
    return null;
  }
  data.meetings = meetings;
  return data;
}
