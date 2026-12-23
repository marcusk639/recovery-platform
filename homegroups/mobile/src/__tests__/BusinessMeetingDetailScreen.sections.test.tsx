import {Text, TouchableOpacity} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  MEMBER_GROUP,
  agendaItem,
  alertMock,
  fails,
  icons,
  logs,
  meeting,
  mockDispatch,
  mockNavigate,
  mockResults,
  press,
  pressText,
  render,
  resetState,
  setUp,
  texts,
  updateAttendees,
} from './businessMeetingDetailHarness';

// Characterization tests: pin the collapsible agenda, attendance and minutes
// sections, and attendance taking, before the screen is split.
setUp();

const attendeeRow = (root: ReactTestInstance, name: string) => {
  // The name also appears under Meeting Roles; the attendance row is last.
  const label = root
    .findAll(
      n => n.type === Text && [n.props.children].flat().join('') === name,
    )
    .pop();
  let node: ReactTestInstance | null = label;
  while (node && node.type !== TouchableOpacity) {
    node = node.parent;
  }
  return node!;
};
const pressAttendee = (root: ReactTestInstance, name: string) =>
  press(attendeeRow(root, name));
const checkbox = (row: ReactTestInstance) =>
  row.find(n => n.type === 'Icon').props;

describe('BusinessMeetingDetailScreen — collapsible sections', () => {
  it('opens agenda and attendance and collapses minutes by default', async () => {
    const root = await render();
    const t = texts(root);
    expect(t).toContain('No agenda items yet');
    expect(t).toContain('Chair Person');
    expect(t).toContain('Minutes');
    expect(t).not.toContain('No minutes recorded yet');
    expect(t).not.toContain('Structured Minutes');
  });

  it('shows a chevron for each section: up when open, down when shut', async () => {
    const chevrons = icons(await render())
      .map(i => i.name)
      .filter(n => n.startsWith('chevron'));
    expect(chevrons).toEqual(['chevron-up', 'chevron-up', 'chevron-down']);
  });

  it('collapses an open section and reopens it on press', async () => {
    const root = await render();
    await pressText(root, 'Agenda (0)');
    expect(texts(root)).not.toContain('No agenda items yet');
    await pressText(root, 'Agenda (0)');
    expect(texts(root)).toContain('No agenda items yet');
  });

  it('opens the minutes section on press', async () => {
    const root = await render();
    await pressText(root, 'Minutes');
    expect(texts(root)).toContain('No minutes recorded yet');
  });

  it('toggles sections independently', async () => {
    const root = await render();
    await pressText(root, 'Attendance (1)');
    await pressText(root, 'Minutes');
    const t = texts(root);
    expect(t).toContain('No agenda items yet');
    expect(t.filter(x => x === 'Chair Person')).toHaveLength(1);
    expect(t).toContain('No minutes recorded yet');
  });
});

describe('BusinessMeetingDetailScreen — agenda', () => {
  const ITEMS = [
    agendaItem({
      id: 'a1',
      title: 'Treasurer report',
      type: 'report',
      status: 'completed',
      timeAllotted: 10,
      description: 'Monthly numbers',
      notes: 'Approved',
    }),
    agendaItem({id: 'a2', title: 'Coffee', type: 'old_business'}),
    agendaItem({
      id: 'a3',
      title: 'New chair',
      type: 'election',
      status: 'in_progress',
    }),
    agendaItem({
      id: 'a4',
      title: 'Lit',
      type: 'new_business',
      status: 'tabled',
    }),
    agendaItem({id: 'a5', title: 'Misc', type: 'other'}),
  ];

  it('counts the items in the section title', async () => {
    resetState({agenda: ITEMS});
    expect(texts(await render())).toContain('Agenda (5)');
  });

  it('numbers each item and labels its type', async () => {
    resetState({agenda: ITEMS});
    const t = texts(await render());
    expect(t).toEqual(
      expect.arrayContaining([
        '1.',
        'Treasurer report',
        'Report',
        '2.',
        'Old Business',
        '3.',
        'Election',
        '4.',
        'New Business',
        '5.',
        'Other',
      ]),
    );
  });

  it('shows the time allotted, description and notes when present', async () => {
    resetState({agenda: ITEMS});
    const t = texts(await render());
    expect(t).toEqual(
      expect.arrayContaining([
        '10 min',
        'Monthly numbers',
        'Notes:',
        'Approved',
      ]),
    );
    expect(t.filter(x => x === 'Notes:')).toHaveLength(1);
    expect(t.filter(x => x.endsWith(' min'))).toHaveLength(1);
  });

  it('shows a status icon per item, green only when completed', async () => {
    resetState({agenda: ITEMS});
    const STATUS = [
      'check-circle',
      'circle-outline',
      'progress-clock',
      'table-arrow-right',
    ];
    const statusIcons = icons(await render())
      .filter(i => STATUS.includes(i.name))
      .map(i => [i.name, i.color]);
    expect(statusIcons).toEqual([
      ['check-circle', '#4CAF50'],
      ['circle-outline', '#757575'],
      ['progress-clock', '#757575'],
      ['table-arrow-right', '#757575'],
      ['circle-outline', '#757575'],
    ]);
  });

  it('labels an unknown type as Other', async () => {
    resetState({agenda: [agendaItem({type: 'something'})]});
    expect(texts(await render())).toContain('Other');
  });

  it('shows an empty message without items', async () => {
    expect(texts(await render())).toContain('No agenda items yet');
  });

  it('lets an admin open Manage Agenda', async () => {
    const root = await render();
    await pressText(root, 'Manage Agenda');
    expect(mockNavigate).toHaveBeenCalledWith('ManageAgenda', {
      groupId: 'g1',
      groupName: 'Test Group',
      meetingId: 'bm1',
    });
  });

  it('hides Manage Agenda from a member', async () => {
    resetState({group: MEMBER_GROUP, agenda: ITEMS});
    expect(texts(await render())).not.toContain('Manage Agenda');
  });
});

describe('BusinessMeetingDetailScreen — attendance', () => {
  const attendanceCalls = () => (updateAttendees as jest.Mock).mock.calls;

  it('counts the attendees in the section title', async () => {
    resetState({meeting: meeting({attendees: ['u-chair', 'u-sec']})});
    expect(texts(await render())).toContain('Attendance (2)');
  });

  it('counts zero when the meeting has no attendee list', async () => {
    resetState({meeting: meeting({attendees: undefined})});
    expect(texts(await render())).toContain('Attendance (0)');
  });

  it('lists every member with a ticked or empty checkbox', async () => {
    resetState({meeting: meeting({attendees: ['u-chair', 'm3']})});
    const root = await render();
    expect(checkbox(attendeeRow(root, 'Chair Person'))).toMatchObject({
      name: 'checkbox-marked',
      color: '#4CAF50',
    });
    expect(checkbox(attendeeRow(root, 'Secretary Person'))).toMatchObject({
      name: 'checkbox-blank-outline',
      color: '#BDBDBD',
    });
    expect(checkbox(attendeeRow(root, 'No Uid')).name).toBe('checkbox-marked');
  });

  it('lets an admin mark a member present', async () => {
    const root = await render();
    await pressAttendee(root, 'Secretary Person');
    expect(attendanceCalls()).toEqual([
      [{meetingId: 'bm1', attendees: ['u-chair', 'u-sec']}],
    ]);
  });

  it('lets an admin mark a member absent', async () => {
    const root = await render();
    await pressAttendee(root, 'Chair Person');
    expect(attendanceCalls()).toEqual([[{meetingId: 'bm1', attendees: []}]]);
  });

  it('uses the member id for a member without a uid', async () => {
    resetState({meeting: meeting({attendees: undefined})});
    const root = await render();
    await pressAttendee(root, 'No Uid');
    expect(attendanceCalls()).toEqual([
      [{meetingId: 'bm1', attendees: ['m3']}],
    ]);
  });

  it('alerts when attendance fails to save, and logs nothing', async () => {
    mockResults['bm/updateAttendees'] = fails(new Error('denied'));
    const root = await render();
    await pressAttendee(root, 'Secretary Person');
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Failed to update attendance',
    );
    Object.values(logs).forEach(spy => expect(spy).not.toHaveBeenCalled());
  });

  it('disables the rows for a member and ignores presses', async () => {
    resetState({group: MEMBER_GROUP});
    const root = await render();
    const row = attendeeRow(root, 'Secretary Person');
    expect(row.props.disabled).toBe(true);
    const dispatched = mockDispatch.mock.calls.length;
    row.props.onPress();
    expect(mockDispatch.mock.calls.length).toBe(dispatched);
  });

  it('enables the rows for an admin', async () => {
    const row = attendeeRow(await render(), 'Secretary Person');
    expect(row.props.disabled).toBe(false);
  });
});
