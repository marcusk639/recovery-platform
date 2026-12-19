import type {Meeting, MeetingInstance} from '../../../../types';
import {
  directionsUrl,
  formatAddress,
  formatDayAndTime,
  formatMeetingTime,
  hasOverrides,
  instanceLocation,
  instancesForGroup,
  isGroupAdmin,
  isSkippedFetch,
  meetingGuideShare,
  detailsLocationName,
  parseTimeToMinutes,
  sortMeetings,
  stepBadgeNumber,
  templateLocation,
} from '../scheduleRules';

const meeting = (fields: Partial<Meeting> = {}) =>
  ({
    id: 'm1',
    name: 'Group',
    type: 'Open',
    day: 'tuesday',
    time: '19:30',
    ...fields,
  } as Meeting);
const instance = (fields: Partial<MeetingInstance> = {}) =>
  ({
    ...meeting(),
    instanceId: 'i1',
    meetingId: 'm1',
    groupId: 'g1',
    scheduledAt: new Date(2026, 0, 15, 19, 30),
    isCancelled: false,
    templateUpdatedAt: new Date(2026, 0, 1),
    ...fields,
  } as MeetingInstance);

describe('formatMeetingTime', () => {
  it.each([
    ['19:30', '7:30 PM'],
    ['19:30:00', '7:30 PM'],
    ['07:05 AM', '7:05 AM'],
    ['00:15', '12:15 AM'],
    ['7:30 PM', '7:30 AM'], // pinned: the 24-hour format wins and drops PM
    ['garbage', 'Time TBD'],
    ['', 'Time TBD'],
    [undefined, 'Time TBD'],
  ])('%p -> %p', (time, shown) => {
    expect(formatMeetingTime(time)).toBe(shown);
  });
});

describe('parseTimeToMinutes', () => {
  it.each([
    ['19:30', 1170],
    ['07:05 AM', 425],
    ['7:30 PM', 450],
    ['garbage', 0],
    [undefined, 0],
  ])('%p -> %p', (time, minutes) => {
    expect(parseTimeToMinutes(time)).toBe(minutes);
  });
});

describe('formatDayAndTime', () => {
  it.each([
    [{day: 'monday'}, 'Monday at 7:30 PM'],
    [{day: 'monday', time: ''}, 'Monday at Time TBD'],
    [{day: ''}, 'Schedule TBD'],
    [{day: 1 as unknown as string}, 'Sunday at 7:30 PM'],
    [{day: 7 as unknown as string}, 'Saturday at 7:30 PM'],
    [{day: 0 as unknown as string}, 'Schedule TBD'],
  ])('%p -> %p', (fields, shown) => {
    expect(formatDayAndTime(meeting(fields))).toBe(shown);
  });

  it('crashes on a numeric day past Saturday', () => {
    expect(() =>
      formatDayAndTime(meeting({day: 8 as unknown as string})),
    ).toThrow(TypeError);
  });
});

describe('sortMeetings', () => {
  it('orders Sunday first, then by time, unknown days last', () => {
    const list = [
      meeting({id: 'sat', day: 'saturday'}),
      meeting({id: 'odd', day: 'funday', time: '06:00'}),
      meeting({id: 'none', day: '', time: '05:00'}),
      meeting({id: 'tue', day: 'Tuesday', time: '20:00'}),
      meeting({id: 'tue-early', day: 'tuesday', time: '07:00'}),
      meeting({id: 'sun', day: 'sunday'}),
    ];
    expect(sortMeetings(list).map(m => m.id)).toEqual([
      'sun',
      'tue-early',
      'tue',
      'sat',
      'none',
      'odd',
    ]);
    expect(list[0].id).toBe('sat');
  });
});

describe('formatAddress', () => {
  it.each([
    [{online: true, address: '1 Main'}, 'Online Meeting'],
    [{address: '1 Main', city: 'Town', state: 'IL'}, '1 Main\nTown, IL'],
    [{street: '2 Elm'}, '2 Elm\n'],
    [{zip: '12345'}, '\n12345'],
    [{}, 'Address not specified'],
  ])('%p -> %p', (fields, shown) => {
    expect(formatAddress(meeting(fields))).toBe(shown);
  });
});

describe('locations', () => {
  it.each([
    [{online: true, locationName: 'Hall'}, 'Online Meeting'],
    [{locationName: 'Hall', address: '1 Main'}, 'Hall'],
    [{address: '1 Main'}, '1 Main'],
    [{location: 'Church'}, 'Location TBD'],
  ])('templateLocation %p -> %p', (fields, shown) => {
    expect(templateLocation(meeting(fields))).toBe(shown);
  });

  it.each([
    [{isOnline: true, locationName: 'Hall'}, 'Online Meeting'],
    [{online: true}, 'Location TBD'],
    [{address: '1 Main'}, '1 Main'],
  ])('instanceLocation %p -> %p', (fields, shown) => {
    expect(instanceLocation(instance(fields))).toBe(shown);
  });

  it.each([
    [{online: true, location: 'Church'}, 'Online Meeting'],
    [{location: 'Church'}, 'Church'],
    [{}, 'Group'],
    [{name: ''}, 'Location name not specified'],
  ])('detailsLocationName %p -> %p', (fields, shown) => {
    expect(detailsLocationName(meeting(fields))).toBe(shown);
  });
});

describe('stepBadgeNumber', () => {
  it.each([
    [{format: 'step_study', currentStep: 4}, 4],
    [{format: 'step_study', currentStep: 0}, null],
    [{format: 'step_study'}, null],
    [{format: 'discussion', currentStep: 4}, null],
  ])('%p -> %p', (fields, step) => {
    expect(stepBadgeNumber(meeting(fields as Partial<Meeting>))).toBe(step);
  });
});

describe('hasOverrides', () => {
  it.each([
    [{overriddenFields: {location: true}}, true],
    [{overriddenFields: {}}, false],
    [{}, false],
  ])('%p -> %p', (fields, expected) => {
    expect(hasOverrides(instance(fields))).toBe(expected);
  });
});

describe('instancesForGroup', () => {
  it('orders by scheduled time and drops missing entities', () => {
    const late = instance({
      instanceId: 'late',
      scheduledAt: new Date(2026, 0, 16),
    });
    const soon = instance({
      instanceId: 'soon',
      scheduledAt: new Date(2026, 0, 14),
    });
    expect(
      instancesForGroup(['late', 'ghost', 'soon'], {late, soon}).map(
        i => i.instanceId,
      ),
    ).toEqual(['soon', 'late']);
  });

  it('is empty without an id list', () => {
    expect(instancesForGroup(undefined, {})).toEqual([]);
  });
});

describe('isGroupAdmin', () => {
  it.each([
    [{admins: ['u1']}, 'u1', true],
    [{admins: ['u2']}, 'u1', false],
    [{admins: ['']}, undefined, true],
    [{}, 'u1', false],
    [undefined, 'u1', false],
  ])('%p with %p -> %p', (group, uid, expected) => {
    expect(isGroupAdmin(group, uid)).toBe(expected);
  });
});

describe('directionsUrl', () => {
  const m = meeting({name: 'Hope & Unity', lat: 39.78, lng: -89.65});

  it.each([
    ['ios', 'maps:0,0?q=Hope & Unity@39.78,-89.65'],
    ['android', 'geo:0,0?q=39.78,-89.65(Hope & Unity)'],
    ['web', undefined],
  ])('%s -> %p', (os, url) => {
    expect(directionsUrl(m, os)).toBe(url);
  });
});

describe('meetingGuideShare', () => {
  it('puts the instructions above the CSV and names the group', () => {
    expect(
      meetingGuideShare({csv: 'a,b', instructions: 'Send it'}, 'G'),
    ).toEqual({
      message: 'Send it\n\n--- CSV ---\na,b',
      title: 'G - Meeting Guide Export',
    });
  });
});

describe('isSkippedFetch', () => {
  it.each([
    [{name: 'ConditionError'}, true],
    [new Error('x'), false],
    ['string', false],
    [null, false],
    [undefined, false],
  ])('%p -> %p', (error, expected) => {
    expect(isSkippedFetch(error)).toBe(expected);
  });
});
