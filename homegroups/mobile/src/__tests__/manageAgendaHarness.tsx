/**
 * Shared harness for the ManageAgendaScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated. Fixtures are obviously fake.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
  useRoute: () => ({params: mockRouteParams}),
}));

export type FakeItem = {
  id: string;
  title: string;
  description?: string;
  presenter: string;
  type: string;
  timeAllotted?: number;
  order: number;
  status: string;
};
export type FakeMember = {id: string; userId?: string; name?: string};
export type MockState = {
  agenda: Record<string, FakeItem[]>;
  members: Record<string, FakeMember[]>;
  insets: {top: number; bottom: number};
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/businessMeetingsSlice', () => ({
  selectAgendaItems: jest.fn(
    (_state: unknown, meetingId: string) => mockState.agenda[meetingId] ?? [],
  ),
  addAgendaItem: jest.fn((arg: unknown) => ({type: 'agenda/add', arg})),
  updateAgendaItem: jest.fn((arg: unknown) => ({type: 'agenda/update', arg})),
  removeAgendaItem: jest.fn((arg: unknown) => ({type: 'agenda/remove', arg})),
  reorderAgendaItems: jest.fn((arg: unknown) => ({
    type: 'agenda/reorder',
    arg,
  })),
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMembersByGroupId: jest.fn(
    (_state: unknown, groupId: string) => mockState.members[groupId] ?? [],
  ),
}));
jest.mock('../hooks/useModalInsets', () => ({
  useModalInsets: () => mockState.insets,
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import ManageAgendaScreen from '../screens/homegroup/ManageAgendaScreen';
import {
  DESCRIPTION,
  icons,
  input,
  MINUTES,
  pressableOf,
  textNode,
  TITLE,
} from './manageAgendaQueries';
export * from './manageAgendaQueries';
export {
  selectAgendaItems,
  addAgendaItem,
  updateAgendaItem,
  removeAgendaItem,
  reorderAgendaItems,
} from '../store/slices/businessMeetingsSlice';
export {selectMembersByGroupId} from '../store/slices/membersSlice';

export const ok = {unwrap: () => Promise.resolve()};
export const rejecting = (reason: unknown) => ({
  unwrap: () => Promise.reject(reason),
});

export const item = (fields: Partial<FakeItem> = {}): FakeItem => ({
  id: 'item-1',
  title: 'Fake Item One',
  presenter: 'member-a',
  type: 'new_business',
  order: 0,
  status: 'pending',
  ...fields,
});

/** Three items in display order, each presented by a fake member. */
export const threeItems = (): FakeItem[] => [
  item({id: 'item-1', title: 'Fake Item One', order: 0}),
  item({id: 'item-2', title: 'Fake Item Two', order: 1, type: 'report'}),
  item({id: 'item-3', title: 'Fake Item Three', order: 2, type: 'other'}),
];

export const MEMBERS: FakeMember[] = [
  {id: 'doc-a', userId: 'member-a', name: 'Fake Member A'},
  {id: 'doc-b', userId: 'member-b', name: 'Fake Member B'},
  {id: 'member-c', name: 'Fake Member C'},
];

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {
    groupId: 'group-1',
    groupName: 'Fake Group',
    meetingId: 'meeting-1',
  });
  Object.assign(mockState, {
    agenda: {},
    members: {'group-1': MEMBERS},
    insets: {top: 0, bottom: 0},
    ...overrides,
  });
}

/** Seeds meeting-1's agenda. */
export const withItems = (items: FakeItem[]) =>
  resetState({agenda: {'meeting-1': items}});

jest.setTimeout(20000);

const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ManageAgendaScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

export async function rerender() {
  const tree = mounted[mounted.length - 1];
  await act(async () => {
    tree.update(<ManageAgendaScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

/** Presses like a finger would: a disabled pressable is an error, not a no-op. */
export async function press(node: ReactTestInstance) {
  const pressable = pressableOf(node);
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    await pressable.props.onPress();
    await flush();
  });
}

export const pressText = async (root: ReactTestInstance, text: string) =>
  press(textNode(root, text));

/** Presses the nth (0-based) icon with that name. */
export const pressIcon = async (
  root: ReactTestInstance,
  name: string,
  nth = 0,
) => press(icons(root, name)[nth]);

export async function type(
  root: ReactTestInstance,
  placeholder: string,
  value: string,
) {
  await act(async () => {
    input(root, placeholder).props.onChangeText(value);
  });
}

/** Picks a presenter through the picker modal by member name. */
export async function pickPresenter(root: ReactTestInstance, name: string) {
  await pressIcon(root, 'chevron-right');
  await pressText(root, name);
}

export const openAdd = (root: ReactTestInstance) => pressIcon(root, 'plus');

/** Opens add and fills a valid form (presenter Fake Member A). */
export async function fillAdd(
  root: ReactTestInstance,
  fields: {title?: string; description?: string; minutes?: string} = {},
) {
  await openAdd(root);
  await type(root, TITLE, fields.title ?? 'Fake Title');
  if (fields.description !== undefined) {
    await type(root, DESCRIPTION, fields.description);
  }
  if (fields.minutes !== undefined) {
    await type(root, MINUTES, fields.minutes);
  }
  await pickPresenter(root, 'Fake Member A');
}

/** The add dispatch for a fillAdd() form, with overrides. */
export const addCall = (fields: Record<string, unknown>) => ({
  type: 'agenda/add',
  arg: {
    meetingId: 'meeting-1',
    item: {
      title: 'Fake Title',
      description: undefined,
      type: 'new_business',
      presenter: 'member-a',
      timeAllotted: undefined,
      order: 0,
      status: 'pending',
      ...fields,
    },
  },
});

export let alertSpy: jest.SpyInstance;

/** Presses a button of the latest Alert.alert call by its text. */
export async function pressAlertButton(text: string) {
  const buttons = alertSpy.mock.calls.at(-1)?.[2] as
    | {text: string; onPress?: () => unknown}[]
    | undefined;
  const button = buttons?.find(b => b.text === text);
  if (!button) {
    throw new Error(`no alert button ${text}`);
  }
  await act(async () => {
    await button.onPress?.();
    await flush();
  });
}

export const alerts = () => alertSpy.mock.calls.map(c => [c[0], c[1]]);

export const dispatched = () => mockDispatch.mock.calls.map(c => c[0]);

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act, flush};
