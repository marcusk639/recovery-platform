import {
  MEMBER_GROUP,
  alertMock,
  deleteBusinessMeeting,
  fails,
  logs,
  meeting,
  mockGoBack,
  mockNavigate,
  mockResults,
  pressAlertButton,
  pressIcon,
  pressText,
  render,
  resetState,
  setUp,
  texts,
  updateMeetingStatus,
} from './businessMeetingDetailHarness';

// Characterization tests: pin the admin's edit, delete and status actions,
// with their confirmations and failure alerts, before the screen is split.
setUp();

const statusCalls = () => (updateMeetingStatus as jest.Mock).mock.calls;
const deleteCalls = () => (deleteBusinessMeeting as jest.Mock).mock.calls;
const noLogs = () =>
  Object.values(logs).forEach(spy => expect(spy).not.toHaveBeenCalled());

describe('BusinessMeetingDetailScreen — edit and delete', () => {
  it('opens the editor from the pencil', async () => {
    const root = await render();
    await pressIcon(root, 'pencil');
    expect(mockNavigate).toHaveBeenCalledWith('CreateEditBusinessMeeting', {
      groupId: 'g1',
      groupName: 'Test Group',
      meetingId: 'bm1',
    });
  });

  it('asks before deleting', async () => {
    const root = await render();
    await pressIcon(root, 'delete');
    const [title, message, buttons] = alertMock().mock.calls[0];
    expect(title).toBe('Delete Meeting');
    expect(message).toBe(
      'Are you sure you want to delete this business meeting? This action cannot be undone.',
    );
    expect(
      buttons.map((b: {text: string; style: string}) => [b.text, b.style]),
    ).toEqual([
      ['Cancel', 'cancel'],
      ['Delete', 'destructive'],
    ]);
    expect(deleteCalls()).toEqual([]);
  });

  it('deletes, goes back and confirms on Delete', async () => {
    const root = await render();
    await pressIcon(root, 'delete');
    await pressAlertButton('Delete');
    expect(deleteCalls()).toEqual([[{groupId: 'g1', meetingId: 'bm1'}]]);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(alertMock()).toHaveBeenLastCalledWith(
      'Success',
      'Business meeting deleted',
    );
    expect(mockGoBack.mock.invocationCallOrder[0]).toBeLessThan(
      alertMock().mock.invocationCallOrder[1],
    );
  });

  it('stays and alerts when the delete fails', async () => {
    mockResults['bm/delete'] = fails(new Error('denied'));
    const root = await render();
    await pressIcon(root, 'delete');
    await pressAlertButton('Delete');
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(alertMock()).toHaveBeenLastCalledWith(
      'Error',
      'Failed to delete meeting',
    );
    noLogs();
  });
});

describe('BusinessMeetingDetailScreen — status actions', () => {
  const buttons = (t: string[]) =>
    ['Start Meeting', 'Complete Meeting', 'Cancel Meeting'].filter(b =>
      t.includes(b),
    );

  it.each([
    ['scheduled', ['Start Meeting', 'Cancel Meeting']],
    ['in_progress', ['Complete Meeting', 'Cancel Meeting']],
    ['completed', []],
  ])('offers an admin of a %s meeting %j', async (status, expected) => {
    resetState({meeting: meeting({status})});
    const t = texts(await render());
    expect(t).toContain('Meeting Actions');
    expect(buttons(t)).toEqual(expected);
  });

  it('offers no actions on a cancelled meeting', async () => {
    resetState({meeting: meeting({status: 'cancelled'})});
    const t = texts(await render());
    expect(t).not.toContain('Meeting Actions');
    expect(buttons(t)).toEqual([]);
  });

  it('offers a member no actions', async () => {
    resetState({group: MEMBER_GROUP});
    const t = texts(await render());
    expect(t).not.toContain('Meeting Actions');
    expect(buttons(t)).toEqual([]);
  });

  it('starts the meeting and confirms', async () => {
    const root = await render();
    await pressText(root, 'Start Meeting');
    expect(statusCalls()).toEqual([
      [{meetingId: 'bm1', status: 'in_progress'}],
    ]);
    expect(alertMock()).toHaveBeenCalledWith(
      'Success',
      'Meeting status updated to In Progress',
    );
  });

  it('completes the meeting and confirms', async () => {
    resetState({meeting: meeting({status: 'in_progress'})});
    const root = await render();
    await pressText(root, 'Complete Meeting');
    expect(statusCalls()).toEqual([[{meetingId: 'bm1', status: 'completed'}]]);
    expect(alertMock()).toHaveBeenCalledWith(
      'Success',
      'Meeting status updated to Completed',
    );
  });

  it('asks before cancelling and does nothing on No', async () => {
    const root = await render();
    await pressText(root, 'Cancel Meeting');
    const [title, message, choices] = alertMock().mock.calls[0];
    expect(title).toBe('Cancel Meeting');
    expect(message).toBe('Are you sure you want to cancel this meeting?');
    expect(
      choices.map((b: {text: string; style?: string}) => [b.text, b.style]),
    ).toEqual([
      ['No', 'cancel'],
      ['Yes', undefined],
    ]);
    expect(statusCalls()).toEqual([]);
  });

  it('cancels the meeting on Yes and confirms', async () => {
    const root = await render();
    await pressText(root, 'Cancel Meeting');
    await pressAlertButton('Yes');
    expect(statusCalls()).toEqual([[{meetingId: 'bm1', status: 'cancelled'}]]);
    expect(alertMock()).toHaveBeenLastCalledWith(
      'Success',
      'Meeting status updated to Cancelled',
    );
  });

  it('alerts when the status change fails, and logs nothing', async () => {
    mockResults['bm/updateStatus'] = fails(new Error('denied'));
    const root = await render();
    await pressText(root, 'Start Meeting');
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Failed to update meeting status',
    );
    expect(alertMock()).not.toHaveBeenCalledWith('Success', expect.anything());
    noLogs();
  });
});
