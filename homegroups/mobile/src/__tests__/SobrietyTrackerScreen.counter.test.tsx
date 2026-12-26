import {
  iconNames,
  mockGoBack,
  mockPopTo,
  one,
  press,
  render,
  setUp,
  startedAgo,
  texts,
  withStartDate,
} from './sobrietyTrackerHarness';

// The counter card, the three stat tiles and the header.
setUp();

describe('SobrietyTrackerScreen counter', () => {
  it('shows whole days, the leftover hours and minutes, and the start date', async () => {
    const start = startedAgo(45, 3, 7);
    withStartDate(start);
    const root = await render();

    const counter = one(root, 'sobriety-counter-section');
    expect(texts(counter)).toEqual([
      'Your Sobriety',
      '45',
      'Days',
      '3 hours, 7 minutes',
      `Since ${new Date(start).toLocaleDateString()}`,
    ]);
    expect(texts(one(root, 'sobriety-days-count'))).toEqual(['45']);
  });

  it('counts a start less than a day ago as 0 days', async () => {
    withStartDate(startedAgo(0, 5, 59));
    const root = await render();

    expect(texts(one(root, 'sobriety-counter-section'))).toContain(
      '5 hours, 59 minutes',
    );
    expect(texts(one(root, 'sobriety-days-count'))).toEqual(['0']);
  });

  it('drops seconds rather than rounding them', async () => {
    withStartDate(
      new Date(Date.parse(startedAgo(2, 0, 1)) - 59 * 1000).toISOString(),
    );
    const root = await render();

    expect(texts(one(root, 'sobriety-counter-section'))).toContain(
      '0 hours, 1 minutes',
    );
  });
});

describe('SobrietyTrackerScreen stats', () => {
  it.each([
    // days, saved ($10 a day), health (days / 3), energy (days / 2)
    [0, '$0', '0%', '0%'],
    [45, '$450', '15%', '22%'],
    [199, '$1990', '66%', '99%'],
    [250, '$2500', '83%', '100%'],
    [400, '$4000', '100%', '100%'],
  ])(
    'at %s days reads %s saved, %s health, %s energy',
    async (days, saved, health, energy) => {
      withStartDate(startedAgo(days, 1));
      const root = await render();

      const stats = one(root, 'sobriety-stats-section');
      expect(texts(stats)).toEqual([
        saved,
        'Saved',
        health,
        'Health',
        energy,
        'Energy',
      ]);
      expect(iconNames(stats)).toEqual([
        'cash',
        'heart-pulse',
        'battery-charging',
      ]);
    },
  );
});

describe('SobrietyTrackerScreen header', () => {
  it('shows the title twice: in the fixed header and atop the scroll view', async () => {
    withStartDate(startedAgo(45));
    const root = await render();

    expect(texts(root).filter(t => t === 'Sobriety Tracker')).toHaveLength(2);
    expect(one(root, 'sobriety-tracker-screen')).toBeTruthy();
    expect(iconNames(one(root, 'sobriety-tracker-back-button'))).toEqual([
      'arrow-left',
    ]);
  });

  it('the back button goes back', async () => {
    withStartDate(startedAgo(45));
    const root = await render();

    await press(root, 'sobriety-tracker-back-button');

    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockPopTo).not.toHaveBeenCalled();
  });
});
