import React from 'react';
import {Linking, Platform} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {MeetingDetailsModal} from '../MeetingDetailsModal';
import {MeetingInstanceRow} from '../MeetingInstanceRow';
import {ScheduleHeaderButtons} from '../ScheduleHeaderButtons';
import type {Meeting, MeetingInstance} from '../../../../types';

jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

const mount = (element: React.ReactElement) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree.root;
};
const pressables = (root: ReactTestInstance) =>
  root.findAll(n => typeof n.props.onPress === 'function', {deep: false});
const textPressable = (root: ReactTestInstance, text: string) =>
  pressables(root).find(p =>
    p.findAll(n => n.type === 'Text').some(t => t.props.children === text),
  )!;

const meeting = {
  id: 'm1',
  name: 'Hope & Unity',
  type: 'Open',
  day: 'monday',
  time: '19:30',
  lat: 39.78,
  lng: -89.65,
} as Meeting;

describe('MeetingDetailsModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  });
  afterEach(() => jest.restoreAllMocks());

  it('opens a geo: URL on Android', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const root = mount(
      <MeetingDetailsModal meeting={meeting} visible onClose={jest.fn()} />,
    );
    act(() => textPressable(root, 'Get Directions').props.onPress());
    expect(Linking.openURL).toHaveBeenCalledWith(
      'geo:0,0?q=39.78,-89.65(Hope & Unity)',
    );
  });

  it('opens nothing off iOS and Android', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const root = mount(
      <MeetingDetailsModal meeting={meeting} visible onClose={jest.fn()} />,
    );
    act(() => textPressable(root, 'Get Directions').props.onPress());
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('renders an empty modal without a meeting', () => {
    const root = mount(
      <MeetingDetailsModal meeting={null} visible onClose={jest.fn()} />,
    );
    expect(root.findAll(n => n.type === 'Text')).toHaveLength(0);
  });
});

describe('MeetingInstanceRow', () => {
  const instance = {
    ...meeting,
    instanceId: 'i1',
    meetingId: 'm1',
    groupId: 'g1',
    scheduledAt: new Date(2026, 0, 15, 19, 30),
    isCancelled: false,
    templateUpdatedAt: new Date(2026, 0, 1),
  } as MeetingInstance;

  it('admin buttons stop the event, then act on the instance', () => {
    const onEdit = jest.fn();
    const onAssignChair = jest.fn();
    const root = mount(
      <MeetingInstanceRow
        instance={instance}
        isAdmin
        onEdit={onEdit}
        onAssignChair={onAssignChair}
      />,
    );
    const byLabel = (label: string) =>
      root.findAll(n => n.props.accessibilityLabel === label, {deep: false})[0];
    const assign = byLabel('Assign chairperson');
    const edit = byLabel('Edit instance');
    const event = {stopPropagation: jest.fn()};
    act(() => assign.props.onPress(event));
    act(() => edit.props.onPress(event));
    expect(event.stopPropagation).toHaveBeenCalledTimes(2);
    expect(onAssignChair).toHaveBeenCalledWith(instance);
    expect(onEdit).toHaveBeenCalledWith(instance);
  });
});

describe('ScheduleHeaderButtons', () => {
  it('passes the presses through', () => {
    const onExport = jest.fn();
    const onOpenCalendar = jest.fn();
    const root = mount(
      <ScheduleHeaderButtons
        isAdmin
        onExport={onExport}
        onOpenCalendar={onOpenCalendar}
      />,
    );
    const [exportButton, calendar] = pressables(root);
    act(() => exportButton.props.onPress());
    act(() => calendar.props.onPress());
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(onOpenCalendar).toHaveBeenCalledTimes(1);
  });
});
