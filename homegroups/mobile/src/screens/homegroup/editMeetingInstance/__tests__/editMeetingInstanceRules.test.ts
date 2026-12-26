/**
 * Pure rules behind EditMeetingInstanceScreen: the check-in window, the
 * form/instance mapping, the step filter, and local date/time edits (in
 * pinned zones, so the results hold under any host TZ).
 */
import {
  installZoneShims,
  localDate,
  setNow,
  useZone,
} from '../../../../__tests__/editMeetingInstanceZone';
import {
  formFromInstance,
  instanceUpdates,
  isAcceptedStepInput,
  isWithinCheckInWindow,
  stepToSave,
  withDateOf,
  withTimeOf,
} from '../editMeetingInstanceRules';

const AT = new Date('2027-01-20T19:00:00.000Z');
const MIN = 60 * 1000;

beforeEach(() => {
  installZoneShims();
  useZone('America/Chicago');
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('isWithinCheckInWindow', () => {
  it.each([
    [-30 * MIN - 1, false],
    [-30 * MIN, true],
    [0, true],
    [30 * MIN, true],
    [30 * MIN + 1, false],
  ])('now at %p ms from the start: %p', (offset, inside) => {
    setNow(new Date(AT.getTime() + offset));

    expect(isWithinCheckInWindow(AT)).toBe(inside);
  });
});

describe('formFromInstance', () => {
  it('is empty and off, at now, without an instance', () => {
    setNow(AT);

    expect(formFromInstance(undefined)).toStrictEqual({
      scheduledAt: AT,
      location: '',
      address: '',
      city: '',
      state: '',
      zip: '',
      locationName: '',
      isOnline: false,
      link: '',
      onlineNotes: '',
      isCancelled: false,
      instanceNotice: '',
      isPublic: false,
      currentStep: '',
    });
  });

  it("copies the instance's fields and stringifies the step", () => {
    const form = formFromInstance({
      scheduledAt: AT,
      location: 'l',
      address: 'a',
      city: 'c',
      state: 's',
      zip: 'z',
      locationName: 'n',
      isOnline: true,
      link: 'k',
      onlineNotes: 'o',
      isCancelled: true,
      instanceNotice: 'i',
      isPublic: true,
      currentStep: 0,
    } as any);

    expect(form).toMatchObject({
      scheduledAt: AT,
      location: 'l',
      isOnline: true,
      link: 'k',
      isCancelled: true,
      isPublic: true,
      currentStep: '0',
    });
  });

  it('turns null link, notes, notice and isPublic into empty and off', () => {
    const form = formFromInstance({
      scheduledAt: AT,
      link: null,
      onlineNotes: null,
      instanceNotice: null,
      isPublic: null,
      currentStep: null,
    } as any);

    expect(form).toMatchObject({
      link: '',
      onlineNotes: '',
      instanceNotice: '',
      isPublic: false,
      currentStep: '',
    });
  });
});

describe('instanceUpdates', () => {
  it('sends empty address fields as undefined and empty text as null', () => {
    setNow(AT);

    expect(instanceUpdates(formFromInstance(undefined))).toStrictEqual({
      scheduledAt: AT,
      location: undefined,
      address: undefined,
      city: undefined,
      state: undefined,
      zip: undefined,
      locationName: undefined,
      isOnline: false,
      link: null,
      onlineNotes: null,
      isCancelled: false,
      instanceNotice: null,
      isPublic: false,
    });
  });

  it('leaves out the step', () => {
    setNow(AT);
    const form = {...formFromInstance(undefined), currentStep: '4'};

    expect('currentStep' in instanceUpdates(form)).toBe(false);
  });
});

describe('the step', () => {
  it.each([
    ['1', 1],
    ['12', 12],
    ['1a', 1],
    ['', null],
    ['0', null],
    ['13', null],
    ['x', null],
  ])('saves %p as %p', (step, saved) => {
    expect(stepToSave(step)).toBe(saved);
  });

  it.each([
    ['', true],
    ['1', true],
    ['12', true],
    ['3.', true],
    ['0', false],
    ['13', false],
    ['-1', false],
    ['a', false],
  ])('the field accepts %p: %p', (text, accepted) => {
    expect(isAcceptedStepInput(text)).toBe(accepted);
  });
});

describe('local date and time edits', () => {
  it('withDateOf keeps the local time on the picked local day (Tokyo)', () => {
    useZone('Asia/Tokyo');
    const moved = withDateOf(
      localDate('2027-01-21T04:00'),
      localDate('2027-02-01T12:00'),
    );

    expect(moved.toISOString()).toBe('2027-01-31T19:00:00.000Z');
  });

  it('withDateOf moves a time skipped by spring-forward an hour later', () => {
    const moved = withDateOf(
      localDate('2027-03-07T02:30'),
      localDate('2027-03-14T12:00'),
    );

    expect(moved.toISOString()).toBe('2027-03-14T08:30:00.000Z');
  });

  it('withTimeOf keeps the local day, seconds and milliseconds', () => {
    const moved = withTimeOf(
      new Date('2027-01-20T19:00:30.250Z'),
      new Date('2027-05-01T01:45:00.000Z'),
    );

    expect(moved.toISOString()).toBe('2027-01-21T02:45:30.250Z');
  });

  it('neither edit mutates its inputs', () => {
    const base = new Date(AT);
    const picked = localDate('2027-02-01T08:00');
    withDateOf(base, picked);
    withTimeOf(base, picked);

    expect(base.toISOString()).toBe(AT.toISOString());
  });
});
