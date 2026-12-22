/**
 * Shared harness for the GroupChatScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import type {ChatMessage} from '../models/ChatModel';

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockSetOptions = jest.fn();
// Stable across renders, like a real navigation object.
const mockNavigation = {
  navigate: mockNavigate,
  goBack: mockGoBack,
  setOptions: mockSetOptions,
};
export const mockRouteParams = {groupId: 'g1', groupName: 'Test Group'};
jest.mock('@react-navigation/native', () => {
  const {useEffect} = require('react');
  return {
    useNavigation: () => mockNavigation,
    useRoute: () => ({params: mockRouteParams}),
    useFocusEffect: (cb: () => void) => useEffect(cb, [cb]),
  };
});

type MockUser = {uid: string; displayName: string | null; photoURL?: string};
export const mockAuth: {currentUser: MockUser | null} = {currentUser: null};
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => mockAuth,
  ),
);

// group_chats/{groupId}: typing-indicator writes and the typing snapshot.
export const mockFieldDelete = {__fieldValue: 'delete'};
export const mockDoc = {
  ids: [] as string[],
  set: jest.fn((..._args: unknown[]) => Promise.resolve()),
  update: jest.fn((..._args: unknown[]) => Promise.resolve()),
  unsubscribe: jest.fn(),
  listeners: [] as ((snap: unknown) => void)[],
};
jest.mock('@react-native-firebase/firestore', () => {
  const fn: any = () => ({
    collection: (name: string) => ({
      doc: (id: string) => {
        mockDoc.ids.push(`${name}/${id}`);
        return {
          set: mockDoc.set,
          update: mockDoc.update,
          onSnapshot: (next: (snap: unknown) => void) => {
            mockDoc.listeners.push(next);
            return mockDoc.unsubscribe;
          },
        };
      },
    }),
  });
  fn.FieldValue = {delete: () => mockFieldDelete};
  fn.Timestamp = {now: () => ({toMillis: () => Date.now()})};
  return require('../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    fn,
  );
});

export type MockState = {
  messages: ChatMessage[];
  status: string;
  error: string | null;
  members: {id: string; name: string; photoUrl?: string}[];
  isMember: boolean;
};
export const mockState = {} as MockState;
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

/** Thunk results by action type; anything unlisted resolves. */
export const mockThunks: Record<string, () => Promise<unknown>> = {};
export const mockDispatch = jest.fn((action: {type: string}) => ({
  unwrap: () => (mockThunks[action.type] ?? (() => Promise.resolve()))(),
}));
const action = (actionType: string) =>
  jest.fn(
    (arg?: unknown) => ({type: actionType, arg} as {type: string; arg: any}),
  );
jest.mock('../store/slices/chatSlice', () => ({
  initializeGroupChat: action('chat/initialize'),
  fetchRecentMessages: action('chat/fetchRecent'),
  fetchEarlierMessages: action('chat/fetchEarlier'),
  sendMessage: action('chat/send'),
  markMessageAsRead: action('chat/markRead'),
  markChatAsRead: action('chat/markChatRead'),
  addReaction: action('chat/addReaction'),
  deleteMessage: action('chat/delete'),
  setMessages: action('chat/setMessages'),
  addOptimisticMessage: action('chat/addOptimistic'),
  removeOptimisticMessage: action('chat/removeOptimistic'),
  selectMessagesByGroup: () => mockState.messages,
  selectChatStatus: () => mockState.status,
  selectChatError: () => mockState.error,
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => mockState.members,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectIsGroupMember: () => mockState.isMember,
  fetchGroupById: action('groups/fetchById'),
}));

export const mockListen = {
  callbacks: [] as ((messages: ChatMessage[]) => void)[],
  unsubscribe: jest.fn(),
};
jest.mock('../models/ChatModel', () => ({
  ChatModel: {
    listenForMessages: jest.fn(
      (_groupId: string, cb: (messages: ChatMessage[]) => void) => {
        mockListen.callbacks.push(cb);
        return mockListen.unsubscribe;
      },
    ),
  },
}));
export const mockIsGroupAdmin = jest.fn();
jest.mock('../models/GroupModel', () => ({
  GroupModel: {isGroupAdmin: (...a: unknown[]) => mockIsGroupAdmin(...a)},
}));
export const mockCheckCanMessage = jest.fn();
jest.mock('../models/DirectMessageModel', () => ({
  DirectMessageModel: {
    checkCanMessage: (...a: unknown[]) => mockCheckCanMessage(...a),
  },
  generateThreadId: (a: string, b: string) => `thread_${a}_${b}`,
}));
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

import GroupChatScreen from '../screens/homegroup/GroupChatScreen';
export {
  addOptimisticMessage,
  addReaction,
  deleteMessage,
  fetchEarlierMessages,
  fetchRecentMessages,
  initializeGroupChat,
  markChatAsRead,
  markMessageAsRead,
  removeOptimisticMessage,
  sendMessage,
  setMessages,
} from '../store/slices/chatSlice';
export {fetchGroupById} from '../store/slices/groupsSlice';
export {ChatModel} from '../models/ChatModel';

export const NOW = new Date('2026-01-05T15:30:00Z').getTime();
export const msg = (id: string, fields: Partial<ChatMessage> = {}) =>
  ({
    id,
    groupId: 'g1',
    senderId: 'other',
    senderName: 'Alice',
    text: `text ${id}`,
    sentAt: NOW,
    readBy: {},
    attachments: [],
    reactions: {},
    ...fields,
  } as ChatMessage);

export function resetState(overrides: Partial<MockState> = {}) {
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Test Group'});
  mockAuth.currentUser = {uid: 'user1', displayName: 'Me', photoURL: undefined};
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.keys(mockThunks).forEach(k => delete mockThunks[k]);
  mockDoc.ids.length = 0;
  mockDoc.listeners.length = 0;
  mockListen.callbacks.length = 0;
  Object.assign(mockState, {
    messages: [],
    status: 'succeeded',
    error: null,
    members: [],
    isMember: true,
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
    tree = renderer.create(<GroupChatScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id);
export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

export const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === 'Text')
    .map(n => [n.props.children].flat(Infinity).join(''));

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).some(t => t.includes(text));

export const press = (root: ReactTestInstance, id: string) =>
  act(() => {
    byTestID(root, id)[0].props.onPress();
  });

export async function pressAsync(root: ReactTestInstance, id: string) {
  await act(async () => {
    byTestID(root, id)[0].props.onPress();
    await flush();
  });
}

export function type(root: ReactTestInstance, text: string) {
  act(() => byTestID(root, 'chat-message-input')[0].props.onChangeText(text));
}

export function longPress(root: ReactTestInstance, messageId: string) {
  act(() => byTestID(root, `chat-message-${messageId}`)[0].props.onLongPress());
}

export const alertButton = (call: number, text: string) =>
  (Alert.alert as jest.Mock).mock.calls[call][2].find(
    (b: {text: string}) => b.text === text,
  );
export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    mockIsGroupAdmin.mockResolvedValue(false);
    mockCheckCanMessage.mockResolvedValue({canMessage: true});
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
}

export {act};
