import {
  DAY_CHIPS,
  DAY_CHIP_TO_FILTER,
  TYPE_CHIPS,
  calculateDistance,
  formatAddress,
  formatDayAndTime,
  getTodayDayName,
} from '../meetingFinderRules';
import type {Meeting} from '../../../../types';

const meeting = (overrides: Partial<Meeting> = {}) =>
  ({
    id: 'm1',
    name: 'Sunrise Group',
    day: 'monday',
    time: '19:00',
    address: '1 Main St',
    city: 'Springfield',
    state: 'IL',
    ...overrides,
  } as Meeting);

describe('meetingFinderRules chips', () => {
  it('lists Today then the weekdays, each mapped to its day name', () => {
    expect(DAY_CHIPS).toEqual([
      'Today',
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
    ]);
    expect(DAY_CHIPS.slice(1).map(c => DAY_CHIP_TO_FILTER[c])).toEqual([
      'sunday',
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
    ]);
  });

  it('maps Today to the local weekday at load', () => {
    expect(DAY_CHIP_TO_FILTER.Today).toBe(getTodayDayName());
  });

  it('names the local weekday', () => {
    const day = new Date().getDay();
    expect(getTodayDayName()).toBe(DAY_CHIP_TO_FILTER[DAY_CHIPS[day + 1]]);
  });

  it('offers All and the four searchable types, not Religious or Al-Anon', () => {
    expect(TYPE_CHIPS).toEqual([
      'All',
      'AA',
      'NA',
      'Celebrate Recovery',
      'IOP',
    ]);
  });
});

describe('formatDayAndTime', () => {
  it.each([
    ['19:00', 'Monday at 7:00 PM'],
    ['07:30:00', 'Monday at 7:30 AM'],
    ['7:05 PM', 'Monday at 7:05 PM'],
    ['00:00', 'Monday at 12:00 AM'],
  ])('formats %s as %s', (time, label) => {
    expect(formatDayAndTime(meeting({time}))).toBe(label);
  });

  it('says Time TBD with no time', () => {
    expect(formatDayAndTime(meeting({time: ''}))).toBe('Monday at Time TBD');
  });

  it('shows the time alone with no day', () => {
    expect(formatDayAndTime(meeting({day: undefined}))).toBe('7:00 PM');
  });

  it('shows Time TBD alone with neither', () => {
    expect(formatDayAndTime(meeting({day: undefined, time: undefined}))).toBe(
      'Time TBD',
    );
  });
});

describe('formatAddress', () => {
  it('puts the city line under the address', () => {
    expect(formatAddress(meeting())).toBe('1 Main St\nSpringfield, IL');
  });

  it('says Online for an online meeting, whatever its address', () => {
    expect(formatAddress(meeting({online: true}))).toBe('Online');
  });

  it('falls back to the street', () => {
    expect(formatAddress(meeting({address: '', street: '9 Elm Rd'}))).toBe(
      '9 Elm Rd\nSpringfield, IL',
    );
  });

  it('shows the city line alone, trimmed', () => {
    expect(formatAddress(meeting({address: '', state: ''}))).toBe(
      'Springfield',
    );
  });

  it('shows the address alone with no city or state', () => {
    expect(formatAddress(meeting({city: '', state: ''}))).toBe('1 Main St');
  });

  it('says Address TBD with nothing', () => {
    expect(formatAddress(meeting({address: '  ', city: '', state: ''}))).toBe(
      'Address TBD',
    );
  });
});

describe('calculateDistance', () => {
  const origin = {lat: 40, lng: -75};

  it('gives great-circle miles to one decimal', () => {
    expect(calculateDistance(meeting({lat: 40.1, lng: -75}), origin)).toBe(
      '6.9 mi',
    );
    expect(calculateDistance(meeting({lat: 30.27, lng: -97.74}), origin)).toBe(
      '1444.3 mi',
    );
  });

  it('gives 0.0 mi at the origin', () => {
    expect(calculateDistance(meeting({lat: 40, lng: -75}), origin)).toBe(
      '0.0 mi',
    );
  });

  it('gives nothing with no origin', () => {
    expect(calculateDistance(meeting({lat: 40.1, lng: -75}), null)).toBe('');
  });

  it('gives nothing when either coordinate is missing or 0', () => {
    expect(calculateDistance(meeting({lat: undefined, lng: -75}), origin)).toBe(
      '',
    );
    expect(calculateDistance(meeting({lat: 40, lng: undefined}), origin)).toBe(
      '',
    );
    expect(calculateDistance(meeting({lat: 0, lng: -75}), origin)).toBe('');
    expect(calculateDistance(meeting({lat: 40, lng: 0}), origin)).toBe('');
  });
});
