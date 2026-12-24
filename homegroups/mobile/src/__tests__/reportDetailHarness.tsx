/**
 * Shared harness for the ReportDetailScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 *
 * Fixtures are obviously fake (no real names or report text), and nothing here
 * logs report contents.
 */
import React from 'react';
import {Alert, AlertButton} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {showMessage} from 'react-native-flash-message';

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: mockGoBack}),
  useRoute: () => ({params: mockRouteParams}),
}));

export type MockState = {
  report: Record<string, unknown> | undefined;
  status: string;
  /** Action type → value its unwrap() rejects with. */
  failures: Record<string, unknown>;
  /** Action types whose unwrap() never settles until released. */
  hold: Set<string>;
  modalBottom: number;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();
export const mockSelectedReportIds: unknown[] = [];

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/reportsSlice', () => ({
  selectReportById: (_state: unknown, id: unknown) => {
    mockSelectedReportIds.push(id);
    return mockState.report && mockState.report.id === id
      ? mockState.report
      : undefined;
  },
  selectReportsStatus: () => mockState.status,
  fetchReportById: jest.fn((id: string) => ({
    type: 'reports/fetchReportById',
    arg: id,
  })),
  reviewReport: jest.fn((arg: unknown) => ({
    type: 'reports/reviewReport',
    arg,
  })),
  banUser: jest.fn((arg: unknown) => ({type: 'reports/banUser', arg})),
}));
jest.mock('../hooks/useModalInsets', () => ({
  useModalInsets: () => ({top: 0, bottom: mockState.modalBottom}),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import ReportDetailScreen from '../screens/moderation/ReportDetailScreen';
export {
  fetchReportById,
  reviewReport,
  banUser,
} from '../store/slices/reportsSlice';
export {showMessage};

export const CREATED_AT = new Date(2026, 0, 15, 14, 30);
export const REVIEWED_AT = new Date(2026, 0, 16, 9, 5);
/** Two days after CREATED_AT. */
export const NOW = new Date(2026, 0, 17, 14, 30).getTime();

export const REPORTED_NAME = 'zed-fake-member';
export const REPORTER_NAME = 'quinn-fake-reporter';

export const fakeReport = (fields: Record<string, unknown> = {}) => ({
  id: 'r1',
  reporterId: 'reporter-uid',
  reporterName: REPORTER_NAME,
  reportedUserId: 'reported-uid',
  reportedUserName: REPORTED_NAME,
  groupId: 'g1',
  contentType: 'message',
  contentId: 'm1',
  contentSnapshot: 'fake snapshot text',
  reason: 'harassment',
  description: 'fake reporter notes',
  status: 'pending',
  createdAt: CREATED_AT,
  ...fields,
});

const releases: Array<() => void> = [];

/** Lets every held unwrap() resolve (or reject, per failures). */
export async function releaseHeld() {
  await act(async () => {
    releases.splice(0).forEach(r => r());
    await flush();
  });
}

function unwrapFor(action: {type?: string}) {
  const settle = () =>
    action?.type && action.type in mockState.failures
      ? Promise.reject(mockState.failures[action.type])
      : Promise.resolve();
  if (action?.type && mockState.hold.has(action.type)) {
    return () =>
      new Promise<void>(resolve => releases.push(resolve)).then(settle);
  }
  return settle;
}

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {
    reportId: 'r1',
    groupId: 'g1',
    groupName: 'Test Group',
  });
  mockSelectedReportIds.length = 0;
  releases.length = 0;
  Object.assign(mockState, {
    report: fakeReport(),
    status: 'succeeded',
    failures: {},
    hold: new Set<string>(),
    modalBottom: 0,
    ...overrides,
  });
}

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ReportDetailScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<ReportDetailScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNode = (root: ReactTestInstance, text: string) =>
  root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).includes(text);

export const hosts = (root: ReactTestInstance, type: string) =>
  root.findAll(n => n.type === type);

/** Icon names rendered, in tree order. */
export const iconNames = (root: ReactTestInstance) =>
  hosts(root, 'Icon').map(n => n.props.name);

/** Flattened style of a host node. */
export const styleOf = (node: ReactTestInstance) =>
  Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));

/** The nearest pressable ancestor (one with an onPress) of a node. */
export function pressableOf(node: ReactTestInstance): ReactTestInstance {
  let current: ReactTestInstance | null = node;
  while (current && typeof current.props.onPress !== 'function') {
    current = current.parent;
  }
  if (!current) {
    throw new Error('no pressable ancestor');
  }
  return current;
}

/**
 * Presses like a finger would: a disabled pressable is an error, not a no-op.
 * The handler is not awaited (a held unwrap would never settle); one macrotask
 * flush lets every already-settled promise run.
 */
export async function press(node: ReactTestInstance) {
  const pressable = pressableOf(node);
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    pressable.props.onPress();
    await flush();
  });
}

export async function pressText(root: ReactTestInstance, text: string) {
  const node = textNode(root, text);
  if (!node) {
    throw new Error(`no text "${text}"`);
  }
  await press(node);
}

/** The single host TextInput (the admin notes field). */
export const notesInput = (root: ReactTestInstance) =>
  hosts(root, 'TextInput')[0];

export async function typeNotes(root: ReactTestInstance, value: string) {
  await act(async () => {
    notesInput(root).props.onChangeText(value);
    await flush();
  });
}

export const alertSpy = () => Alert.alert as jest.Mock;

/** Buttons of the most recent Alert.alert call. */
export function lastAlertButtons(): AlertButton[] {
  const calls = alertSpy().mock.calls;
  return calls[calls.length - 1][2];
}

/** Presses a button of the most recent Alert.alert, by its text (not awaited, as press). */
export async function pressAlertButton(text: string) {
  const button = lastAlertButtons().find(b => b.text === text);
  if (!button) {
    throw new Error(`no alert button "${text}"`);
  }
  await act(async () => {
    button.onPress?.();
    await flush();
  });
}

export function dispatchedTypes() {
  return mockDispatch.mock.calls.map(c => c[0]?.type);
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockImplementation(action => ({unwrap: unwrapFor(action)}));
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
