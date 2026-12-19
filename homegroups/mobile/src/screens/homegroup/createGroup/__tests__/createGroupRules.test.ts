import type {Meeting} from '../../../../types';
import {
  EMPTY_ERRORS,
  EMPTY_GROUP_LOCATION,
  buildGroupData,
  validateBasics,
  validateGroupLocation,
  validateMeeting,
} from '../createGroupRules';

const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: '',
  name: 'Serenity',
  day: 'monday',
  time: '7:00 PM',
  format: 'Open Discussion',
  online: false,
  location: 'Hall',
  address: '1 Elm Street',
  city: 'Springfield',
  state: 'IL',
  zip: '62704',
  link: '',
  type: 'AA',
  ...over,
});

describe('validateBasics', () => {
  const basics = {
    groupName: 'Serenity',
    groupDescription: 'd',
    groupType: 'AA',
  };

  it('passes and clears the three errors', () => {
    const errors = {...EMPTY_ERRORS, groupName: 'x', address: 'kept'};
    expect(validateBasics(basics, errors)).toEqual({
      isValid: true,
      errors: {...EMPTY_ERRORS, address: 'kept'},
    });
  });

  it.each([
    ['', 'Group name is required'],
    ['  ', 'Group name is required'],
    ['ab', 'Group name must be at least 3 characters'],
  ])('rejects the name %p', (groupName, message) => {
    const result = validateBasics({...basics, groupName}, EMPTY_ERRORS);
    expect(result.isValid).toBe(false);
    expect(result.errors.groupName).toBe(message);
  });

  it('counts surrounding spaces toward the length', () => {
    expect(
      validateBasics({...basics, groupName: '  a'}, EMPTY_ERRORS).isValid,
    ).toBe(true);
  });

  it('requires a description and a type', () => {
    const result = validateBasics(
      {...basics, groupDescription: ' ', groupType: ' '},
      EMPTY_ERRORS,
    );
    expect(result.isValid).toBe(false);
    expect(result.errors).toMatchObject({
      groupDescription: 'Group description is required',
      groupType: 'Group type is required',
    });
  });
});

describe('validateMeeting', () => {
  it('lists every missing in-person field in order', () => {
    const result = validateMeeting(
      meeting({day: '', time: '', location: ' ', address: ''}),
      {...EMPTY_ERRORS, link: 'stale'},
    );
    expect(result.messages).toEqual([
      'Meeting day is required',
      'Meeting time is required',
      'Location name is required',
      'Address is required',
    ]);
    expect(result.errors).toEqual({
      ...EMPTY_ERRORS,
      meetingDay: 'Meeting day is required',
      meetingTime: 'Meeting time is required',
      location: 'Location name is required',
      address: 'Address is required',
      link: 'stale',
    });
  });

  it('checks only the link of an online meeting', () => {
    const result = validateMeeting(
      meeting({online: true, link: ' ', location: '', address: ''}),
      {...EMPTY_ERRORS, location: 'stale'},
    );
    expect(result.messages).toEqual([
      'Meeting link is required for online meetings',
    ]);
    expect(result.errors.location).toBe('stale');
    expect(result.errors.link).toBe(
      'Meeting link is required for online meetings',
    );
  });

  it('passes a complete meeting and clears its errors', () => {
    const result = validateMeeting(meeting(), {
      ...EMPTY_ERRORS,
      meetingDay: 'x',
      address: 'x',
    });
    expect(result).toEqual({messages: [], errors: EMPTY_ERRORS});
  });
});

describe('validateGroupLocation', () => {
  const place = {...EMPTY_GROUP_LOCATION, address: 'A', locationName: 'N'};

  it('needs the address first, then the name', () => {
    expect(
      validateGroupLocation(true, {...place, address: ''}, 1, EMPTY_ERRORS),
    ).toEqual({
      isValid: false,
      alert: 'Group address is required',
      errors: {...EMPTY_ERRORS, groupLocation: 'Group address is required'},
    });
    expect(
      validateGroupLocation(
        true,
        {...place, locationName: ''},
        1,
        EMPTY_ERRORS,
      ),
    ).toMatchObject({
      isValid: false,
      alert: 'Group location name is required',
    });
  });

  it('passes a complete custom location and clears its error', () => {
    expect(
      validateGroupLocation(true, place, 0, {
        ...EMPTY_ERRORS,
        groupLocation: 'x',
      }),
    ).toEqual({isValid: true, alert: null, errors: EMPTY_ERRORS});
  });

  it('without a custom location needs a meeting, and keeps the old error', () => {
    const errors = {...EMPTY_ERRORS, groupLocation: 'old'};
    expect(validateGroupLocation(false, place, 0, errors)).toEqual({
      isValid: false,
      alert:
        'You must add at least one meeting or specify a custom group location',
      errors,
    });
    expect(validateGroupLocation(false, place, 1, errors)).toEqual({
      isValid: true,
      alert: null,
      errors,
    });
  });
});

describe('buildGroupData', () => {
  const now = new Date('2026-06-01T15:00:00.000Z');
  const input = {
    groupName: 'Serenity',
    groupDescription: 'd',
    groupType: 'AA' as const,
    useCustomGroupLocation: false,
    groupLocation: EMPTY_GROUP_LOCATION,
    meetings: [meeting({lat: 1, lng: 2})],
  };

  it('takes the first meeting location and keeps the meetings list', () => {
    const data = buildGroupData(input, 'uid', now)!;
    expect(data).toEqual({
      name: 'Serenity',
      description: 'd',
      type: 'AA',
      createdAt: now,
      updatedAt: now,
      memberCount: 1,
      admins: ['uid'],
      location: 'Hall',
      address: '1 Elm Street',
      city: 'Springfield',
      state: 'IL',
      zip: '62704',
      lat: 1,
      lng: 2,
      meetings: input.meetings,
    });
    expect(data.meetings).toBe(input.meetings);
  });

  it('uses the custom location, with coordinates only when both are set', () => {
    const custom = {
      ...input,
      useCustomGroupLocation: true,
      groupLocation: {
        address: 'A',
        city: 'C',
        state: 'S',
        zip: 'Z',
        locationName: 'N',
        latitude: 5,
      },
    };
    const data = buildGroupData(custom, 'uid', now)!;
    expect(data).toMatchObject({
      location: 'N',
      address: 'A',
      city: 'C',
      state: 'S',
      zip: 'Z',
    });
    expect(data).not.toHaveProperty('lat');
    const both = buildGroupData(
      {...custom, groupLocation: {...custom.groupLocation, longitude: 6}},
      'uid',
      now,
    )!;
    expect(both).toMatchObject({lat: 5, lng: 6});
  });

  it('drops first-meeting coordinates unless both are set', () => {
    const data = buildGroupData(
      {...input, meetings: [meeting({lat: 1})]},
      'uid',
      now,
    )!;
    expect(data).not.toHaveProperty('lat');
  });

  it('gives up without a custom location or a meeting', () => {
    expect(buildGroupData({...input, meetings: []}, 'uid', now)).toBeNull();
  });
});
