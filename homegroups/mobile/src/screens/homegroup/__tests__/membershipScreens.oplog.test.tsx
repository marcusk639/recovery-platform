/**
 * The membership and roles screens' loads against the normalized Firebase
 * operation log: TermsDashboardScreen (service positions), GroupPhoneListScreen
 * (member phone list), GroupElectionsScreen (elections) and
 * PendingAdminRequestsSection (requester lookups).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after these move to the modular API.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    setOptions: jest.fn(),
    addListener: jest.fn(() => jest.fn()),
  }),
  useRoute: () => ({params: {groupId: 'g1', groupName: 'G'}}),
  useFocusEffect: jest.fn(),
}));
jest.mock('../../../store', () => ({
  useAppSelector: () => ({id: 'g1', admins: ['u1']}),
}));
jest.mock('../../../store/slices/groupsSlice', () => ({
  selectGroupById: jest.fn(),
}));
jest.mock('react-native-html-to-pdf', () => ({generatePDF: jest.fn()}));
jest.mock('../../../models/GroupModel', () => ({GroupModel: {}}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import PendingAdminRequestsSection from '../../../components/groups/PendingAdminRequestsSection';
import GroupElectionsScreen from '../GroupElectionsScreen';
import GroupPhoneListScreen from '../GroupPhoneListScreen';
import TermsDashboardScreen from '../TermsDashboardScreen';

const mount = async (element: React.ReactElement) => {
  await act(async () => {
    renderer.create(element);
  });
};

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('TermsDashboardScreen reads the group service positions', async () => {
  await mount(<TermsDashboardScreen />);

  expect(getOpLog()).toEqual([
    {op: 'getDocs', path: 'groups/g1/servicePositions', constraints: []},
  ]);
  expect(Alert.alert).not.toHaveBeenCalled();
});

it('GroupPhoneListScreen reads members who share their phone', async () => {
  await mount(<GroupPhoneListScreen />);

  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'group_members',
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['where', 'showPhoneNumber', '==', true],
      ],
    },
  ]);
});

it('GroupElectionsScreen reads the group elections, newest first', async () => {
  await mount(<GroupElectionsScreen />);

  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'group_elections',
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['orderBy', 'createdAt', 'desc'],
      ],
    },
  ]);
});

it('PendingAdminRequestsSection reads each requester user doc', async () => {
  seedDoc('users/u3', {displayName: 'Sam'});
  const group = {
    id: 'g1',
    admins: ['u1'],
    pendingAdminRequests: [
      {uid: 'u3', requestedAt: new Date()},
      {uid: 'u4', requestedAt: new Date()},
    ],
  } as any;

  await mount(<PendingAdminRequestsSection group={group} />);

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'users/u3'},
    {op: 'get', path: 'users/u4'},
  ]);
});
