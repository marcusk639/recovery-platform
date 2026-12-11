import type {ReactTestInstance} from 'react-test-renderer';
import {
  HERE,
  PICKED,
  act,
  alertSpy,
  callChild,
  dispatched,
  group,
  locationSearches,
  mockDispatch,
  mockState,
  pressText,
  render,
  rerender,
  resetState,
  setUp,
  texts,
  unmountAll,
} from './groupSearchHarness';

// Characterization tests: pin the loading spinner, every empty-list message,
// the load-error alert and Retry, and the screen's testIDs.
setUp();

async function type(root: ReactTestInstance, text: string) {
  const [input] = root.findAll(
    n => n.props.testID === 'group-search-input' && n.type === 'TextInput',
  );
  await act(async () => {
    input.props.onChangeText(text);
  });
}

describe('GroupSearchScreen — loading and empty states', () => {
  it('swaps the list for a large spinner while loading', async () => {
    resetState({groupsStatus: 'loading', nearbyGroups: [group()]});
    const root = (await render()).root;
    const spinners = root.findAll(n => n.type === 'ActivityIndicator');
    expect(spinners.map(s => [s.props.size, s.props.color])).toEqual([
      ['large', '#2196F3'],
    ]);
    expect(texts(root)).not.toContain('Sunrise Group');
    expect(root.findAll(n => n.type === 'RCTScrollView')).toHaveLength(0);
  });

  it('asks for a location before there is one', async () => {
    mockState.position = null;
    const root = (await render()).root;
    expect(texts(root)).toContain('Search for a location to find groups');
    expect(texts(root)).not.toContain('Retry');
  });

  it('reports no groups within the radius', async () => {
    expect(texts((await render()).root)).toContain(
      'No groups found within 25 miles',
    );
  });

  it('reports when filters hide every group', async () => {
    resetState({nearbyGroups: [group()]});
    const root = (await render()).root;
    await type(root, 'zzz');
    expect(texts(root)).toContain('No groups match your current filters');
  });

  it('on a load error, alerts once and offers a retry around the user', async () => {
    resetState({groupsError: 'boom'});
    const root = (await render()).root;
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Failed to load nearby groups. Please try again later.'],
    ]);
    expect(texts(root)).toContain(
      'Error loading groups. Please try again later.',
    );
    mockDispatch.mockClear();
    await pressText(root, 'Retry');
    expect(locationSearches()).toEqual([{...HERE, radius: 25}]);
    expect(alertSpy()).toHaveBeenCalledTimes(1);
  });

  it('retries around a picked location rather than the device', async () => {
    resetState({groupsError: 'boom'});
    const root = (await render()).root;
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    mockDispatch.mockClear();
    await pressText(root, 'Retry');
    expect(locationSearches()).toEqual([
      {latitude: PICKED.latitude, longitude: PICKED.longitude, radius: 25},
    ]);
  });

  // Quirk kept as-is: without a location the message ignores the error, but
  // the Retry button still shows and does nothing.
  it('shows a dead Retry when the error comes before any location', async () => {
    resetState({groupsError: 'boom', position: null});
    const root = (await render()).root;
    expect(texts(root)).toContain('Search for a location to find groups');
    mockDispatch.mockClear();
    await pressText(root, 'Retry');
    expect(dispatched()).toEqual([]);
  });

  it('alerts again only when the error changes', async () => {
    resetState({groupsError: 'boom'});
    const tree = await render();
    await rerender(tree);
    expect(alertSpy()).toHaveBeenCalledTimes(1);
    mockState.groupsError = 'other';
    await rerender(tree);
    expect(alertSpy()).toHaveBeenCalledTimes(2);
  });

  it('still lists groups the store holds despite an error', async () => {
    resetState({groupsError: 'boom', nearbyGroups: [group()]});
    const shown = texts((await render()).root);
    expect(shown).toContain('Sunrise Group');
    expect(shown).not.toContain('Retry');
  });

  it('clears the search results when it unmounts', async () => {
    await render();
    mockDispatch.mockClear();
    unmountAll();
    expect(dispatched()).toEqual([{type: 'groups/clearSearchResults'}]);
  });

  it('carries a single testID', async () => {
    resetState({nearbyGroups: [group()]});
    const root = (await render()).root;
    const ids = root
      .findAll(n => typeof n.type === 'string' && Boolean(n.props.testID))
      .map(n => n.props.testID);
    expect(ids).toEqual(['group-search-input']);
  });
});
