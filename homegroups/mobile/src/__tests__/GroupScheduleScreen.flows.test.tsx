import {
  asAdmin,
  byLabel,
  instance,
  meeting,
  mockCallable,
  mockDispatch,
  mockHttpsCallable,
  mockNavigate,
  press,
  pressEvent,
  pressID,
  render,
  renderHeader,
  rerender,
  resetState,
  SCHEDULED,
  setUp,
  texts,
  withInstances,
  Alert,
  Share,
} from './groupScheduleHarness';

// Characterization tests: pin navigation params and the Meeting Guide export.
setUp();

const params = {groupId: 'g1', groupName: 'Test Group'};

describe('GroupScheduleScreen — navigation', () => {
  it('the calendar shortcut opens GroupCalendar', async () => {
    await pressID((await render()).root, 'view-calendar-button');
    expect(mockNavigate.mock.calls).toEqual([['GroupCalendar', params]]);
  });

  it('the header calendar button opens GroupCalendar', async () => {
    await render();
    await press(byLabel(renderHeader(), 'View calendar')[0]);
    expect(mockNavigate.mock.calls).toEqual([['GroupCalendar', params]]);
  });

  it('uses the route groupName, not the group document name', async () => {
    resetState({group: {id: 'g1', name: 'Stored Name', admins: []}});
    await pressID((await render()).root, 'view-calendar-button');
    expect(mockNavigate).toHaveBeenCalledWith('GroupCalendar', params);
  });

  it('the QR button opens MeetingQRCode for that meeting', async () => {
    asAdmin({meetings: [meeting()]});
    await pressID((await render()).root, 'meeting-qr-button-m1');
    expect(mockNavigate.mock.calls).toEqual([
      [
        'MeetingQRCode',
        {groupId: 'g1', meetingId: 'm1', meetingName: 'Tuesday Night Group'},
      ],
    ]);
  });

  it('the QR button sends an empty meetingId for a meeting without id', async () => {
    asAdmin({meetings: [meeting({id: undefined})]});
    const root = (await render()).root;
    await press(byLabel(root, 'Show QR code')[0]);
    expect(mockNavigate).toHaveBeenCalledWith('MeetingQRCode', {
      groupId: 'g1',
      meetingId: '',
      meetingName: 'Tuesday Night Group',
    });
  });

  it.each([
    ['a member', resetState],
    ['an admin', asAdmin],
  ])(
    '%s pressing an instance row opens EditMeetingInstance',
    async (_l, as) => {
      as();
      withInstances([instance()]);
      await pressID((await render()).root, 'instance-item-i1');
      expect(mockNavigate.mock.calls).toEqual([
        ['EditMeetingInstance', {...params, instanceId: 'i1'}],
      ]);
    },
  );

  it('assign chair opens AssignChairperson and stops the row press', async () => {
    asAdmin();
    withInstances([instance({chairpersonId: 'u9'})]);
    const root = (await render()).root;
    const event = await press(byLabel(root, 'Assign chairperson')[0]);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(mockNavigate.mock.calls).toEqual([
      [
        'AssignChairperson',
        {
          ...params,
          instanceId: 'i1',
          currentChairpersonId: 'u9',
          scheduledAt: SCHEDULED.getTime(),
        },
      ],
    ]);
  });

  it('assign chair passes an undefined chair when none is set', async () => {
    asAdmin();
    withInstances([instance()]);
    await press(byLabel((await render()).root, 'Assign chairperson')[0]);
    expect(mockNavigate.mock.calls[0][1]).toHaveProperty(
      'currentChairpersonId',
      undefined,
    );
  });

  it('edit instance opens EditMeetingInstance and stops the row press', async () => {
    asAdmin();
    withInstances([instance()]);
    const root = (await render()).root;
    const event = await press(byLabel(root, 'Edit instance')[0]);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(mockNavigate.mock.calls).toEqual([
      ['EditMeetingInstance', {...params, instanceId: 'i1'}],
    ]);
  });

  it('the instance buttons crash without a press event', async () => {
    // Pinned: they call e.stopPropagation() unguarded.
    asAdmin();
    withInstances([instance()]);
    const root = (await render()).root;
    expect(() =>
      byLabel(root, 'Edit instance')[0].props.onPress(undefined),
    ).toThrow(/stopPropagation/);
  });
});

describe('GroupScheduleScreen — Meeting Guide export', () => {
  const exportButton = async () => {
    asAdmin();
    await render();
    return byLabel(renderHeader(), 'Export for meeting guide')[0];
  };

  it('announces, calls the function with the group and shares the CSV', async () => {
    mockCallable.mockResolvedValue({
      data: {csv: 'a,b', json: '[]', instructions: 'Send to intergroup'},
    });
    await press(await exportButton());
    expect(Alert.alert).toHaveBeenCalledWith(
      'Export for Meeting Guide',
      'Generating CSV and JSON for your intergroup or district...',
    );
    expect(mockHttpsCallable).toHaveBeenCalledWith('exportMeetingGuideFormat');
    expect(mockCallable).toHaveBeenCalledWith({groupId: 'g1'});
    expect(Share.share).toHaveBeenCalledWith({
      message: 'Send to intergroup\n\n--- CSV ---\na,b',
      title: 'Test Group - Meeting Guide Export',
    });
  });

  it('a failed call alerts the error message', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCallable.mockRejectedValue(new Error('not-found'));
    await press(await exportButton());
    expect(Alert.alert).toHaveBeenLastCalledWith('Export Failed', 'not-found');
    expect(Share.share).not.toHaveBeenCalled();
  });

  it('a failed share without a message alerts the fallback', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (Share.share as jest.Mock).mockRejectedValue({});
    await press(await exportButton());
    expect(Alert.alert).toHaveBeenLastCalledWith(
      'Export Failed',
      'Could not export meeting guide. Please try again.',
    );
  });

  it('dispatches nothing', async () => {
    const button = await exportButton();
    mockDispatch.mockClear();
    await press(button, pressEvent());
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(texts(renderHeader())).toEqual([]);
  });

  it('re-registers the header when admin status changes', async () => {
    const tree = await render();
    expect(byLabel(renderHeader(), 'Export for meeting guide')).toHaveLength(0);
    asAdmin();
    await rerender(tree);
    expect(byLabel(renderHeader(), 'Export for meeting guide')).toHaveLength(1);
  });
});
