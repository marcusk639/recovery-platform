import {
  has,
  iconNames,
  mockGoBack,
  mockNavigate,
  mockPopTo,
  mockState,
  press,
  render,
  setUp,
  texts,
  withStartDate,
} from './sobrietyTrackerHarness';

// With no sobriety date the screen shows a prompt that sends the member back
// to the profile stack root instead of the tracker.
setUp();

describe('SobrietyTrackerScreen without a sobriety date', () => {
  it.each([
    ['no user data', () => (mockState.userData = null)],
    ['no sobriety date', () => withStartDate(undefined)],
    ['an empty sobriety date', () => withStartDate('')],
  ])('shows the set-a-date prompt for %s', async (_label, arrange) => {
    arrange();
    const root = await render();

    expect(texts(root)).toEqual([
      'No Sobriety Date Set',
      'Add your sobriety date in your profile to start tracking your progress and unlocking achievements.',
      'Go to Profile',
    ]);
    expect(iconNames(root)).toEqual(['calendar-question']);
  });

  it('renders none of the tracker', async () => {
    const root = await render();

    for (const id of [
      'sobriety-tracker-screen',
      'sobriety-tracker-back-button',
      'sobriety-counter-section',
      'sobriety-medallion-scrollview',
    ]) {
      expect(has(root, id)).toBe(false);
    }
    expect(texts(root)).not.toContain('Loading your sobriety journey...');
  });

  it('Go to Profile pops back to ProfileMain', async () => {
    const root = await render();

    await press(root, 'Go to Profile');

    expect(mockPopTo).toHaveBeenCalledTimes(1);
    expect(mockPopTo).toHaveBeenCalledWith('ProfileMain');
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
