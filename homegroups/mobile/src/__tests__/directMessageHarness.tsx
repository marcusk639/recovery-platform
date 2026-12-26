/**
 * Shared harness for the DirectMessageScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (and directMessageQueries),
 * which guarantees the mocks are registered before the screen is evaluated.
 *
 * The chat components (MessageBubble, MessageInput, ReactionPicker,
 * ImageViewer) render for real, so the suites drive the screen through the
 * testIDs the Maestro flows use. Fixtures are obviously fake: no real names,
 * message text or user ids.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import type {DirectMessage} from '../types';

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockSetOptions = jest.fn();
// Stable across renders, like a real navigation object.
const mockNavigation = {
  navigate: mockNavigate,
  goBack: mockGoBack,
  setOptions: mockSetOptions,
};
export const mockRouteParams: Record<string, string | undefined> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockRouteParams}),
}));

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/firestore', () =>
  require('../../__mocks__/firebase-modular/firestore'),
);

export const mockLogger = {error: jest.fn(), warn: jest.fn(), info: jest.fn()};
// Imports are hoisted above this module's consts: resolve mockLogger lazily.
jest.mock('../utils/logger', () => ({
  logger: {
    error: (...a: unknown[]) => mockLogger.error(...a),
    warn: (...a: unknown[]) => mockLogger.warn(...a),
    info: (...a: unknown[]) => mockLogger.info(...a),
  },
}));

export type MockState = {
  messagesByThread: Record<string, DirectMessage[]>;
  status: string;
  error: string | null;
};
export const mockState = {} as MockState;
/** Every thread id the screen asked the messages selector for, in order. */
export const mockSelectedThreadIds: string[] = [];
const mockStore = {
  version: 0,
  listeners: new Set<() => void>(),
  subscribe: (l: () => void) => {
    mockStore.listeners.add(l);
    return () => mockStore.listeners.delete(l);
  },
  getVersion: () => mockStore.version,
};
jest.mock('../store', () => {
  const {useSyncExternalStore} = require('react');
  return {
    useAppSelector: (selector: (s: object) => unknown) => {
      useSyncExternalStore(mockStore.subscribe, mockStore.getVersion);
      return selector({});
    },
    useAppDispatch: () => mockDispatch,
  };
});

/** Thunk results by action type; anything unlisted resolves undefined. */
export const mockThunks: Record<string, (arg: any) => Promise<unknown>> = {};
const dispatchThunk = (action: {type: string; arg?: unknown}) => ({
  unwrap: () =>
    (mockThunks[action.type] ?? (() => Promise.resolve()))(action.arg),
});
export const mockDispatch = jest.fn(dispatchThunk);
const action = (actionType: string) =>
  jest.fn(
    (arg?: unknown) => ({type: actionType, arg} as {type: string; arg: any}),
  );
jest.mock('../store/slices/directMessagesSlice', () => ({
  initializeThread: action('dm/initializeThread'),
  fetchRecentMessages: action('dm/fetchRecent'),
  fetchEarlierMessages: action('dm/fetchEarlier'),
  sendMessage: action('dm/send'),
  markMessageAsRead: action('dm/markRead'),
  addReaction: action('dm/addReaction'),
  deleteMessage: action('dm/delete'),
  addOptimisticMessage: action('dm/addOptimistic'),
  removeOptimisticMessage: action('dm/removeOptimistic'),
  setMessages: action('dm/setMessages'),
  selectMessagesByThread: (_state: unknown, threadId: string) => {
    mockSelectedThreadIds.push(threadId);
    return mockState.messagesByThread[threadId] ?? EMPTY;
  },
  selectDirectMessagesStatus: () => mockState.status,
  selectDirectMessagesError: () => mockState.error,
}));
const EMPTY: DirectMessage[] = [];

export type Subscription = {
  threadId: string;
  onMessages: (messages: DirectMessage[]) => void;
  options: unknown;
  unsubscribe: jest.Mock;
};
/** Every listenForMessages subscription, in the order they were opened. */
export const mockSubscriptions: Subscription[] = [];
jest.mock('../models/DirectMessageModel', () => ({
  DirectMessageModel: {
    listenForMessages: jest.fn(
      (
        threadId: string,
        onMessages: (messages: DirectMessage[]) => void,
        options: unknown,
      ) => {
        const unsubscribe = jest.fn();
        mockSubscriptions.push({threadId, onMessages, options, unsubscribe});
        return unsubscribe;
      },
    ),
  },
}));
/** Subscriptions opened and not yet closed. */
export const openSubscriptions = () =>
  mockSubscriptions.filter(s => s.unsubscribe.mock.calls.length === 0);

jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  '../components/moderation/ReportContentModal',
  () => (props: Record<string, any>) => {
    mockChildProps.ReportContentModal = props;
    return null;
  },
);

import {setCurrentUser} from '../../__mocks__/firebase-modular/auth';
import {resetOpLog} from '../../__mocks__/firebase-modular/log';
import DirectMessageScreen from '../screens/messages/DirectMessageScreen';
export {
  addOptimisticMessage,
  addReaction,
  deleteMessage,
  fetchEarlierMessages,
  fetchRecentMessages,
  initializeThread,
  markMessageAsRead,
  removeOptimisticMessage,
  sendMessage,
  setMessages,
} from '../store/slices/directMessagesSlice';
export {DirectMessageModel} from '../models/DirectMessageModel';
export {setCurrentUser};
export {
  failNext,
  getOpLog,
  readDoc,
  seedDoc,
} from '../../__mocks__/firebase-modular/log';

export const ME = 'me-uid';
export const PEER = 'peer-uid';
export const PEER_NAME = 'Test Peer';
export const ROUTE_THREAD = 'route-thread';
export const THREAD = 'resolved-thread';
export const NOW = new Date('2026-01-05T15:30:00Z').getTime();

export const msg = (id: string, fields: Partial<DirectMessage> = {}) =>
  ({
    id,
    threadId: THREAD,
    senderId: PEER,
    senderName: PEER_NAME,
    text: `fixture text ${id}`,
    sentAt: NOW,
    read: {},
    attachments: [],
    reactions: {},
    ...fields,
  } as DirectMessage);

export const signIn = (fields: Record<string, unknown> = {}) =>
  setCurrentUser({uid: ME, displayName: 'Test Me', photoURL: null, ...fields});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {
    threadId: ROUTE_THREAD,
    otherUserId: PEER,
    otherUserName: PEER_NAME,
    otherUserPhotoURL: undefined,
  });
  signIn();
  resetOpLog();
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.keys(mockThunks).forEach(k => delete mockThunks[k]);
  mockThunks['dm/initializeThread'] = () => Promise.resolve(THREAD);
  mockSubscriptions.length = 0;
  mockSelectedThreadIds.length = 0;
  Object.assign(mockState, {
    messagesByThread: {},
    status: 'succeeded',
    error: null,
    ...overrides,
  });
}

/** Changes store state the way a Redux update would: subscribers re-render. */
export function setStore(changes: Partial<MockState>) {
  act(() => {
    Object.assign(mockState, changes);
    mockStore.version += 1;
    mockStore.listeners.forEach(l => l());
  });
}
/** Puts `messages` in the store for the resolved thread. */
export const setMessagesInStore = (messages: DirectMessage[]) =>
  setStore({messagesByThread: {[THREAD]: messages}});

jest.setTimeout(20000); // first full render can be slow on a loaded CI runner

/** Microtask flush: works under both real and fake timers. */
export async function flush() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<DirectMessageScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

/** Re-renders the last mounted screen with a fresh element. */
export async function rerender() {
  await act(async () => {
    mounted[mounted.length - 1].update(<DirectMessageScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const setUp = () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockImplementation(dispatchThunk);
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    setCurrentUser(null);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
};

export {act};
