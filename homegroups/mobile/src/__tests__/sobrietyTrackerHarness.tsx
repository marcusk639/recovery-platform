/**
 * Shared harness for the SobrietyTrackerScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import {Dimensions, StyleSheet} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockGoBack = jest.fn();
export const mockPopTo = jest.fn();
export const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    goBack: mockGoBack,
    popTo: mockPopTo,
    navigate: mockNavigate,
  }),
}));

export const mockState: {userData: Record<string, any> | null} = {
  userData: null,
};
export const mockDispatch = jest.fn();
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/authSlice', () => ({
  selectUserData: () => mockState.userData,
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import SobrietyTrackerScreen from '../screens/profile/SobrietyTrackerScreen';
import {logger} from '../utils/logger';

export const WINDOW_WIDTH = Dimensions.get('window').width;

/** The pinned wall clock every suite runs against. */
export const NOW = new Date('2026-06-15T12:00:00.000Z');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The ISO start date that is this long before NOW. */
export const startedAgo = (days: number, hours = 0, minutes = 0) =>
  new Date(
    NOW.getTime() - days * DAY - hours * HOUR - minutes * MINUTE,
  ).toISOString();

/** Puts a user with this sobriety start date in the store. */
export const withStartDate = (sobrietyStartDate: string | undefined) => {
  mockState.userData = {id: 'user1', displayName: 'Sam T.', sobrietyStartDate};
};

const isHost = (n: ReactTestInstance) => typeof n.type === 'string';
const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).join('');

/** Host nodes only, so a TouchableOpacity counts once, not twice. */
export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => isHost(n) && n.props.testID === id);

export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

export const one = (root: ReactTestInstance, id: string) => {
  const found = byTestID(root, id);
  if (found.length !== 1) {
    throw new Error(`Expected one "${id}", found ${found.length}`);
  }
  return found[0];
};

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

/** The Icon names rendered under `root`, in tree order. */
export const iconNames = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Icon').map(n => n.props.name);

export const flat = (n: ReactTestInstance) =>
  StyleSheet.flatten(n.props.style) ?? {};

/** The nearest pressable host around the Text that reads exactly `label`. */
function pressableFor(root: ReactTestInstance, label: string) {
  let node: ReactTestInstance | null =
    root.findAll(n => n.type === 'Text' && textOf(n) === label)[0] ?? null;
  while (node && !(isHost(node) && node.props.onClick !== undefined)) {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable around "${label}"`);
  }
  return node;
}

/** Presses the touchable with this testID, or the one around this label. */
export async function press(root: ReactTestInstance, labelOrId: string) {
  const target = has(root, labelOrId)
    ? one(root, labelOrId)
    : pressableFor(root, labelOrId);
  await act(async () => {
    target.props.onClick();
  });
}

/** Advances the fake clock (and its timers and animation frames). */
export async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** The scrollTo calls made on the medallion row's ScrollView. */
export function medallionScrolls(root: ReactTestInstance) {
  const scrollView = root.find(
    n => !isHost(n) && n.props.testID === 'sobriety-medallion-scrollview',
  );
  return (scrollView.instance.scrollTo as jest.Mock).mock.calls;
}

/** The progress bar's rendered width, e.g. '50%'. */
export function progressWidth(root: ReactTestInstance) {
  const section = one(root, 'sobriety-progress-section');
  const bar = section.find(
    n => isHost(n) && flat(n).backgroundColor === '#4CAF50',
  );
  return flat(bar).width;
}

/** The medallion chip (the circle) inside a medallion's touchable. */
export function medallionChip(root: ReactTestInstance, key: string) {
  return one(root, `sobriety-medallion-${key}`).find(
    n => isHost(n) && flat(n).borderWidth === 3,
  );
}

// A suite's first full-screen render runs ~1s locally but can pass Jest's 5s
// default on a loaded CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<SobrietyTrackerScreen />);
  });
  mounted.push(tree);
  return tree.root;
}

/** Replaces the store's user after mount and re-renders, as Redux would. */
export async function updateUserData(userData: Record<string, any> | null) {
  mockState.userData = userData;
  await act(async () => {
    mounted.forEach(tree => tree.update(<SobrietyTrackerScreen />));
  });
}

export const logSpies: Record<string, jest.SpyInstance> = {};

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    mockState.userData = null;
    for (const level of ['debug', 'warn', 'error'] as const) {
      logSpies[`logger.${level}`] = jest
        .spyOn(logger, level)
        .mockImplementation(() => {});
    }
    for (const level of ['log', 'info', 'warn', 'error'] as const) {
      logSpies[`console.${level}`] = jest
        .spyOn(console, level)
        .mockImplementation(() => {});
    }
  });
  afterEach(() => {
    act(() => mounted.splice(0).forEach(tree => tree.unmount()));
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
}

export {act};
