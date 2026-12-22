/**
 * The direct-message screens' own Firestore calls against the normalized
 * Firebase operation log: ConversationsListScreen (muted-thread read and the
 * thread listener) and DirectMessageScreen (mute state read and toggle).
 * Thread and message I/O goes through DirectMessageModel (its own suites).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * these screens move to the modular API.
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
const mockSetOptions = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    setOptions: mockSetOptions,
  }),
  useRoute: () => ({
    params: {threadId: 'u1_u2', otherUserId: 'u2', otherUserName: 'Sam'},
  }),
  useFocusEffect: jest.fn(),
}));
const mockDispatch = jest.fn(() => ({
  unwrap: () => Promise.resolve('u1_u2'),
}));
jest.mock('../../../store', () => ({
  useAppSelector: () => [],
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../../../store/slices/directMessagesSlice', () => ({
  fetchConversations: jest.fn(() => ({type: 'x'})),
  initializeThread: jest.fn(() => ({type: 'x'})),
  fetchRecentMessages: jest.fn(() => ({type: 'x'})),
  setMessages: jest.fn(() => ({type: 'x'})),
  markMessageAsRead: jest.fn(() => ({type: 'x'})),
  selectAllConversations: jest.fn(),
  selectMessagesByThread: jest.fn(),
  selectDirectMessagesStatus: jest.fn(),
  selectDirectMessagesError: jest.fn(),
  selectHasMoreConversations: jest.fn(),
  selectLastConversationThreadId: jest.fn(),
}));
jest.mock('../../../models/DirectMessageModel', () => ({
  DirectMessageModel: {listenForMessages: jest.fn(() => jest.fn())},
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);
jest.mock('../../../components/chat/MessageBubble', () => () => null);
jest.mock('../../../components/chat/MessageInput', () => () => null);
jest.mock('../../../components/chat/ReactionPicker', () => () => null);
jest.mock('../../../components/chat/ImageViewer', () => () => null);
jest.mock(
  '../../../components/moderation/ReportContentModal',
  () => () => null,
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import ConversationsListScreen from '../ConversationsListScreen';
import DirectMessageScreen from '../DirectMessageScreen';

const mount = async (element: React.ReactElement) => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree!;
};

/** Presses the mute button from the latest header options. */
const pressMute = async () => {
  const options = mockSetOptions.mock.calls.at(-1)[0];
  await act(async () => {
    await options.headerRight().props.onPress();
  });
};

beforeEach(() => {
  resetOpLog();
  mockSetOptions.mockClear();
  setCurrentUser({uid: 'u1'});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.restoreAllMocks();
});

it("ConversationsListScreen reads the user's muted threads and listens to their threads", async () => {
  seedDoc('users/u1', {mutedThreads: ['u1_u3']});

  const tree = await mount(<ConversationsListScreen />);
  act(() => tree.unmount());

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'users/u1'},
    {
      op: 'listen',
      path: 'direct_message_threads',
      constraints: [['where', 'participants', 'array-contains', 'u1']],
    },
  ]);
});

it('ConversationsListScreen touches nothing when signed out', async () => {
  setCurrentUser(null);

  await mount(<ConversationsListScreen />);

  expect(getOpLog()).toEqual([]);
});

it('DirectMessageScreen reads the mute state, then mutes and unmutes the thread', async () => {
  seedDoc('users/u1', {mutedThreads: []});

  await mount(<DirectMessageScreen />);
  await pressMute();
  await pressMute();

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'users/u1'},
    {
      op: 'update',
      path: 'users/u1',
      data: {mutedThreads: {__fv: 'arrayUnion', items: ['u1_u2']}},
    },
    {
      op: 'update',
      path: 'users/u1',
      data: {mutedThreads: {__fv: 'arrayRemove', items: ['u1_u2']}},
    },
  ]);
  expect(readDoc('users/u1')).toEqual({mutedThreads: []});
});

it('DirectMessageScreen starts muted when the thread is in mutedThreads', async () => {
  seedDoc('users/u1', {mutedThreads: ['u1_u2']});

  await mount(<DirectMessageScreen />);
  await pressMute();

  expect(getOpLog()[1]).toEqual({
    op: 'update',
    path: 'users/u1',
    data: {mutedThreads: {__fv: 'arrayRemove', items: ['u1_u2']}},
  });
});
