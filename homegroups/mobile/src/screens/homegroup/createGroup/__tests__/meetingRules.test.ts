import {createHash} from 'crypto';
import type {Meeting} from '../../../../types';
import {
  addedMeeting,
  defaultMeeting,
  indexAfterRemoval,
  meetingAddress,
  meetingFromRoute,
  withMeetingUpdate,
  withoutMeeting,
} from '../meetingRules';

const sha24 = (s: string) =>
  createHash('sha1').update(s).digest('hex').substring(0, 24);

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

describe('meetingFromRoute', () => {
  it('copies the listed fields and fills defaults', () => {
    expect(
      meetingFromRoute({
        id: 'm1',
        name: 'Noon',
        type: 'NA',
        day: 'monday',
        time: '12:00 PM',
        lat: 1,
        lng: 2,
        street: '5 Oak Road',
      }),
    ).toEqual({
      id: 'm1',
      name: 'Noon',
      day: 'monday',
      time: '12:00 PM',
      format: 'Open Discussion',
      online: undefined,
      location: undefined,
      address: '',
      city: '',
      state: '',
      zip: '',
      link: '',
      type: 'NA',
      country: 'USA',
    });
  });

  it('hashes a meeting without an id', () => {
    const m = meetingFromRoute({
      id: '',
      name: 'Noon',
      type: 'NA',
      day: 'monday',
      time: '12:00 PM',
      city: 'Springfield',
    });
    expect(m.id).toBe(sha24('Noon|monday|12:00 PM||Springfield|||'));
  });
});

describe('defaultMeeting', () => {
  it('is a blank in-person meeting named and typed after the group', () => {
    expect(defaultMeeting('Serenity', 'NA')).toEqual({
      id: '',
      name: 'Serenity',
      day: '',
      time: '',
      format: 'Open Discussion',
      online: false,
      location: '',
      address: '',
      city: '',
      state: '',
      zip: '',
      link: '',
      type: 'NA',
    });
  });
});

describe('addedMeeting', () => {
  it('copies the first meeting, named after the group, with a hashed id', () => {
    const first = meeting({name: 'First', lat: 1, lng: 2, street: 'x'});
    expect(addedMeeting(first, 'Group', 'uid', new Date(0))).toEqual({
      ...meeting(),
      id: sha24('Group|monday|7:00 PM|||||'),
      name: 'Group',
    });
  });

  it('starts from blank AA values when there is no first meeting', () => {
    const m = addedMeeting(undefined, 'Group', 'uid', new Date(0));
    expect(m).toMatchObject({
      name: 'Group',
      day: '',
      time: '',
      format: 'Open Discussion',
      location: '',
      address: '',
      type: 'AA',
    });
    expect(m.online).toBeUndefined();
    expect(m.link).toBeUndefined();
  });
});

describe('meeting list edits', () => {
  it('sets one field, or merges several, on the meeting at an index', () => {
    const list = [meeting(), meeting({name: 'Two'})];
    const one = withMeetingUpdate(list, 1, 'day', 'friday');
    expect(one[1].day).toBe('friday');
    expect(one[0]).toBe(list[0]);
    expect(list[1].day).toBe('monday');
    const many = withMeetingUpdate(list, 0, {city: 'X', zip: '1'});
    expect(many[0]).toMatchObject({city: 'X', zip: '1', name: 'Serenity'});
  });

  it('removes a meeting without touching the original list', () => {
    const list = [meeting({name: 'A'}), meeting({name: 'B'})];
    expect(withoutMeeting(list, 0).map(m => m.name)).toEqual(['B']);
    expect(list).toHaveLength(2);
  });

  it('moves the index back only when it falls off the end', () => {
    expect(indexAfterRemoval(2, 2)).toBe(1);
    expect(indexAfterRemoval(1, 2)).toBe(1);
    expect(indexAfterRemoval(0, 1)).toBe(0);
  });

  it('gives an online meeting its link as the address', () => {
    expect(meetingAddress(meeting({online: true, link: 'L'}))).toBe('L');
    expect(meetingAddress(meeting())).toBe('1 Elm Street');
  });
});
