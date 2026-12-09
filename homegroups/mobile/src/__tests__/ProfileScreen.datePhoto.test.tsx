import {Alert} from 'react-native';
import {
  act,
  alertCalls,
  failWith,
  fakeClock,
  flush,
  fullUserData,
  mockAuth,
  mockChildProps,
  mockDispatch,
  mockGetDownloadURL,
  mockLaunchImageLibrary,
  mockPutFile,
  mockStorageRef,
  press,
  render,
  resetState,
  setUp,
  texts,
  toggleEdit,
  updateSobrietyDate,
  updateState,
  updateUserPhoto,
} from './profileScreenHarness';

// Characterization tests: pin the sobriety date and profile photo flows
// before the screen is split.
setUp();

type Root = Awaited<ReturnType<typeof render>>;
const STORED = '2020-03-15T12:00:00.000Z';
const OPENED = '2026-12-08T09:00:00.000Z';
const LATER = '2026-12-08T10:30:00.000Z';
const picker = () => mockChildProps.DatePicker;
const isEditing = (root: Root) => texts(root).includes('Cancel');
const callPicker = async (name: 'onConfirm' | 'onCancel', arg?: Date) => {
  await act(async () => {
    picker()[name](arg);
    await flush();
  });
};
const openDateEditor = async (sobrietyStartDate: string | null = STORED) => {
  resetState({userData: {id: 'user1', sobrietyStartDate}});
  const root = await render();
  await toggleEdit(root, 'Sobriety Date');
  return root;
};

describe('ProfileScreen — sobriety date', () => {
  it('mounts the picker hidden, in date mode, capped at today', async () => {
    resetState({userData: {id: 'user1', sobrietyStartDate: STORED}});
    const before = Date.now();
    await render();
    expect(picker()).toMatchObject({isVisible: false, mode: 'date'});
    expect(picker().date).toEqual(new Date(STORED));
    expect(picker().maximumDate.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('shows the stored date, the hint and Clear Date while editing', async () => {
    const root = await openDateEditor();
    const all = texts(root);
    expect(all).toEqual(
      expect.arrayContaining([
        'March 15, 2020',
        'This is used for calculating sobriety time and for optional celebrations.',
        'Clear Date',
      ]),
    );
  });

  it('prompts to select a date, without Clear Date, when none is set', async () => {
    const root = await openDateEditor(null);
    expect(texts(root)).toContain('Select Sobriety Date');
    expect(texts(root)).not.toContain('Clear Date');
  });

  it('opens the picker on the stored date', async () => {
    const root = await openDateEditor();
    await press(root, 'March 15, 2020');
    expect(picker().isVisible).toBe(true);
    expect(picker().date).toEqual(new Date(STORED));
  });

  // Opening the picker stamps its date. Without that stamp the picker would
  // fall back to a fresh new Date() on every render.
  it('opens the picker on the moment it was opened when no date is set', async () => {
    fakeClock(OPENED);
    const root = await openDateEditor(null);
    await press(root, 'Select Sobriety Date');
    expect(picker().isVisible).toBe(true);
    expect(picker().date).toEqual(new Date(OPENED));

    jest.setSystemTime(new Date(LATER));
    await toggleEdit(root, 'Sobriety Date'); // any re-render
    expect(picker().isVisible).toBe(true);
    expect(picker().date).toEqual(new Date(OPENED));
  });

  it('opens on the opening moment, not a stale date, once the data is gone', async () => {
    fakeClock(OPENED);
    const root = await openDateEditor();
    expect(picker().date).toEqual(new Date(STORED));
    // The re-sync skips missing data, so the picker still holds STORED.
    await updateState({userData: null});
    expect(picker().date).toEqual(new Date(STORED));
    await press(root, 'Select Sobriety Date');
    expect(picker().date).toEqual(new Date(OPENED));
  });

  it('saves the confirmed date, hides the picker and closes the editor', async () => {
    const root = await openDateEditor();
    await press(root, 'March 15, 2020');
    const chosen = new Date('2021-06-01T00:00:00Z');
    await callPicker('onConfirm', chosen);
    expect(updateSobrietyDate).toHaveBeenCalledWith({date: chosen});
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'auth/updateSobrietyDate',
      payload: {date: chosen},
    });
    expect(picker().isVisible).toBe(false);
    expect(isEditing(root)).toBe(false);
  });

  it.each([
    [new Error('Date in future'), 'Date in future'],
    ['User not logged in', 'Failed to update date.'],
  ])(
    'alerts a failed save (%s), hides the picker and stays open',
    async (reason, shown) => {
      mockDispatch.mockReturnValue(failWith(reason));
      const root = await openDateEditor();
      await press(root, 'March 15, 2020');
      await callPicker('onConfirm', new Date());
      expect(alertCalls()).toEqual([['Error', shown]]);
      expect(picker().isVisible).toBe(false);
      expect(isEditing(root)).toBe(true);
    },
  );

  it('hides the picker on cancel without saving', async () => {
    const root = await openDateEditor();
    await press(root, 'March 15, 2020');
    await callPicker('onCancel');
    expect(picker().isVisible).toBe(false);
    expect(updateSobrietyDate).not.toHaveBeenCalled();
    expect(isEditing(root)).toBe(true);
  });

  it('clears the date with null and closes the editor', async () => {
    const root = await openDateEditor();
    await press(root, 'Clear Date');
    expect(updateSobrietyDate).toHaveBeenCalledWith({date: null});
    expect(isEditing(root)).toBe(false);
  });

  it.each([
    [new Error('Offline'), 'Offline'],
    ['User not logged in', 'Failed to clear date.'],
  ])('alerts a failed clear (%s) and stays open', async (reason, shown) => {
    mockDispatch.mockReturnValue(failWith(reason));
    const root = await openDateEditor();
    await press(root, 'Clear Date');
    expect(alertCalls()).toEqual([['Error', shown]]);
    expect(isEditing(root)).toBe(true);
  });
});

describe('ProfileScreen — profile photo', () => {
  const SELECT_FAILED = ['Error', 'Failed to select image. Please try again.'];
  const UPLOAD_FAILED = ['Error', 'Failed to upload photo. Please try again.'];
  const pick = async (
    result: unknown,
    photoURL = 'https://img.test/a.jpg',
    authUser: {uid: string} | null = {uid: 'user1'},
  ) => {
    if (result instanceof Error) {
      mockLaunchImageLibrary.mockRejectedValue(result);
    } else {
      mockLaunchImageLibrary.mockResolvedValue(result);
    }
    resetState({userData: {...fullUserData(), photoURL}});
    mockAuth.currentUser = authUser;
    const root = await render();
    await press(root, photoURL ? 'Change Photo' : 'Add Photo');
    return root;
  };
  const picked = {assets: [{uri: 'file:///photo.jpg'}]};

  it('opens the library for a 500px photo at 0.8 quality', async () => {
    await pick({didCancel: true});
    expect(mockLaunchImageLibrary).toHaveBeenCalledWith({
      mediaType: 'photo',
      quality: 0.8,
      maxWidth: 500,
      maxHeight: 500,
      includeBase64: false,
    });
  });

  it.each([
    ['a cancel', {didCancel: true}],
    ['no assets', {}],
    ['an empty asset list', {assets: []}],
  ])('does nothing on %s', async (_label, result) => {
    await pick(result);
    expect(mockStorageRef).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it.each([
    ['an asset without a uri', {assets: [{}]}],
    ['a picker error', new Error('denied')],
  ])('alerts a selection failure on %s', async (_label, result) => {
    await pick(result);
    expect(alertCalls()).toEqual([SELECT_FAILED]);
    expect(mockStorageRef).not.toHaveBeenCalled();
  });

  it('uploads to the auth user folder and saves the download URL', async () => {
    await pick(picked, '', {uid: 'auth-uid'});
    expect(mockStorageRef).toHaveBeenCalledWith(
      'users/auth-uid/images/profileImage',
    );
    expect(mockPutFile).toHaveBeenCalledWith('file:///photo.jpg');
    expect(mockGetDownloadURL).toHaveBeenCalled();
    expect(updateUserPhoto).toHaveBeenCalledWith('https://img.test/new.jpg');
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('alerts an upload failure without a Firebase auth user', async () => {
    await pick(picked, undefined, null);
    expect(alertCalls()).toEqual([UPLOAD_FAILED]);
    expect(mockStorageRef).not.toHaveBeenCalled();
  });

  it('alerts an upload failure when the file upload fails', async () => {
    mockPutFile.mockRejectedValue(new Error('quota'));
    await pick(picked);
    expect(alertCalls()).toEqual([UPLOAD_FAILED]);
    expect(updateUserPhoto).not.toHaveBeenCalled();
  });

  it('alerts an upload failure when saving the URL fails', async () => {
    mockDispatch.mockReturnValue(failWith(new Error('rules')));
    await pick(picked);
    expect(alertCalls()).toEqual([UPLOAD_FAILED]);
  });

  it('shows a disabled spinner on the photo button while uploading', async () => {
    let finish!: () => void;
    mockPutFile.mockReturnValue(new Promise<void>(r => (finish = r)));
    const root = await pick(picked);
    expect(texts(root)).not.toContain('Change Photo');
    const spinner = root.findAll(n => n.type === 'ActivityIndicator');
    expect(spinner).toHaveLength(1);
    expect(spinner[0].props.color).toBe('#FFFFFF');
    let button = spinner[0].parent;
    while (button && button.props.onClick === undefined) {
      button = button.parent;
    }
    expect(button!.props.accessibilityState).toEqual({disabled: true});
    await act(async () => {
      finish();
      await flush();
    });
    expect(texts(root)).toContain('Change Photo');
  });
});
