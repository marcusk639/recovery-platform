/**
 * MyRecoveryJourneyScreen: loading, the four reads, read failures and the
 * empty states.
 */
import {
  ATTENDANCE_PATH,
  GRATITUDE_PATH,
  STEP_PATH,
  USER_PATH,
  achieved,
  alertCalls,
  failNext,
  getOpLog,
  has,
  hasText,
  iconNames,
  mount,
  ofType,
  render,
  setClock,
  setCurrentUser,
  setUp,
  settle,
  texts,
} from '../../../__tests__/myRecoveryJourneyHarness';

setUp();

describe('while loading', () => {
  it('shows the spinner and message, not the journey', () => {
    const root = mount();

    const spinner = ofType(root, 'ActivityIndicator')[0];
    expect(spinner.props.size).toBe('large');
    expect(spinner.props.color).toBe('#1976D2');
    expect(texts(root)).toEqual(['Loading your journey...']);
    expect(has(root, 'my-recovery-journey-scroll')).toBe(false);
  });

  it('replaces the spinner with the journey once the reads settle', async () => {
    const root = mount();
    await settle();

    expect(ofType(root, 'ActivityIndicator')).toHaveLength(0);
    expect(has(root, 'my-recovery-journey-scroll')).toBe(true);
  });

  it('stays on the spinner and reads nothing when signed out', async () => {
    setCurrentUser(null);

    const root = await render();

    expect(hasText(root, 'Loading your journey...')).toBe(true);
    expect(has(root, 'my-recovery-journey-scroll')).toBe(false);
    expect(getOpLog()).toEqual([]);
  });
});

describe('the reads', () => {
  it('reads the user, step progress, this year of gratitude and attendance', async () => {
    await render();

    expect(getOpLog()).toEqual([
      {op: 'get', path: USER_PATH},
      {op: 'get', path: STEP_PATH},
      {
        op: 'getDocs',
        path: GRATITUDE_PATH,
        constraints: [['where', 'date', '>=', '2026-01-01']],
      },
      {
        op: 'getDocs',
        path: ATTENDANCE_PATH,
        constraints: [
          ['where', 'scheduledAt', '>=', new Date('2026-01-01T00:00:00Z')],
        ],
      },
    ]);
  });

  it('starts the year at local midnight on 1 January', async () => {
    setClock('2026-06-16T15:00:00Z', 'Asia/Tokyo');

    await render();

    const [, , , attendance] = getOpLog();
    expect(attendance.constraints).toEqual([
      ['where', 'scheduledAt', '>=', new Date('2025-12-31T15:00:00Z')],
    ]);
  });

  it('reads each source once, on mount only', async () => {
    const root = await render();
    await settle();

    expect(getOpLog()).toHaveLength(4);
    expect(has(root, 'my-recovery-journey-scroll')).toBe(true);
  });
});

describe('when the user read fails', () => {
  it('alerts the error message and shows the empty state', async () => {
    failNext('get', new Error('quota exceeded'), USER_PATH);

    const root = await render();

    expect(alertCalls()).toEqual([['Error', 'quota exceeded']]);
    expect(texts(root)).toEqual(['No recovery data found.']);
    expect(iconNames(root)).toEqual(['account-off']);
    const icon = ofType(root, 'Icon')[0];
    expect(icon.props.size).toBe(48);
    expect(icon.props.color).toBe('#BDBDBD');
    expect(ofType(root, 'ActivityIndicator')).toHaveLength(0);
  });

  it('falls back to a generic message for an empty message', async () => {
    failNext('get', new Error(''), USER_PATH);

    await render();

    expect(alertCalls()).toEqual([
      ['Error', 'Failed to load recovery journey data.'],
    ]);
  });

  it('falls back to a generic message for an error without one', async () => {
    failNext('get', {code: 'unavailable'}, USER_PATH);

    await render();

    expect(alertCalls()).toEqual([
      ['Error', 'Failed to load recovery journey data.'],
    ]);
  });
});

describe('when another read fails', () => {
  it.each([
    ['step progress', 'get', STEP_PATH],
    ['gratitude', 'getDocs', GRATITUDE_PATH],
    ['attendance', 'getDocs', ATTENDANCE_PATH],
  ] as const)(
    'treats failed %s as empty, without an alert',
    async (_name, op, path) => {
      failNext(op, new Error('denied'), path);

      const root = await render();

      expect(alertCalls()).toEqual([]);
      expect(has(root, 'my-recovery-journey-scroll')).toBe(true);
      expect(hasText(root, 'Step 0 of 12')).toBe(true);
      expect(hasText(root, 'No meeting attendance data yet.')).toBe(true);
    },
  );
});

describe('with no data at all', () => {
  it('shows zeros everywhere and no sobriety date', async () => {
    const root = await render();

    expect(alertCalls()).toEqual([]);
    expect(texts(root)).toEqual([
      'My Sobriety',
      '0 Days',
      '30d',
      '60d',
      '90d',
      '180d',
      '1yr',
      '2yr',
      '3yr',
      'View Sobriety Tracker →',
      'Meetings Attended',
      '0',
      'This year',
      'No meeting attendance data yet.',
      'Current streak: 0 days',
      '0 days',
      'Longest: 0 days',
      '0 days',
      'View Check-In Streak →',
      'Step Work',
      'Step 0 of 12',
      ...Array.from({length: 12}, (_, i) => String(i + 1)),
      'Open Step Tracker →',
      'Gratitude Journal',
      '0',
      'Entries this year',
      'None',
      'Last entry',
      'Open Gratitude Journal →',
      'Recovery Highlights',
      'Longest streak: 0 days',
      '0 days',
      'Steps completed: 0 of 12',
      '0 of 12',
      'Gratitude entries: 0 this year',
      '0 this year',
    ]);
    expect(achieved(root)).toEqual([]);
    expect(ofType(root, 'VictoryChart')).toHaveLength(0);
  });

  it('shows each card header icon in order', async () => {
    const root = await render();

    expect(iconNames(root)).toEqual([
      'calendar-check',
      'stairs',
      'heart',
      'trophy',
      'trophy-outline',
      'star-outline',
      'heart-outline',
    ]);
  });
});
