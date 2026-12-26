import {
  advance,
  flat,
  has,
  medallionChip,
  one,
  press,
  render,
  setUp,
  startedAgo,
  texts,
  withStartDate,
} from './sobrietyTrackerHarness';

// On the exact day a milestone is reached the screen opens a celebration
// overlay half a second after loading, and the new medallion is enlarged.
setUp();

describe('SobrietyTrackerScreen celebration', () => {
  it('opens 500ms after loading on the day a milestone is reached', async () => {
    withStartDate(startedAgo(30, 2));
    const root = await render();

    await advance(499);
    expect(has(root, 'sobriety-celebration-modal-30days')).toBe(false);
    await advance(1);
    expect(has(root, 'sobriety-celebration-modal-30days')).toBe(true);
  });

  it('congratulates with the milestone label, days and description', async () => {
    withStartDate(startedAgo(30, 2));
    const root = await render();
    await advance(500);

    expect(texts(one(root, 'sobriety-celebration-modal-30days'))).toEqual([
      '🎉 Celebration Animation 🎉',
      'Congratulations!',
      "You've reached 30 Days of sobriety!",
      '30 Days',
      '30 Days',
      'The beginning of a new life. One month at a time.',
      'Continue',
    ]);
  });

  it.each([
    [1, '1day', "You've reached 24 Hours of sobriety!"],
    [365, '1year', "You've reached 1 Year of sobriety!"],
    [1825, '5years', "You've reached 5 Years of sobriety!"],
  ])('opens at %s days for %s', async (days, key, subtitle) => {
    withStartDate(startedAgo(days, 2));
    const root = await render();
    await advance(500);

    expect(texts(one(root, `sobriety-celebration-modal-${key}`))).toContain(
      subtitle,
    );
  });

  it.each([0, 29, 31, 2000])('stays closed at %s days', async days => {
    withStartDate(startedAgo(days, 2));
    const root = await render();
    await advance(2000);

    expect(texts(root)).not.toContain('Congratulations!');
  });

  it('Continue closes it', async () => {
    withStartDate(startedAgo(30, 2));
    const root = await render();
    await advance(500);

    await press(root, 'sobriety-celebration-close-button');

    expect(has(root, 'sobriety-celebration-modal-30days')).toBe(false);
    expect(texts(root)).not.toContain('Congratulations!');
    expect(has(root, 'sobriety-tracker-screen')).toBe(true);
  });

  it('enlarges the newly earned medallion, before and after the overlay', async () => {
    withStartDate(startedAgo(30, 2));
    const root = await render();

    expect(flat(medallionChip(root, '30days')).transform).toEqual([
      {scale: 1.1},
    ]);
    expect(flat(medallionChip(root, '1day')).transform).toEqual([{scale: 1}]);
    await advance(500);
    await press(root, 'sobriety-celebration-close-button');
    expect(flat(medallionChip(root, '30days')).transform).toEqual([
      {scale: 1.1},
    ]);
  });

  it('shows the milestone colour on the celebration medallion', async () => {
    withStartDate(startedAgo(365, 2));
    const root = await render();
    await advance(500);

    const modal = one(root, 'sobriety-celebration-modal-1year');
    const medal = modal.find(
      n =>
        typeof n.type === 'string' &&
        flat(n).borderWidth === 5 &&
        flat(n).width === 120,
    );
    expect(flat(medal).backgroundColor).toBe('#FFD700');
  });
});
