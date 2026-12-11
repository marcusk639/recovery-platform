/**
 * GroupOverviewScreen's Firebase surface against the normalized operation log:
 * the Stripe Connect onboarding callable (createStripeAccountLink) and the
 * group chat listener behind the unread badge.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money):
 * written and passing on the namespaced API, and must pass unchanged after the
 * screen moves to the modular API. The store and child-component mocks are
 * the ones src/__tests__/GroupOverviewScreen.test.tsx uses.
 */
import React from 'react';
import {Alert, Linking} from 'react-native';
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

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: jest.fn(),
    setOptions: jest.fn(),
    dispatch: jest.fn(),
  }),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'Test Group'},
    name: 'GroupOverview',
  }),
  useFocusEffect: (cb: () => void) => {
    cb();
    return () => {};
  },
  useIsFocused: () => true,
}));

const mockTrialStatus = {
  isInTrial: false,
  isActive: false,
  isExpired: true,
  daysRemaining: 0,
};
jest.mock('../../../hooks/useTrialStatus', () => () => mockTrialStatus);

// --- Firebase auth: user1 is logged in ---
// --- Redux store: call selector with empty state; each slice returns mock data ---
const mockDispatch = jest.fn(() => ({unwrap: () => Promise.resolve([])}));
jest.mock('../../../store', () => ({
  useAppSelector: (selector: (state: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));

const mockGroup = {
  id: 'g1',
  name: 'Test Group',
  admins: ['user1'],
  isClaimed: true,
  members: ['user1'],
  pendingAdminRequests: [],
  stripeConnectAccountId: 'acct_1' as string | null,
  paymentLinks: {},
  subscriptionStatus: 'canceled',
};

jest.mock('../../../store/slices/groupsSlice', () => ({
  selectGroupById: () => mockGroup,
  selectGroupsStatus: () => 'succeeded',
  selectIsGroupMember: () => true,
  fetchGroupById: jest.fn(() => ({type: 'groups/fetchById'})),
  leaveGroup: jest.fn(() => ({type: 'groups/leave'})),
  requestGroupAdminAccess: jest.fn(() => ({type: 'groups/requestAdmin'})),
  joinGroup: jest.fn(() => ({type: 'groups/join'})),
}));

jest.mock('../../../store/slices/announcementsSlice', () => ({
  selectAnnouncementsByGroupId: () => [],
  fetchAnnouncementsForGroup: jest.fn(() => ({type: 'announcements/fetch'})),
}));

jest.mock('../../../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => [],
  selectGroupMilestones: () => [],
  fetchGroupMembers: jest.fn(() => ({type: 'members/fetch'})),
  fetchGroupMilestones: jest.fn(() => ({type: 'milestones/fetch'})),
}));

jest.mock('../../../store/slices/meetingsSlice', () => ({
  selectGroupMeetings: () => [],
  selectGroupMeetingInstanceIds: () => [],
  selectAllMeetingInstances: () => ({}),
  fetchGroupMeetings: jest.fn(() => ({type: 'meetings/fetch'})),
  fetchUpcomingMeetingInstances: jest.fn(() => ({type: 'instances/fetch'})),
}));

jest.mock('../../../store/slices/sponsorshipSlice', () => ({
  selectActiveSponsorship: () => undefined,
  fetchGroupSponsorships: jest.fn(() => ({type: 'sponsorship/fetch'})),
}));

jest.mock('../../../store/slices/reportsSlice', () => ({
  selectPendingReportCount: () => 0,
  fetchPendingReportCount: jest.fn(() => ({type: 'reports/fetchCount'})),
}));

jest.mock('../../../store/slices/authSlice', () => ({
  fetchUserData: jest.fn(() => ({type: 'auth/fetchUser'})),
}));

jest.mock('../../../store/slices/servicePositionsSlice', () => ({
  selectMemberServicePositionsForGroup: () => [],
  fetchServicePositionsForGroup: jest.fn(() => ({
    type: 'servicePositions/fetch',
  })),
}));

jest.mock('../../../store/slices/chatSlice', () => ({
  selectUnreadCount: () => 0,
  fetchUnreadCount: jest.fn(() => ({type: 'chat/fetchUnread'})),
}));

// --- Firestore: capture the group_chats/{groupId} onSnapshot callback so
// tests can simulate document changes without a real listener firing. ---
// --- Native deps not covered by jest.setup.js ---
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

// --- Child components with their own complex dependency trees ---
jest.mock('../../../components/payments/SubscriptionWebView', () => () => null);
jest.mock('../../../components/payments/AdminValuePropModal', () => () => null);
jest.mock(
  '../../../components/subscription/TrialStatusBanner',
  () => () => null,
);
jest.mock('../../../components/groups/GroupSwitcherModal', () => () => null);
jest.mock('../../../components/groups/AdminRequestCard', () => () => null);
jest.mock(
  '../../../components/groups/PendingAdminRequestsSection',
  () => () => null,
);
jest.mock('../../../components/groups/GroupInviteModal', () => () => null);
jest.mock('../../../components/invites/InviteShareSheet', () => () => null);
jest.mock('../../../components/common/OfflineBanner', () => () => null);
jest.mock('../../../components/common/UnreadBadge', () => () => null);
jest.mock('../../../models/GroupModel', () => ({
  GroupModel: {claimGroup: jest.fn(() => Promise.resolve())},
}));

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import GroupOverviewScreen from '../GroupOverviewScreen';

const render = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupOverviewScreen />);
  });
  return tree!;
};

const continueStripeSetup = async (tree: renderer.ReactTestRenderer) => {
  await act(async () => {
    tree.root
      .findByProps({testID: 'group-admin-stripe-setup-button'})
      .props.onPress();
  });
  await act(async () => {
    tree.root
      .findByProps({testID: 'stripe-setup-continue-button'})
      .props.onPress();
  });
  // onPress starts the setup without awaiting it.
  await act(async () => {});
};

beforeEach(() => {
  jest.clearAllMocks();
  resetOpLog();
  mockDispatch.mockReturnValue({unwrap: () => Promise.resolve([])});
  setCurrentUser({uid: 'user1', email: 'admin@test.com'});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  setCurrentUser(null);
});

it('listens to the group chat document for the unread badge', async () => {
  seedDoc('group_chats/g1', {lastMessageAt: new Date()});

  await render();

  expect(getOpLog()).toEqual([{op: 'listen', path: 'group_chats/g1'}]);
});

it('asks for a Stripe Connect onboarding link for the group and opens it', async () => {
  const tree = await render();
  resetOpLog();
  seedCall('createStripeAccountLink', {url: 'https://connect.test/onboard'});

  await continueStripeSetup(tree);

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'createStripeAccountLink',
      data: {
        groupId: 'g1',
        refreshUrl: 'homegroups-app://group-overview',
        returnUrl: 'homegroups-app://group-overview',
      },
    },
  ]);
  expect(Linking.openURL).toHaveBeenCalledWith('https://connect.test/onboard');
});

it('reports a failed onboarding link and opens nothing', async () => {
  failNext('call', new Error('stripe down'), 'createStripeAccountLink');
  const tree = await render();

  await continueStripeSetup(tree);

  expect(Alert.alert).toHaveBeenCalledWith(
    'Error',
    'Failed to set up donations. Please try again later.',
  );
  expect(Linking.openURL).not.toHaveBeenCalled();
});
