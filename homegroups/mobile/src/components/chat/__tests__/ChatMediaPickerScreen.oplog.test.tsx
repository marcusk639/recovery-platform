/**
 * ChatMediaPickerScreen's Storage uploads (group and DM paths, putFile then
 * getDownloadURL) against the storage call log, and the attachment it hands
 * to the chat models.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the screen moves to the modular API.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/storage', () =>
  require('../../../../__mocks__/firebase-modular/storage'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
const mockParams: Record<string, string> = {};
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({goBack: mockGoBack, setOptions: jest.fn()}),
  useRoute: () => ({params: mockParams}),
}));
jest.mock('react-native-image-picker', () => ({
  launchCamera: jest.fn(),
  launchImageLibrary: jest.fn(async () => ({
    assets: [{uri: 'file:///photo.jpg', fileName: 'photo.jpg'}],
  })),
}));
jest.mock('../../../utils/pickLocalFile', () => ({
  pickLocalFile: jest.fn(async () => ({
    uri: 'file:///notes.pdf',
    name: 'notes.pdf',
    type: 'application/pdf',
  })),
}));
jest.mock('../../../models/ChatModel', () => ({
  ChatModel: {sendMessage: jest.fn(async () => ({}))},
}));
jest.mock('../../../models/DirectMessageModel', () => ({
  DirectMessageModel: {sendMessage: jest.fn(async () => ({}))},
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getStorageLog,
  resetStorageLog,
} from '../../../../__mocks__/firebase-modular/storage';
import {ChatModel} from '../../../models/ChatModel';
import {DirectMessageModel} from '../../../models/DirectMessageModel';
import ChatMediaPickerScreen from '../ChatMediaPickerScreen';
import {launchCamera, launchImageLibrary} from 'react-native-image-picker';

type Tree = renderer.ReactTestRenderer;
const NOW = 1773154800000;

const mount = async () => {
  let tree: Tree;
  await act(async () => {
    tree = renderer.create(<ChatMediaPickerScreen />);
  });
  return tree!;
};
/** Presses the nearest pressable ancestor of the text `label`. */
const pressText = async (tree: Tree, label: string) => {
  let node: renderer.ReactTestInstance | null = tree.root.find(
    n => n.type === 'Text' && n.props.children === label,
  );
  while (node && !node.props.onPress) {
    node = node.parent;
  }
  await act(async () => {
    await node!.props.onPress();
  });
};

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetStorageLog();
  Object.keys(mockParams).forEach(k => delete mockParams[k]);
  setCurrentUser({uid: 'u1'});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('uploads a group image under chat_media/<groupId> and sends it to the group chat', async () => {
  Object.assign(mockParams, {context: 'group', groupId: 'g1'});
  const path = `chat_media/g1/u1_${NOW}.jpg`;

  const tree = await mount();
  await pressText(tree, 'Photo Library');
  await pressText(tree, 'Send');

  // The Storage rules for chat_media require an image/* contentType and a
  // file name starting with `<uid>_`; putFile sends no contentType unless
  // given one.
  expect(getStorageLog()).toEqual([
    {
      op: 'putFile',
      path,
      file: 'file:///photo.jpg',
      metadata: {contentType: 'image/jpeg'},
    },
    {op: 'getDownloadURL', path},
  ]);
  expect(ChatModel.sendMessage).toHaveBeenCalledWith(
    'g1',
    '📷 Image',
    [
      {
        type: 'image',
        url: `https://mock-storage/${path}`,
        name: `u1_${NOW}.jpg`,
      },
    ],
    null,
    false,
  );
  expect(mockGoBack).toHaveBeenCalled();
});

it('uploads a DM image under dm_media/<threadId> as <uid>_..., with the picked image type', async () => {
  (launchImageLibrary as jest.Mock).mockResolvedValueOnce({
    assets: [
      {uri: 'file:///shot.png', fileName: 'shot.png', type: 'image/png'},
    ],
  });
  Object.assign(mockParams, {context: 'dm', threadId: 'u1_u2'});
  const path = `dm_media/u1_u2/u1_${NOW}.jpg`;

  const tree = await mount();
  await pressText(tree, 'Photo Library');
  await pressText(tree, 'Send');

  expect(getStorageLog()).toEqual([
    {
      op: 'putFile',
      path,
      file: 'file:///shot.png',
      metadata: {contentType: 'image/png'},
    },
    {op: 'getDownloadURL', path},
  ]);
  expect(DirectMessageModel.sendMessage).toHaveBeenCalledWith(
    'u1_u2',
    '📷 Image',
    [
      {
        type: 'image',
        url: `https://mock-storage/${path}`,
        name: `u1_${NOW}.jpg`,
      },
    ],
  );
});

it('sends image/jpeg for a camera photo whose type is not an image type', async () => {
  (launchCamera as jest.Mock).mockResolvedValueOnce({
    assets: [{uri: 'file:///cam.jpg', type: 'application/octet-stream'}],
  });
  Object.assign(mockParams, {context: 'group', groupId: 'g1'});

  const tree = await mount();
  await pressText(tree, 'Take Photo');
  await pressText(tree, 'Send');

  expect(getStorageLog()[0]).toEqual({
    op: 'putFile',
    path: `chat_media/g1/u1_${NOW}.jpg`,
    file: 'file:///cam.jpg',
    metadata: {contentType: 'image/jpeg'},
  });
});

it('uploads a DM file under dm_media/<threadId>, keeping the extension', async () => {
  Object.assign(mockParams, {context: 'dm', threadId: 'u1_u2'});
  const path = `dm_media/u1_u2/u1_${NOW}.pdf`;

  const tree = await mount();
  await pressText(tree, 'Document');
  await pressText(tree, 'Send');

  expect(getStorageLog()).toEqual([
    {op: 'putFile', path, file: 'file:///notes.pdf'},
    {op: 'getDownloadURL', path},
  ]);
  expect(DirectMessageModel.sendMessage).toHaveBeenCalledWith(
    'u1_u2',
    '📎 notes.pdf',
    [
      {
        type: 'file',
        url: `https://mock-storage/${path}`,
        name: 'notes.pdf',
        size: 0,
      },
    ],
  );
});

it('refuses to upload when signed out', async () => {
  Object.assign(mockParams, {context: 'group', groupId: 'g1'});
  const tree = await mount();
  await pressText(tree, 'Photo Library');
  setCurrentUser(null);

  await pressText(tree, 'Send');

  expect(getStorageLog()).toEqual([]);
  expect(Alert.alert).toHaveBeenCalledWith(
    'Error',
    'You must be logged in to send images',
  );
});
