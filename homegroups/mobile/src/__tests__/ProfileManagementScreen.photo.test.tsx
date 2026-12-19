import {ActivityIndicator, Image} from 'react-native';
import {
  act,
  alertCalls,
  flush,
  fullUserData,
  hasText,
  isDisabled,
  mockAuth,
  mockDispatch,
  mockGetDownloadURL,
  mockLaunchImageLibrary,
  mockPutFile,
  mockStorageRef,
  press,
  render,
  resetState,
  setUp,
  updateState,
  updateUserPhoto,
} from './profileManagementHarness';

setUp();

const PICKER_OPTIONS = {
  mediaType: 'photo',
  quality: 0.8,
  maxWidth: 500,
  maxHeight: 500,
  includeBase64: false,
};
const picked = (uri?: string) => ({assets: [{uri}]});

describe('ProfileManagementScreen — photo', () => {
  it('opens the library with fixed options and stops on cancel', async () => {
    const root = await render();
    await press(root, 'Add Photo');
    expect(mockLaunchImageLibrary).toHaveBeenCalledWith(PICKER_OPTIONS);
    expect(mockStorageRef).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([]);
  });

  it('stops quietly on an empty pick', async () => {
    mockLaunchImageLibrary.mockResolvedValue({assets: []});
    const root = await render();
    await press(root, 'Add Photo');
    mockLaunchImageLibrary.mockResolvedValue({});
    await press(root, 'Add Photo');
    expect(mockStorageRef).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([]);
  });

  it('uploads to the user path and stores the download URL', async () => {
    mockLaunchImageLibrary.mockResolvedValue(picked('file:///p.jpg'));
    const root = await render();
    await press(root, 'Add Photo');
    expect(mockStorageRef).toHaveBeenCalledWith(
      'users/user1/images/profileImage',
    );
    expect(mockPutFile).toHaveBeenCalledWith('file:///p.jpg');
    expect(mockGetDownloadURL).toHaveBeenCalledTimes(1);
    expect(updateUserPhoto).toHaveBeenCalledWith('https://img.test/new.jpg');
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(alertCalls()).toEqual([]);
    expect(hasText(root, 'Add Photo')).toBe(true);
  });

  it('shows the new photo once the store updates', async () => {
    const root = await render();
    await updateState({
      userData: {id: 'user1', photoURL: 'https://img.test/new.jpg'},
    });
    expect(root.findByType(Image).props.source).toEqual({
      uri: 'https://img.test/new.jpg',
    });
    expect(hasText(root, 'Change Photo')).toBe(true);
  });

  it('spins and disables the button while uploading', async () => {
    let finish!: () => void;
    mockPutFile.mockReturnValue(new Promise<void>(r => (finish = r)));
    mockLaunchImageLibrary.mockResolvedValue(picked('file:///p.jpg'));
    resetState({userData: fullUserData()});
    const root = await render();
    await press(root, 'Change Photo');
    expect(hasText(root, 'Change Photo')).toBe(false);
    const button = root
      .findAllByType(ActivityIndicator)
      .find(n => n.props.size === 'small')!;
    expect(button.props.color).toBe('#FFFFFF');
    let host = button.parent;
    while (host && host.props.onClick === undefined) {
      host = host.parent;
    }
    expect(host!.props.accessibilityState?.disabled).toBe(true);
    await act(async () => {
      finish();
      await flush();
    });
    expect(hasText(root, 'Change Photo')).toBe(true);
    expect(isDisabled(root, 'Change Photo')).toBe(false);
  });

  it('alerts a pick with no URI as a selection failure', async () => {
    mockLaunchImageLibrary.mockResolvedValue(picked(undefined));
    const root = await render();
    await press(root, 'Add Photo');
    expect(mockStorageRef).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to select image. Please try again.'],
    ]);
  });

  it('alerts a library failure as a selection failure', async () => {
    mockLaunchImageLibrary.mockRejectedValue(new Error('no access'));
    const root = await render();
    await press(root, 'Add Photo');
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to select image. Please try again.'],
    ]);
  });

  it('alerts an upload failure once, as an upload failure', async () => {
    mockLaunchImageLibrary.mockResolvedValue(picked('file:///p.jpg'));
    mockPutFile.mockRejectedValue(new Error('quota'));
    const root = await render();
    await press(root, 'Add Photo');
    expect(updateUserPhoto).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to upload photo. Please try again.'],
    ]);
    expect(hasText(root, 'Add Photo')).toBe(true);
  });

  it('alerts an upload failure when the store update rejects', async () => {
    mockLaunchImageLibrary.mockResolvedValue(picked('file:///p.jpg'));
    mockDispatch.mockReturnValue({unwrap: () => Promise.reject('x')});
    const root = await render();
    await press(root, 'Add Photo');
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to upload photo. Please try again.'],
    ]);
  });

  it('alerts an upload failure when signed out at upload time', async () => {
    mockLaunchImageLibrary.mockResolvedValue(picked('file:///p.jpg'));
    const root = await render();
    mockAuth.currentUser = null;
    await press(root, 'Add Photo');
    expect(mockStorageRef).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to upload photo. Please try again.'],
    ]);
  });
});
