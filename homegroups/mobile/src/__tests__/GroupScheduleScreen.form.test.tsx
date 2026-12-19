import {
  act,
  asAdmin,
  byLabel,
  dispatched,
  fail,
  meeting,
  mockChildProps,
  mockDispatch,
  press,
  pressID,
  render,
  setUp,
  textNode,
  texts,
  Alert,
} from './groupScheduleHarness';

// Characterization tests: pin the add/edit meeting form and its save flow.
setUp();

const modal = () => mockChildProps.MeetingModal;

describe('GroupScheduleScreen — meeting form', () => {
  it('starts closed with no meeting and fixed props', async () => {
    asAdmin();
    await render();
    expect(modal()).toMatchObject({
      visible: false,
      initialMeeting: undefined,
      errors: {},
      formContainerStyle: {backgroundColor: 'white'},
    });
  });

  it('Add Meeting opens it empty', async () => {
    asAdmin();
    const root = (await render()).root;
    await press(textNode(root, 'Add Meeting'));
    expect(modal()).toMatchObject({visible: true, initialMeeting: undefined});
  });

  it('Edit opens it with the meeting', async () => {
    const m = meeting();
    asAdmin({meetings: [m]});
    const root = (await render()).root;
    await press(byLabel(root, 'Edit meeting')[0]);
    expect(modal().visible).toBe(true);
    expect(modal().initialMeeting).toBe(m);
  });

  it('Add Meeting after viewing details still opens it empty', async () => {
    asAdmin({meetings: [meeting()]});
    const root = (await render()).root;
    await pressID(root, 'meeting-item-m1');
    await pressID(root, 'meeting-details-close-button');
    await press(textNode(root, 'Add Meeting'));
    expect(modal().initialMeeting).toBeUndefined();
  });

  it('closing it clears the meeting and resets errors', async () => {
    asAdmin({meetings: [meeting()]});
    const root = (await render()).root;
    await press(byLabel(root, 'Edit meeting')[0]);
    const before = modal().errors;
    await act(async () => modal().onClose());
    expect(modal()).toMatchObject({visible: false, initialMeeting: undefined});
    expect(modal().errors).toEqual({});
    expect(modal().errors).not.toBe(before);
  });

  it('saving a new meeting creates it, closes and force-reloads', async () => {
    asAdmin();
    const root = (await render()).root;
    await press(textNode(root, 'Add Meeting'));
    mockDispatch.mockClear();
    await act(async () => modal().onSubmit({name: 'New'}));
    expect(dispatched()).toEqual([
      {
        type: 'meetings/createMeeting',
        arg: {groupId: 'g1', meetingData: {name: 'New'}},
      },
      {type: 'meetings/fetchGroupMeetings', arg: {groupId: 'g1', force: true}},
      {type: 'meetings/fetchUpcomingInstances', id: 'g1'},
      {type: 'groups/fetchById', id: 'g1'},
    ]);
    expect(modal()).toMatchObject({visible: false, initialMeeting: undefined});
  });

  it('saving an edited meeting updates it by id', async () => {
    asAdmin({meetings: [meeting()]});
    const root = (await render()).root;
    await press(byLabel(root, 'Edit meeting')[0]);
    mockDispatch.mockClear();
    await act(async () => modal().onSubmit({time: '20:00'}));
    expect(dispatched()[0]).toEqual({
      type: 'meetings/updateMeeting',
      arg: {meetingId: 'm1', meetingData: {time: '20:00'}},
    });
  });

  it('editing a meeting without an id creates a new one', async () => {
    asAdmin({meetings: [meeting({id: undefined})]});
    const root = (await render()).root;
    await press(byLabel(root, 'Edit meeting')[0]);
    mockDispatch.mockClear();
    await act(async () => modal().onSubmit({name: 'Copy'}));
    expect(dispatched()[0].type).toBe('meetings/createMeeting');
  });

  it('shows "Saving meeting..." while the save is in flight', async () => {
    asAdmin();
    const root = (await render()).root;
    await press(textNode(root, 'Add Meeting'));
    let finish!: () => void;
    mockDispatch.mockReturnValueOnce({
      unwrap: () => new Promise<void>(r => (finish = r)),
    });
    let saving!: Promise<void>;
    await act(async () => {
      saving = modal().onSubmit({name: 'New'});
    });
    expect(texts(root)).toContain('Saving meeting...');
    await act(async () => {
      finish();
      await saving;
    });
    expect(texts(root)).not.toContain('Saving meeting...');
  });

  it('a failed save alerts the server message and keeps the form open', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    asAdmin();
    const root = (await render()).root;
    await press(textNode(root, 'Add Meeting'));
    mockDispatch.mockClear();
    mockDispatch.mockReturnValueOnce(fail(new Error('Day is required')));
    await act(async () => modal().onSubmit({}));
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'Day is required');
    expect(modal().visible).toBe(true);
    expect(dispatched()).toHaveLength(1);
    expect(texts(root)).not.toContain('Saving meeting...');
  });

  it('a failed save without a message alerts the fallback', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    asAdmin();
    await render();
    mockDispatch.mockReturnValueOnce(fail('rejected'));
    await act(async () => modal().onSubmit({}));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to save meeting. Please try again.',
    );
  });
});
