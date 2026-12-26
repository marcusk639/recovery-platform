import {
  advance,
  has,
  one,
  progressWidth,
  render,
  setUp,
  startedAgo,
  texts,
  withStartDate,
} from './sobrietyTrackerHarness';

// The progress card: the bar to the next milestone, its end labels and the
// days still to go, plus the Next Milestone card under the medallions.
setUp();

const progressTexts = async (days: number) => {
  withStartDate(startedAgo(days, 1));
  const root = await render();
  return {root, section: texts(one(root, 'sobriety-progress-section'))};
};

describe('SobrietyTrackerScreen progress to the next milestone', () => {
  it.each([
    [1, '24 Hours', '30 Days', '29 days to go!'],
    [45, '30 Days', '60 Days', '15 days to go!'],
    [100, '90 Days', '6 Months', '80 days to go!'],
    [400, '1 Year', '18 Months', '145 days to go!'],
    [1500, '4 Years', '5 Years', '325 days to go!'],
  ])('at %s days runs from %s to %s', async (days, from, to, toGo) => {
    const {section} = await progressTexts(days);

    expect(section).toEqual(['Progress to Next Milestone', from, to, toGo]);
  });

  it('before the first day still runs from 24 Hours, but counts to 30 Days', async () => {
    const {root, section} = await progressTexts(0);

    expect(section).toEqual([
      'Progress to Next Milestone',
      '24 Hours',
      '30 Days',
      '30 days to go!',
    ]);
    expect(texts(one(root, 'sobriety-days-to-go'))).toEqual(['30 days to go!']);
  });

  it('past the last milestone reads Beyond! with no days to go', async () => {
    const {root, section} = await progressTexts(2000);

    expect(section).toEqual([
      'Progress to Next Milestone',
      '5 Years',
      'Beyond!',
    ]);
    expect(has(root, 'sobriety-days-to-go')).toBe(false);
  });
});

describe('SobrietyTrackerScreen progress bar', () => {
  it('animates from empty to the share of the gap covered over 1.5s', async () => {
    withStartDate(startedAgo(45, 1));
    const root = await render();

    expect(progressWidth(root)).toBe('0%');
    await advance(700);
    const midway = parseFloat(progressWidth(root));
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(50);
    await advance(900);
    expect(progressWidth(root)).toBe('50%');
  });

  it('finishes filling at 1500ms, not before', async () => {
    withStartDate(startedAgo(45, 1));
    const root = await render();

    await advance(1450);
    expect(parseFloat(progressWidth(root))).toBeLessThan(50);
    await advance(50);
    expect(progressWidth(root)).toBe('50%');
  });

  it.each([
    [100, (100 - 90) / (180 - 90)],
    [1500, (1500 - 1460) / (1825 - 1460)],
  ])('at %s days fills to the covered share', async (days, share) => {
    withStartDate(startedAgo(days, 1));
    const root = await render();
    await advance(1600);

    expect(parseFloat(progressWidth(root))).toBeCloseTo(share * 100, 5);
  });

  it('before the first day animates to a negative, unclamped width', async () => {
    withStartDate(startedAgo(0, 1));
    const root = await render();
    await advance(1600);

    expect(parseFloat(progressWidth(root))).toBeCloseTo(-100 / 29, 5);
  });

  it('past the last milestone is full at once, without animating', async () => {
    withStartDate(startedAgo(2000, 1));
    const root = await render();

    expect(progressWidth(root)).toBe('100%');
  });
});

describe('SobrietyTrackerScreen next milestone card', () => {
  it('names the next milestone, its days and its description', async () => {
    withStartDate(startedAgo(45, 1));
    const root = await render();

    const all = texts(root);
    const at = all.indexOf('Next Milestone');
    expect(all.slice(at)).toEqual([
      'Next Milestone',
      '60 Days - 60 days',
      'Two months of dedication and growing stronger each day.',
    ]);
  });

  it('is gone past the last milestone', async () => {
    withStartDate(startedAgo(2000, 1));
    const root = await render();

    expect(texts(root)).not.toContain('Next Milestone');
  });
});
