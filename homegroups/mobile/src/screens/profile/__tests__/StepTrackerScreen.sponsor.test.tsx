/**
 * StepTrackerScreen characterization: the Sponsor Sharing card and its switch,
 * which calls grantSponsorStepAccess and reloads progress.
 */
import {Alert} from 'react-native';
import {
  act,
  flush,
  hasText,
  loadStepProgress,
  mockCallable,
  mockDispatch,
  mockHttpsCallable,
  mockState,
  progressFixture,
  render,
  setUp,
  spinners,
  sponsorSwitch,
  toggleSponsor,
  updateState,
} from '../../../__tests__/stepTrackerHarness';

setUp();

const NO_SPONSOR =
  'Set a sponsor through the Sponsorship section to enable sharing.';

describe('card', () => {
  it('offers the switch when a sponsor is set', async () => {
    const root = await render();
    expect(hasText(root, 'Sponsor Sharing')).toBe(true);
    expect(hasText(root, 'Share with your sponsor')).toBe(true);
    expect(
      hasText(
        root,
        'Your sponsor will be able to view your step progress and notes.',
      ),
    ).toBe(true);
    const s = sponsorSwitch(root)!;
    expect(s.props.value).toBe(false);
    expect(s.props.thumbColor).toBe('#FFFFFF');
    expect(s.props.trackColor).toEqual({false: '#E0E0E0', true: '#90CAF9'});
    expect(hasText(root, NO_SPONSOR)).toBe(false);
  });

  it('starts on, with a blue thumb, when access is allowed', async () => {
    mockState.progress = progressFixture({allowSponsorAccess: true});
    const root = await render();
    expect(sponsorSwitch(root)!.props.value).toBe(true);
    expect(sponsorSwitch(root)!.props.thumbColor).toBe('#2196F3');
  });

  it('explains how to set a sponsor when there is none', async () => {
    mockState.progress = progressFixture({sponsorId: undefined});
    const root = await render();
    expect(hasText(root, NO_SPONSOR)).toBe(true);
    expect(sponsorSwitch(root)).toBeUndefined();
    expect(hasText(root, 'Share with your sponsor')).toBe(false);
  });

  it('treats an empty sponsor id as no sponsor', async () => {
    mockState.progress = progressFixture({sponsorId: ''});
    const root = await render();
    expect(hasText(root, NO_SPONSOR)).toBe(true);
    expect(sponsorSwitch(root)).toBeUndefined();
  });

  it('is hidden on the sponsor view', async () => {
    const root = await render({userId: 'fake-sponsee-uid'});
    expect(hasText(root, 'Sponsor Sharing')).toBe(false);
    expect(sponsorSwitch(root)).toBeUndefined();
  });

  it('follows the store when progress changes', async () => {
    const root = await render();
    await updateState({progress: progressFixture({allowSponsorAccess: true})});
    expect(sponsorSwitch(root)!.props.value).toBe(true);
    await updateState({
      progress: progressFixture({allowSponsorAccess: false}),
    });
    expect(sponsorSwitch(root)!.props.value).toBe(false);
  });
});

describe('toggling', () => {
  it('grants access through grantSponsorStepAccess, then reloads progress', async () => {
    const root = await render();
    mockDispatch.mockClear();
    await toggleSponsor(root, true);
    expect(mockHttpsCallable).toHaveBeenCalledTimes(1);
    expect(mockHttpsCallable).toHaveBeenCalledWith('grantSponsorStepAccess');
    expect(mockCallable).toHaveBeenCalledTimes(1);
    expect(mockCallable).toHaveBeenCalledWith({
      sponsorId: 'fake-sponsor-uid',
      allow: true,
    });
    expect(sponsorSwitch(root)!.props.value).toBe(true);
    expect(loadStepProgress).toHaveBeenLastCalledWith(undefined);
    expect(mockDispatch.mock.calls.map(c => c[0])).toEqual([
      {type: 'stepWork/loadStepProgress', payload: undefined},
    ]);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('revokes access with allow false', async () => {
    mockState.progress = progressFixture({allowSponsorAccess: true});
    const root = await render();
    await toggleSponsor(root, false);
    expect(mockCallable).toHaveBeenCalledWith({
      sponsorId: 'fake-sponsor-uid',
      allow: false,
    });
    expect(sponsorSwitch(root)!.props.value).toBe(false);
    expect(loadStepProgress).toHaveBeenLastCalledWith(undefined);
  });

  it('shows a spinner in place of the switch until the call settles', async () => {
    let settle!: (v: unknown) => void;
    mockCallable.mockReturnValueOnce(new Promise(r => (settle = r)));
    const root = await render();
    let running!: Promise<void>;
    await act(async () => {
      running = sponsorSwitch(root)!.props.onValueChange(true);
      await flush();
    });
    expect(sponsorSwitch(root)).toBeUndefined();
    expect(spinners(root)).toHaveLength(1);
    expect(spinners(root)[0].props.color).toBe('#2196F3');
    expect(spinners(root)[0].props.size).toBe('small');
    expect(loadStepProgress).toHaveBeenCalledTimes(1);
    await act(async () => {
      settle({data: {}});
      await running;
    });
    expect(spinners(root)).toHaveLength(0);
    expect(sponsorSwitch(root)!.props.value).toBe(true);
    expect(loadStepProgress).toHaveBeenCalledTimes(2);
  });

  it('alerts the error, keeps the old value and skips the reload on failure', async () => {
    mockCallable.mockRejectedValueOnce(new Error('fake grant failure'));
    const root = await render();
    mockDispatch.mockClear();
    await toggleSponsor(root, true);
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'fake grant failure');
    expect(sponsorSwitch(root)!.props.value).toBe(false);
    expect(spinners(root)).toHaveLength(0);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('falls back to a generic message when the error has none', async () => {
    mockCallable.mockRejectedValueOnce({});
    const root = await render();
    await toggleSponsor(root, true);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to update sponsor access.',
    );
  });

  it('lets the store overwrite the toggled value on the next progress update', async () => {
    const root = await render();
    await toggleSponsor(root, true);
    await updateState({
      progress: progressFixture({allowSponsorAccess: false}),
    });
    expect(sponsorSwitch(root)!.props.value).toBe(false);
  });

  it('keeps the toggled value while progress is unchanged', async () => {
    const root = await render();
    await toggleSponsor(root, true);
    await updateState({loading: true});
    expect(sponsorSwitch(root)!.props.value).toBe(true);
  });
});
