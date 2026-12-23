import {
  act,
  advance,
  has,
  logSpies,
  medallionScrolls,
  mockDispatch,
  mockState,
  NOW,
  one,
  press,
  render,
  setUp,
  startedAgo,
  texts,
  updateUserData,
  WINDOW_WIDTH,
  withStartDate,
} from './sobrietyTrackerHarness';

// What the screen does when the stored user changes after mount, and that it
// never dispatches or logs anything.
setUp();

const days = (root: Awaited<ReturnType<typeof render>>) =>
  texts(one(root, 'sobriety-days-count'))[0];

describe('SobrietyTrackerScreen when the user changes', () => {
  it('recomputes everything when the sobriety date changes', async () => {
    withStartDate(startedAgo(45, 1));
    const root = await render();
    await advance(300);

    await updateUserData({
      ...mockState.userData,
      sobrietyStartDate: startedAgo(100, 1),
    });

    expect(days(root)).toBe('100');
    expect(texts(one(root, 'sobriety-progress-section'))).toEqual([
      'Progress to Next Milestone',
      '90 Days',
      '6 Months',
      '80 days to go!',
    ]);
    await advance(300);
    expect(medallionScrolls(root)).toEqual([
      [{x: 1 * WINDOW_WIDTH * 0.5, animated: true}],
      [{x: 3 * WINDOW_WIDTH * 0.5, animated: true}],
    ]);
  });

  it('keeps the old count when other fields change on a later day', async () => {
    const start = startedAgo(45, 1);
    withStartDate(start);
    const root = await render();

    act(() => {
      jest.setSystemTime(new Date(NOW.getTime() + 3 * 24 * 60 * 60 * 1000));
    });
    await updateUserData({...mockState.userData, displayName: 'Sam Q.'});

    expect(days(root)).toBe('45');
  });

  it('shows the set-a-date prompt when the date is cleared', async () => {
    withStartDate(startedAgo(45, 1));
    const root = await render();

    await updateUserData({...mockState.userData, sobrietyStartDate: null});

    expect(texts(root)).toContain('No Sobriety Date Set');
    expect(has(root, 'sobriety-tracker-screen')).toBe(false);
  });

  it('starts tracking when a date is set after mount', async () => {
    const root = await render();

    await updateUserData({id: 'user1', sobrietyStartDate: startedAgo(60, 1)});

    expect(days(root)).toBe('60');
    await advance(500);
    expect(has(root, 'sobriety-celebration-modal-60days')).toBe(true);
  });
});

describe('SobrietyTrackerScreen side effects', () => {
  it('dispatches nothing and logs nothing on any path', async () => {
    const noDate = await render();
    await press(noDate, 'Go to Profile');

    withStartDate(startedAgo(30, 2));
    const root = await render();
    await advance(2000);
    await press(root, 'sobriety-medallion-1day');
    await press(root, 'sobriety-celebration-close-button');
    await press(root, 'sobriety-tracker-back-button');
    await updateUserData({
      ...mockState.userData,
      sobrietyStartDate: startedAgo(2000),
    });
    await advance(2000);

    expect(mockDispatch).not.toHaveBeenCalled();
    for (const [name, spy] of Object.entries(logSpies)) {
      expect([name, spy.mock.calls]).toEqual([name, []]);
    }
  });
});
