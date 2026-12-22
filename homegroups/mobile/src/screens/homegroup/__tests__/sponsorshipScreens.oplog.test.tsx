/**
 * The sponsorship screens' own Firebase traffic against the normalized
 * operation log: SponsorChat (sponsee step-access read, sponsor side only),
 * MySponsorships (active sponsorships both ways and pending requests across
 * every group's sponsorshipRequests) and GroupSponsors (getCrossGroupSponsors).
 * The sponsorship thunks they dispatch are mocked here and pinned in
 * sponsorshipThunks.oplog.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c-2,
 * sponsorship): written and passing on the namespaced API, and must pass
 * unchanged after these screens move to the modular API.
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
  useNavigation: () => ({navigate: jest.fn(), setOptions: jest.fn()}),
  useRoute: () => ({
    params: {
      groupId: 'g1',
      sponsorId: 's1',
      sponseeId: 'a1',
      sponsorName: 'Sid',
      sponseeName: 'Ann',
    },
  }),
}));
jest.mock('../../../store', () => ({
  useAppDispatch: () => jest.fn(() => Promise.resolve()),
  useAppSelector: (select: (state: unknown) => unknown) =>
    select({sponsorship: {chatMessages: {}, loading: false}}),
}));
jest.mock('../../../store/slices/sponsorshipSlice', () => ({
  fetchSponsorChatMessages: jest.fn(),
  sendSponsorChatMessage: jest.fn(),
  updateSponsorshipStatus: jest.fn(),
  acceptSponsorshipRequest: jest.fn(),
  rejectSponsorshipRequest: jest.fn(),
  requestSponsorship: jest.fn(),
  selectAllSponsorships: () => [],
}));
jest.mock('../../../store/slices/authSlice', () => ({
  selectUserData: () => null,
  selectUser: () => null,
}));
jest.mock('../../../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => [],
}));
jest.mock('../../../components/UserImage', () => 'UserImage');
jest.mock('@react-native-vector-icons/ionicons/static', () => 'Icon');
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import MySponsorshipsScreen from '../../sponsorship/MySponsorshipsScreen';
import GroupSponsorsScreen from '../GroupSponsorsScreen';
import SponsorChatScreen from '../SponsorChatScreen';

const mount = async (element: React.ReactElement) => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree!;
};

beforeEach(() => {
  resetOpLog();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('SponsorChatScreen reads the sponsee step progress only for the sponsor', async () => {
  setCurrentUser({uid: 'a1'});
  await mount(<SponsorChatScreen />);
  setCurrentUser({uid: 's1'});
  await mount(<SponsorChatScreen />);

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'users/a1/stepProgress/current'},
  ]);
});

it('MySponsorshipsScreen reads sponsorships and every group request', async () => {
  setCurrentUser({uid: 'u1'});
  seedDoc('groups/g1/sponsorshipRequests/r1', {
    sponsorId: 'u1',
    sponseeId: 'a1',
    sponseeName: 'Quinn',
    status: 'pending',
  });

  const tree = await mount(<MySponsorshipsScreen />);

  const texts = tree.root
    .findAll(n => n.type === 'Text')
    .map(n => [n.props.children].flat().join(''));
  expect(texts.some(t => t.includes('Quinn'))).toBe(true);
  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'sponsorships',
      constraints: [
        ['where', 'sponsorId', '==', 'u1'],
        ['where', 'status', '==', 'active'],
      ],
    },
    {
      op: 'getDocs',
      path: 'sponsorships',
      constraints: [
        ['where', 'sponseeId', '==', 'u1'],
        ['where', 'status', '==', 'active'],
      ],
    },
    {
      op: 'getDocs',
      path: 'sponsorshipRequests',
      constraints: [
        ['where', 'sponsorId', '==', 'u1'],
        ['where', 'status', '==', 'pending'],
      ],
    },
    {
      op: 'getDocs',
      path: 'sponsorshipRequests',
      constraints: [
        ['where', 'sponseeId', '==', 'u1'],
        ['where', 'status', '==', 'pending'],
      ],
    },
  ]);
});

it('GroupSponsorsScreen calls getCrossGroupSponsors in my-groups mode', async () => {
  setCurrentUser({uid: 'u1'});
  seedCall('getCrossGroupSponsors', {sponsors: []});

  const tree = await mount(<GroupSponsorsScreen />);
  const [toggle] = tree.root.findAll(
    n =>
      typeof n.props.onPress === 'function' &&
      n.props.onPress.toString().includes("'my_groups'"),
  );
  await act(async () => {
    toggle.props.onPress();
  });

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'getCrossGroupSponsors', data: {}},
  ]);
  expect(Alert.alert).not.toHaveBeenCalled();
});
