import {Linking} from 'react-native';
import {
  act,
  alertCalls,
  flush,
  hasText,
  isDisabled,
  mockCallable,
  mockHttpsCallable,
  press,
  pressAlertButton,
  render,
  setUp,
} from './profileManagementHarness';

setUp();

const EXPORT_DATA = {
  exportedAt: '2024-06-01T00:00:00Z',
  user: {displayName: 'Sam Taylor', email: 'sam@test.com'},
  groups: [
    {groupName: 'A', role: 'member'},
    {groupName: 'B', role: 'admin'},
  ],
  messages: {directMessageCount: 4, groupChatMessageCount: 12},
  sponsorships: [{type: 'sponsor', status: 'active'}],
  meetings: {favoritedMeetingIds: ['m1', 'm2', 'm3']},
  treasury: {transactionCount: 7},
};

const openExport = async () => {
  const root = await render();
  await press(root, 'Download My Data');
  return root;
};

describe('ProfileManagementScreen — data export', () => {
  it('asks before exporting', async () => {
    await openExport();
    expect(alertCalls()).toHaveLength(1);
    const [title, message, buttons] = alertCalls()[0];
    expect(title).toBe('Export Your Data');
    expect(message).toBe(
      'This will compile all your personal data stored in Homegroups. Continue?',
    );
    expect(buttons.map((b: any) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Export', undefined],
    ]);
    expect(mockHttpsCallable).not.toHaveBeenCalled();
  });

  it('shows a summary of the exported data', async () => {
    mockCallable.mockResolvedValue({
      data: {success: true, message: 'ok', data: EXPORT_DATA},
    });
    await openExport();
    await pressAlertButton('Export');
    expect(mockHttpsCallable).toHaveBeenCalledWith('exportUserData');
    expect(mockCallable).toHaveBeenCalledWith({});
    expect(alertCalls()[1]).toEqual([
      'Your Data Summary',
      [
        'Name: Sam Taylor',
        'Email: sam@test.com',
        'Groups: 2',
        'Direct Messages Sent: 4',
        'Group Chat Messages: 12',
        'Sponsorships: 1',
        'Favorited Meetings: 3',
        'Treasury Transactions: 7',
      ].join('\n'),
      [{text: 'OK'}],
    ]);
  });

  it('shows Not set for a missing name and email', async () => {
    mockCallable.mockResolvedValue({
      data: {
        success: true,
        data: {...EXPORT_DATA, user: {displayName: null, email: undefined}},
      },
    });
    await openExport();
    await pressAlertButton('Export');
    const summary: string = alertCalls()[1][1];
    expect(summary.split('\n').slice(0, 2)).toEqual([
      'Name: Not set',
      'Email: Not set',
    ]);
  });

  it.each([
    ['an unsuccessful result', {success: false, message: 'no'}],
    ['a result without data', {success: true, message: 'ok'}],
  ])('alerts a generic error for %s', async (_, data) => {
    mockCallable.mockResolvedValue({data});
    await openExport();
    await pressAlertButton('Export');
    expect(alertCalls()[1]).toEqual([
      'Error',
      'Failed to export data. Please try again.',
    ]);
  });

  it('alerts the failure message or the fallback', async () => {
    mockCallable.mockRejectedValueOnce(new Error('Too many requests'));
    mockCallable.mockRejectedValueOnce({});
    const root = await openExport();
    await pressAlertButton('Export');
    await press(root, 'Download My Data');
    await pressAlertButton('Export');
    expect(alertCalls().filter(c => c[0] === 'Export Failed')).toEqual([
      ['Export Failed', 'Too many requests'],
      ['Export Failed', 'An error occurred while exporting your data.'],
    ]);
  });

  it('shows Exporting... and blocks the row until the call settles', async () => {
    let finish!: (v: unknown) => void;
    mockCallable.mockReturnValue(new Promise(r => (finish = r)));
    const root = await openExport();
    expect(isDisabled(root, 'Download My Data')).toBe(false);
    await pressAlertButton('Export');
    expect(hasText(root, 'Exporting...')).toBe(true);
    expect(isDisabled(root, 'Exporting...')).toBe(true);
    await press(root, 'Exporting...');
    expect(alertCalls()).toHaveLength(1);
    await act(async () => {
      finish({data: {success: false}});
      await flush();
    });
    expect(hasText(root, 'Download My Data')).toBe(true);
  });

  it('does nothing on Cancel', async () => {
    await openExport();
    const cancel = alertCalls()[0][2][0];
    expect(cancel.onPress).toBeUndefined();
    expect(mockHttpsCallable).not.toHaveBeenCalled();
  });
});

describe('ProfileManagementScreen — legal links', () => {
  it.each([
    ['Privacy Policy', 'https://homegroups-app.com/privacy'],
    ['Terms of Service', 'https://homegroups-app.com/terms'],
  ])('opens %s at %s', async (label, url) => {
    const root = await render();
    await press(root, label);
    expect(Linking.canOpenURL).toHaveBeenCalledWith(url);
    expect(Linking.openURL).toHaveBeenCalledWith(url);
    expect(alertCalls()).toEqual([]);
  });

  it('alerts the address when the link cannot be opened', async () => {
    (Linking.canOpenURL as jest.Mock).mockResolvedValue(false);
    const root = await render();
    await press(root, 'Privacy Policy');
    expect(Linking.openURL).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([
      [
        'Error',
        'Unable to open Privacy Policy. Please visit https://homegroups-app.com/privacy',
      ],
    ]);
  });

  it('alerts a retry when opening throws', async () => {
    (Linking.openURL as jest.Mock).mockRejectedValue(new Error('x'));
    const root = await render();
    await press(root, 'Terms of Service');
    expect(alertCalls()).toEqual([
      ['Error', 'Unable to open Terms of Service. Please try again.'],
    ]);
  });
});
