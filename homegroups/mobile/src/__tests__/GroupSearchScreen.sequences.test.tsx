import {
  act,
  PICKED,
  alertTitles,
  callChild,
  group,
  locationSearches,
  mockDispatch,
  mockRequestPermission,
  ok,
  pressText,
  render,
  resetState,
  setUp,
  textNode,
} from './groupSearchHarness';

// Characterization tests: pin event orderings the other suites leave open,
// so a later fix to any of them is a visible change.
setUp();

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return {promise, resolve};
}

describe('GroupSearchScreen — ordering', () => {
  it('on "Use my location" after a block, alerts Location Error before the permission prompt', async () => {
    mockRequestPermission.mockResolvedValue('blocked');
    const root = (await render()).root;
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    await pressText(root, 'Use my location');
    expect(alertTitles()).toEqual([
      'Location Permission Required',
      'Location Error',
      'Location Error',
      'Location Permission Required',
    ]);
  });

  it('searches the picked place again when permission is granted after the pick', async () => {
    const permission = deferred<string>();
    mockRequestPermission.mockReturnValue(permission.promise);
    await render();
    await callChild('LocationPickerModal', 'onLocationSelect', PICKED);
    const beforeGrant = locationSearches();
    await act(async () => {
      permission.resolve('granted');
      await permission.promise;
    });
    const picked = {latitude: PICKED.latitude, longitude: PICKED.longitude};
    // Quirk kept as-is: the late grant re-runs the search around the
    // picked place, not the device.
    expect(beforeGrant).toEqual([
      {...picked, radius: 25},
      {...picked, radius: 25},
    ]);
    expect(locationSearches()).toEqual([
      {...picked, radius: 25},
      {...picked, radius: 25},
      {...picked, radius: 25},
    ]);
  });

  it('a join rejected with null escapes the error handler without an alert', async () => {
    resetState({nearbyGroups: [group()]});
    mockDispatch.mockImplementation(action =>
      action.type === 'groups/join' ? {unwrap: () => Promise.reject(null)} : ok,
    );
    const root = (await render()).root;
    let join = textNode(root, 'Join').parent;
    while (join && typeof join.props.onPress !== 'function') {
      join = join.parent;
    }
    let thrown: unknown;
    await act(async () => {
      try {
        await join!.props.onPress();
      } catch (e) {
        thrown = e;
      }
    });
    expect(thrown).toBeInstanceOf(TypeError);
    expect(alertTitles()).toEqual([]);
  });
});
