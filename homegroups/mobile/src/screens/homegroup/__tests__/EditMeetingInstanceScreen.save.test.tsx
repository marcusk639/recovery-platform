/**
 * EditMeetingInstanceScreen: the save payload, the success and failure
 * alerts, navigation back, and the in-flight state. The step-study template
 * write is in EditMeetingInstanceScreen.stepSave.test.tsx.
 */
import {
  act,
  alertCalls,
  deferred,
  flipSwitch,
  flush,
  getOpLog,
  logger,
  makeInstance,
  mockInstances,
  mockNavigation,
  mockRouteParams,
  mockUnwrap,
  press,
  render,
  saveButton,
  savedUpdates,
  SCHEDULED,
  setInstance,
  setUp,
  texts,
  typeInto,
  updateMeetingInstance,
} from '../../../__tests__/editMeetingInstanceHarness';

setUp();

const save = async (tree: {root: any}) => press(saveButton(tree.root));

describe('the update payload', () => {
  it('sends every field of an untouched form', async () => {
    const tree = await render();
    await save(tree);

    expect(updateMeetingInstance).toHaveBeenCalledTimes(1);
    expect(savedUpdates()).toStrictEqual({
      instanceId: 'i1',
      updates: {
        scheduledAt: new Date(SCHEDULED),
        location: 'loc-fake',
        address: '1 Example Way',
        city: 'Sampleton',
        state: 'ZZ',
        zip: '00000',
        locationName: 'Test Hall',
        isOnline: false,
        link: 'https://example.invalid/m',
        onlineNotes: 'online-notes-fake',
        isCancelled: false,
        instanceNotice: 'notice-fake',
        isPublic: false,
      },
    });
  });

  it("uses the route's instanceId", async () => {
    mockRouteParams.instanceId = 'i2';
    mockInstances.i2 = makeInstance({id: 'i2'});
    const tree = await render();
    await save(tree);

    expect(savedUpdates().instanceId).toBe('i2');
  });

  it('sends the edited values', async () => {
    const tree = await render();
    await typeInto(tree.root, 'Building name, room number, etc.', 'Room B');
    await typeInto(tree.root, 'Street address', '2 Example Way');
    await typeInto(tree.root, 'City', 'Otherton');
    await typeInto(tree.root, 'State', 'YY');
    await typeInto(tree.root, 'ZIP', '11111');
    await typeInto(
      tree.root,
      'Any special notes for this meeting instance',
      'n2',
    );
    await flipSwitch(tree.root, 'Cancel This Meeting', true);
    await flipSwitch(tree.root, 'Make This Meeting Public', true);
    await flipSwitch(tree.root, 'Online Meeting', true);
    await typeInto(tree.root, 'https://...', 'https://example.invalid/2');
    await typeInto(
      tree.root,
      'Additional information for online meeting',
      'o2',
    );
    await save(tree);

    expect(savedUpdates().updates).toStrictEqual({
      scheduledAt: new Date(SCHEDULED),
      location: 'loc-fake',
      address: '2 Example Way',
      city: 'Otherton',
      state: 'YY',
      zip: '11111',
      locationName: 'Room B',
      isOnline: true,
      link: 'https://example.invalid/2',
      onlineNotes: 'o2',
      isCancelled: true,
      instanceNotice: 'n2',
      isPublic: true,
    });
  });

  it('sends cleared address fields as undefined and cleared text as null', async () => {
    const tree = await render();
    for (const p of [
      'Building name, room number, etc.',
      'Street address',
      'City',
      'State',
      'ZIP',
      'Any special notes for this meeting instance',
    ]) {
      await typeInto(tree.root, p, '');
    }
    await flipSwitch(tree.root, 'Online Meeting', true);
    await typeInto(tree.root, 'https://...', '');
    await typeInto(tree.root, 'Additional information for online meeting', '');
    await save(tree);

    expect(savedUpdates().updates).toStrictEqual({
      scheduledAt: new Date(SCHEDULED),
      location: 'loc-fake',
      address: undefined,
      city: undefined,
      state: undefined,
      zip: undefined,
      locationName: undefined,
      isOnline: true,
      link: null,
      onlineNotes: null,
      isCancelled: false,
      instanceNotice: null,
      isPublic: false,
    });
  });

  it('maps an instance with empty fields the same way', async () => {
    setInstance({id: 'i1', scheduledAt: new Date(SCHEDULED), isPublic: null});
    const tree = await render();
    await save(tree);

    expect(savedUpdates().updates).toStrictEqual({
      scheduledAt: new Date(SCHEDULED),
      location: undefined,
      address: undefined,
      city: undefined,
      state: undefined,
      zip: undefined,
      locationName: undefined,
      isOnline: false,
      link: null,
      onlineNotes: null,
      isCancelled: false,
      instanceNotice: null,
      isPublic: false,
    });
  });
});

describe('after the update succeeds', () => {
  it('alerts success, then goes back', async () => {
    const tree = await render();
    await save(tree);

    expect(alertCalls()).toEqual([
      ['Success', 'Meeting instance updated successfully.'],
    ]);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    const alertOrder = (require('react-native').Alert.alert as jest.Mock).mock
      .invocationCallOrder[0];
    expect(alertOrder).toBeLessThan(
      mockNavigation.goBack.mock.invocationCallOrder[0],
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('writes nothing to Firestore for a non-step-study meeting', async () => {
    setInstance(makeInstance({currentStep: 3}));
    const tree = await render();
    await save(tree);

    expect(getOpLog().filter(e => e.op === 'set')).toEqual([]);
  });
});

describe('when the update fails', () => {
  it("alerts the error's message and stays", async () => {
    const err = new Error('server said no');
    mockUnwrap.mockImplementation(() => Promise.reject(err));
    const tree = await render();
    await save(tree);

    expect(alertCalls()).toEqual([['Error', 'server said no']]);
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith('Error updating instance', err);
  });

  it('alerts the fallback for a rejected string (rejectWithValue)', async () => {
    mockUnwrap.mockImplementation(() =>
      Promise.reject('Failed to update meeting instance'),
    );
    const tree = await render();
    await save(tree);

    expect(alertCalls()).toEqual([
      ['Error', 'Failed to update meeting instance.'],
    ]);
  });

  it('re-enables Save', async () => {
    mockUnwrap.mockImplementation(() => Promise.reject(new Error('x')));
    const tree = await render();
    await save(tree);

    expect(saveButton(tree.root).props.disabled).toBe(false);
    expect(texts(tree.root)).toContain('Save Changes');
  });
});

describe('while saving', () => {
  it('disables Save and shows a white spinner in place of its label', async () => {
    const pending = deferred<void>();
    mockUnwrap.mockImplementation(() => pending.promise);
    const tree = await render();
    let done!: Promise<void>;
    await act(async () => {
      done = saveButton(tree.root).props.onPress();
      await flush();
    });

    const button = saveButton(tree.root);
    expect(button.props.disabled).toBe(true);
    expect(texts(button)).toEqual([]);
    expect(
      button.findAll(n => n.type === 'ActivityIndicator')[0].props.color,
    ).toBe('#FFFFFF');
    expect(mockNavigation.goBack).not.toHaveBeenCalled();

    await act(async () => {
      pending.resolve();
      await done;
      await flush();
    });
    expect(saveButton(tree.root).props.disabled).toBe(false);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });
});
