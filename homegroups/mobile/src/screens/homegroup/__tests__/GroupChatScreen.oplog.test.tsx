/**
 * GroupChatScreen's typing indicator (listener on the group_chats document,
 * debounced merge write, clears on send, inactivity and unmount) against the
 * normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the screen moves to the modular API. Chat thunks and models are mocked, as
 * in src/__tests__/GroupChatScreen.test.tsx.
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    setOptions: jest.fn(),
    dispatch: jest.fn(),
  }),
  useRoute: () => ({params: {groupId: 'g1', groupName: 'G'}}),
  useFocusEffect: (cb: () => void) => cb(),
  useIsFocused: () => true,
}));
const mockDispatch = jest.fn(() => ({unwrap: () => Promise.resolve([])}));
jest.mock('../../../store', () => ({
  useAppSelector: (selector: (state: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../../../store/slices/chatSlice', () => ({
  initializeGroupChat: jest.fn(() => ({type: 'x'})),
  fetchRecentMessages: jest.fn(() => ({type: 'x'})),
  fetchEarlierMessages: jest.fn(() => ({type: 'x'})),
  sendMessage: jest.fn(() => ({type: 'x'})),
  markMessageAsRead: jest.fn(() => ({type: 'x'})),
  markChatAsRead: jest.fn(() => ({type: 'x'})),
  addReaction: jest.fn(() => ({type: 'x'})),
  deleteMessage: jest.fn(() => ({type: 'x'})),
  setMessages: jest.fn(() => ({type: 'x'})),
  addOptimisticMessage: jest.fn(() => ({type: 'x'})),
  removeOptimisticMessage: jest.fn(() => ({type: 'x'})),
  selectMessagesByGroup: () => [],
  selectChatStatus: () => 'succeeded',
  selectChatError: () => null,
}));
jest.mock('../../../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => [],
}));
jest.mock('../../../store/slices/groupsSlice', () => ({
  selectIsGroupMember: () => true,
  fetchGroupById: jest.fn(() => ({type: 'x'})),
}));
jest.mock('../../../models/ChatModel', () => ({
  ChatModel: {listenForMessages: jest.fn(() => jest.fn())},
}));
jest.mock('../../../models/GroupModel', () => ({
  GroupModel: {isGroupAdmin: jest.fn(() => Promise.resolve(false))},
}));
jest.mock('../../../models/DirectMessageModel', () => ({
  DirectMessageModel: {checkCanMessage: jest.fn(() => Promise.resolve(false))},
  generateThreadId: jest.fn(() => 't1'),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);
jest.mock(
  '../../../components/moderation/ReportContentModal',
  () => () => null,
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {getOpLog, resetOpLog} from '../../../../__mocks__/firebase-modular/log';
import GroupChatScreen from '../GroupChatScreen';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const CHAT = 'group_chats/g1';
const clearTyping = {
  op: 'update',
  path: CHAT,
  data: {'typing.u1': {__fv: 'deleteField'}},
};

const mount = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupChatScreen />);
  });
  return tree!;
};
const type = (tree: renderer.ReactTestRenderer, text: string) =>
  act(() => {
    tree.root
      .findByProps({testID: 'chat-message-input'})
      .props.onChangeText(text);
  });

beforeEach(() => {
  jest.useFakeTimers({now: NOW});
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
});

it('listens to the group chat document on mount', async () => {
  await mount();

  expect(getOpLog()).toEqual([{op: 'listen', path: CHAT}]);
});

it('merges the typing entry once per debounce window, then clears it after 5s idle', async () => {
  const tree = await mount();
  resetOpLog();

  type(tree, 'h');
  type(tree, 'he');
  act(() => {
    jest.advanceTimersByTime(5000);
  });

  expect(getOpLog()).toEqual([
    {
      op: 'set',
      path: CHAT,
      data: {typing: {u1: {name: 'Pat', at: {__ts: NOW}}}},
      options: {merge: true},
    },
    clearTyping,
  ]);
});

it('clears the typing entry on send and on unmount', async () => {
  const tree = await mount();
  type(tree, 'hello');
  resetOpLog();

  await act(async () => {
    await tree.root.findByProps({testID: 'chat-send-button'}).props.onPress();
  });
  const afterSend = getOpLog();
  resetOpLog();
  act(() => {
    tree.unmount();
  });

  expect(afterSend[0]).toEqual(clearTyping);
  expect(getOpLog()).toEqual([clearTyping]);
});
