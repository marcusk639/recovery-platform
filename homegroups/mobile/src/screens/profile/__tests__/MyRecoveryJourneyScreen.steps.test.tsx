/**
 * MyRecoveryJourneyScreen: the step work card, the highlights' step count,
 * and every navigation link.
 */
import {
  byTestID,
  hasText,
  mockNavigate,
  pressID,
  render,
  seedSteps,
  setUp,
  styleOf,
  texts,
  ts,
} from '../../../__tests__/myRecoveryJourneyHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-06-16T15:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

/** Each circle as 'done' | 'current' | 'todo', from its styles. */
const circles = (root: Root) =>
  Array.from({length: 12}, (_, i) => {
    const node = byTestID(root, `step-circle-${i + 1}`)[0];
    const bg = styleOf(node).backgroundColor;
    return bg === '#7B1FA2' ? 'done' : bg === '#CE93D8' ? 'current' : 'todo';
  });
const circleTextColors = (root: Root) =>
  Array.from(
    {length: 12},
    (_, i) =>
      styleOf(
        byTestID(root, `step-circle-${i + 1}`)[0].findByType('Text' as any),
      ).color,
  );
const startedText = (root: Root) =>
  texts(root).filter(t => t.startsWith('Started Step'));
const rep = (n: number, v: string) => Array.from({length: n}, () => v);

describe('step progress', () => {
  it('marks steps before the current one done and the current one current', async () => {
    seedSteps({currentStep: 5});

    const root = await render();

    expect(hasText(root, 'Step 5 of 12')).toBe(true);
    expect(circles(root)).toEqual([
      ...rep(4, 'done'),
      'current',
      ...rep(7, 'todo'),
    ]);
    expect(circleTextColors(root)).toEqual([
      ...rep(5, '#FFFFFF'),
      ...rep(7, '#9E9E9E'),
    ]);
    const todo = styleOf(byTestID(root, 'step-circle-6')[0]);
    expect(todo.borderColor).toBe('#E0E0E0');
    expect(styleOf(byTestID(root, 'step-circle-5')[0]).borderColor).toBe(
      '#7B1FA2',
    );
    expect(hasText(root, 'Steps completed: 4 of 12')).toBe(true);
  });

  it('has nothing done on step 1', async () => {
    seedSteps({currentStep: 1});

    const root = await render();

    expect(circles(root)).toEqual(['current', ...rep(11, 'todo')]);
    expect(hasText(root, 'Steps completed: 0 of 12')).toBe(true);
  });

  it('has eleven done on step 12', async () => {
    seedSteps({currentStep: 12});

    const root = await render();

    expect(circles(root)).toEqual([...rep(11, 'done'), 'current']);
    expect(hasText(root, 'Steps completed: 11 of 12')).toBe(true);
  });

  it('marks all twelve done past step 12', async () => {
    seedSteps({currentStep: 13});

    const root = await render();

    expect(hasText(root, 'Step 13 of 12')).toBe(true);
    expect(circles(root)).toEqual(rep(12, 'done'));
    expect(hasText(root, 'Steps completed: 12 of 12')).toBe(true);
  });

  it.each([{currentStep: 0}, {currentStep: null}, {}])(
    'shows step 0 with nothing marked for %p',
    async data => {
      seedSteps(data);

      const root = await render();

      expect(hasText(root, 'Step 0 of 12')).toBe(true);
      expect(circles(root)).toEqual(rep(12, 'todo'));
      expect(hasText(root, 'Steps completed: 0 of 12')).toBe(true);
    },
  );
});

describe('when the current step started', () => {
  it('says how many whole days ago, from a Timestamp', async () => {
    seedSteps({currentStep: 5, stepStartDate: ts(ago(10 * DAY))});

    const root = await render();

    expect(startedText(root)).toEqual(['Started Step 5 10 days ago']);
  });

  it('accepts an ISO string and floors a partial day', async () => {
    seedSteps({currentStep: 3, stepStartDate: ago(10 * DAY - 60 * 1000)});

    const root = await render();

    expect(startedText(root)).toEqual(['Started Step 3 9 days ago']);
  });

  it('says 0 days ago for a start today', async () => {
    seedSteps({currentStep: 2, stepStartDate: ts(ago(60 * 1000))});

    const root = await render();

    expect(startedText(root)).toEqual(['Started Step 2 0 days ago']);
  });

  it('shows a negative count for a start in the future', async () => {
    seedSteps({currentStep: 2, stepStartDate: ts(ago(-12 * 60 * 60 * 1000))});

    const root = await render();

    expect(startedText(root)).toEqual(['Started Step 2 -1 days ago']);
  });

  it('hides the line on step 0 even with a start date', async () => {
    seedSteps({currentStep: 0, stepStartDate: ts(ago(3 * DAY))});

    const root = await render();

    expect(startedText(root)).toEqual([]);
  });

  it('hides the line without a start date', async () => {
    seedSteps({currentStep: 4});

    const root = await render();

    expect(startedText(root)).toEqual([]);
  });
});

describe('navigation', () => {
  it.each([
    ['sobriety-tracker-link', 'SobrietyTracker', 'View Sobriety Tracker →'],
    ['check-in-streak-link', 'CheckInStreak', 'View Check-In Streak →'],
    ['step-tracker-link', 'StepTracker', 'Open Step Tracker →'],
    ['gratitude-journal-link', 'GratitudeJournal', 'Open Gratitude Journal →'],
  ])('%s opens %s', async (id, route, label) => {
    const root = await render();

    expect(texts(byTestID(root, id)[0])).toEqual([label]);
    await pressID(root, id);

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(route);
  });

  it.each(Array.from({length: 12}, (_, i) => i + 1))(
    'step circle %i opens the step tracker',
    async step => {
      seedSteps({currentStep: 6});
      const root = await render();

      await pressID(root, `step-circle-${step}`);

      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith('StepTracker');
    },
  );

  it('navigates nowhere on mount', async () => {
    await render();

    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
