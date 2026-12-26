/**
 * StepTrackerScreen characterization: the 12-dot progress bar and the current
 * step card (label, statement, started date, complete button, badge).
 */
import {
  bareStrings,
  dots,
  hasText,
  icons,
  mockState,
  progressFixture,
  render,
  setUp,
  spinners,
  ts,
  texts,
  updateState,
} from '../../../__tests__/stepTrackerHarness';

setUp();

const GREY = '#E0E0E0';
const GREEN = '#4CAF50';
const BLUE = '#2196F3';
const STEP_1 =
  'We admitted we were powerless over our addiction — that our lives had become unmanageable.';
const STEP_3 =
  'Made a decision to turn our will and our lives over to the care of God as we understood God.';
const STEP_12 =
  'Having had a spiritual awakening as the result of these steps, we tried to carry this message to addicts, and to practice these principles in all our affairs.';

const done = (step: number) => ({
  step,
  completedAt: ts('2026-01-10T12:00:00.000Z'),
  durationDays: 3,
});

describe('progress bar', () => {
  it('ticks completed steps green, numbers the current step blue, greys the rest', async () => {
    const root = await render();
    const all = dots(root);
    expect(all).toHaveLength(12);
    expect(all[0]).toEqual({background: GREEN, text: '✓'});
    expect(all[1]).toEqual({background: GREEN, text: '✓'});
    expect(all[2]).toEqual({background: BLUE, text: '3'});
    all.slice(3).forEach(d => expect(d).toEqual({background: GREY, text: ''}));
    expect(hasText(root, '2 of 12 steps completed')).toBe(true);
  });

  it('shows the current step as completed, not current, once it is done', async () => {
    mockState.progress = progressFixture({
      currentStep: 2,
      completedSteps: [done(2)],
    });
    const root = await render();
    expect(dots(root)[1]).toEqual({background: GREEN, text: '✓'});
    expect(dots(root)[0]).toEqual({background: GREY, text: ''});
    expect(hasText(root, '1 of 12 steps completed')).toBe(true);
  });

  it('reads 0 of 12 with nothing completed', async () => {
    mockState.progress = progressFixture({currentStep: 1, completedSteps: []});
    const root = await render();
    expect(dots(root)[0]).toEqual({background: BLUE, text: '1'});
    expect(hasText(root, '0 of 12 steps completed')).toBe(true);
  });

  it('counts every completed record, even one outside 1-12', async () => {
    mockState.progress = progressFixture({
      currentStep: 12,
      completedSteps: [done(1), done(13)],
    });
    const root = await render();
    expect(dots(root).filter(d => d.text === '✓')).toHaveLength(1);
    expect(dots(root)[11]).toEqual({background: BLUE, text: '12'});
    expect(hasText(root, '2 of 12 steps completed')).toBe(true);
  });

  it('lights no current dot for a step outside 1-12', async () => {
    mockState.progress = progressFixture({currentStep: 13, completedSteps: []});
    const root = await render();
    expect(dots(root).every(d => d.background === GREY)).toBe(true);
  });
});

describe('current step card', () => {
  it('labels the step and prints its statement after the number', async () => {
    const root = await render();
    expect(hasText(root, 'Step 3')).toBe(true);
    expect(hasText(root, `3. ${STEP_3}`)).toBe(true);
    expect(hasText(root, '3. ')).toBe(true);
  });

  it('prints step 1 and step 12 statements', async () => {
    mockState.progress = progressFixture({currentStep: 1, completedSteps: []});
    const root = await render();
    expect(hasText(root, `1. ${STEP_1}`)).toBe(true);
    await updateState({progress: progressFixture({currentStep: 12})});
    expect(hasText(root, `12. ${STEP_12}`)).toBe(true);
  });

  it('prints an empty statement for a step outside 1-12', async () => {
    mockState.progress = progressFixture({currentStep: 0, completedSteps: []});
    const root = await render();
    expect(hasText(root, '0. ')).toBe(true);
    expect(texts(root)).toContain('Step 0');
    mockState.progress = progressFixture({currentStep: 13});
    expect(hasText(await render(), '13. ')).toBe(true);
  });

  it('uses step 1 when progress has no currentStep', async () => {
    mockState.progress = progressFixture({
      currentStep: undefined as unknown as number,
      completedSteps: [],
    });
    const root = await render();
    expect(hasText(root, `1. ${STEP_1}`)).toBe(true);
  });

  it('shows the start date when there is one', async () => {
    const root = await render();
    expect(hasText(root, 'Started: Mar 1, 2026')).toBe(true);
  });

  it('hides the start date when it is null or missing', async () => {
    mockState.progress = progressFixture({startedAt: null});
    const root = await render();
    expect(texts(root).some(t => t.startsWith('Started:'))).toBe(false);
    mockState.progress = progressFixture({startedAt: undefined});
    const other = await render();
    expect(texts(other).some(t => t.startsWith('Started:'))).toBe(false);
  });

  it('renders a falsy-number start date as a bare string (pre-existing)', async () => {
    mockState.progress = progressFixture({startedAt: 0});
    const root = await render();
    expect(bareStrings(root)).toContain('0');
  });

  it('offers "Mark Step N Complete" for an unfinished step', async () => {
    const root = await render();
    expect(hasText(root, 'Mark Step 3 Complete')).toBe(true);
    expect(hasText(root, 'Step Completed')).toBe(false);
    expect(spinners(root)).toHaveLength(0);
  });

  it('offers "Complete the Steps" on step 12', async () => {
    mockState.progress = progressFixture({currentStep: 12});
    const root = await render();
    expect(hasText(root, 'Complete the Steps')).toBe(true);
    expect(hasText(root, 'Mark Step 12 Complete')).toBe(false);
  });

  it('swaps the button for a badge and marks the label once the step is done', async () => {
    mockState.progress = progressFixture({
      currentStep: 2,
      completedSteps: [done(2)],
    });
    const root = await render();
    expect(hasText(root, 'Step 2 — Completed')).toBe(true);
    expect(hasText(root, 'Step Completed')).toBe(true);
    expect(hasText(root, 'Mark Step 2 Complete')).toBe(false);
    expect(icons(root)).toContain('checkmark-circle');
  });

  it('keeps the plain label on a completed step 12', async () => {
    mockState.progress = progressFixture({
      currentStep: 12,
      completedSteps: [done(12)],
    });
    const root = await render();
    expect(hasText(root, 'Step 12')).toBe(true);
    expect(hasText(root, 'Step 12 — Completed')).toBe(false);
    expect(hasText(root, 'Step Completed')).toBe(true);
    expect(hasText(root, 'Complete the Steps')).toBe(false);
  });

  it('shows no complete button but still the badge on the sponsor view', async () => {
    const root = await render({userId: 'fake-sponsee-uid'});
    expect(hasText(root, 'Mark Step 3 Complete')).toBe(false);
    mockState.progress = progressFixture({
      currentStep: 2,
      completedSteps: [done(2)],
    });
    const done2 = await render({userId: 'fake-sponsee-uid'});
    expect(hasText(done2, 'Step Completed')).toBe(true);
    expect(hasText(done2, 'Step 2 — Completed')).toBe(true);
  });
});
