/**
 * Shared harness for the GroupOverviewScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
    setOptions: jest.fn(),
  }),
  useRoute: () => ({params: mockRouteParams}),
}));

// Payment children render nothing but record their latest props, so suites
// can drive the claim -> value prop -> payment flow through their callbacks.
export const mockChildProps: Record<string, Record<string, any>> = {};

jest.mock('../hooks/useTrialStatus', () => () => ({
  isInTrial: false,
  isActive: true,
  isExpired: false,
  daysRemaining: 0,
}));

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      currentUser: {uid: 'user1', email: 'u@test.com'},
    }),
  ),
);

export type MockState = {
  group: Record<string, unknown> | undefined;
  isMember: boolean;
  members: {userId: string; roles?: string[]}[];
  instanceIds: string[];
  instances: Record<string, Record<string, unknown>>;
  pendingReportCount: number;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: () => mockState.group,
  selectGroupsStatus: () => 'succeeded',
  selectIsGroupMember: () => mockState.isMember,
  fetchGroupById: jest.fn(() => ({type: 'groups/fetchById'})),
  leaveGroup: jest.fn(() => ({type: 'groups/leave'})),
  requestGroupAdminAccess: jest.fn(() => ({type: 'groups/requestAdmin'})),
  joinGroup: jest.fn(() => ({type: 'groups/join'})),
}));
jest.mock('../store/slices/announcementsSlice', () => ({
  selectAnnouncementsByGroupId: () => [],
  fetchAnnouncementsForGroup: jest.fn(() => ({type: 'announcements/fetch'})),
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => mockState.members,
  selectGroupMilestones: () => [],
  fetchGroupMembers: jest.fn(() => ({type: 'members/fetch'})),
  fetchGroupMilestones: jest.fn(() => ({type: 'milestones/fetch'})),
}));
jest.mock('../store/slices/meetingsSlice', () => ({
  selectGroupMeetings: () => [],
  selectGroupMeetingInstanceIds: () => mockState.instanceIds,
  selectAllMeetingInstances: () => mockState.instances,
  fetchGroupMeetings: jest.fn(() => ({type: 'meetings/fetch'})),
  fetchUpcomingMeetingInstances: jest.fn(() => ({type: 'instances/fetch'})),
}));
jest.mock('../store/slices/sponsorshipSlice', () => ({
  selectActiveSponsorship: () => undefined,
  fetchGroupSponsorships: jest.fn(() => ({type: 'sponsorship/fetch'})),
}));
jest.mock('../store/slices/reportsSlice', () => ({
  selectPendingReportCount: () => mockState.pendingReportCount,
  fetchPendingReportCount: jest.fn(() => ({type: 'reports/fetchCount'})),
}));
jest.mock('../store/slices/authSlice', () => ({
  fetchUserData: jest.fn(() => ({type: 'auth/fetchUser'})),
}));
jest.mock('../store/slices/servicePositionsSlice', () => ({
  selectMemberServicePositionsForGroup: () => [],
  fetchServicePositionsForGroup: jest.fn(() => ({type: 'positions/fetch'})),
}));
jest.mock('../store/slices/chatSlice', () => ({
  selectUnreadCount: () => 0,
  fetchUnreadCount: jest.fn(() => ({type: 'chat/fetchUnread'})),
}));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    () => ({
      collection: () => ({
        doc: () => ({onSnapshot: jest.fn(() => jest.fn())}),
      }),
    }),
  ),
);
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);
jest.mock(
  '../components/payments/SubscriptionWebView',
  () => (props: Record<string, any>) => {
    mockChildProps.SubscriptionWebView = props;
    return null;
  },
);
jest.mock(
  '../components/payments/AdminValuePropModal',
  () => (props: Record<string, any>) => {
    mockChildProps.AdminValuePropModal = props;
    return null;
  },
);
jest.mock('../components/subscription/TrialStatusBanner', () => () => null);
jest.mock('../components/groups/GroupSwitcherModal', () => () => null);
jest.mock('../components/groups/AdminRequestCard', () => () => null);
jest.mock('../components/groups/PendingAdminRequestsSection', () => () => null);
jest.mock('../components/groups/GroupInviteModal', () => () => null);
jest.mock('../components/invites/InviteShareSheet', () => () => null);
jest.mock('../components/common/OfflineBanner', () => () => null);
jest.mock('../components/common/UnreadBadge', () => () => null);
export const mockRequestAdminAccess = jest.fn();
jest.mock('../models/GroupModel', () => ({
  GroupModel: {
    requestAdminAccess: (...args: unknown[]) => mockRequestAdminAccess(...args),
  },
}));

import GroupOverviewScreen from '../screens/homegroup/GroupOverviewScreen';
export {
  joinGroup,
  leaveGroup,
  requestGroupAdminAccess,
} from '../store/slices/groupsSlice';

export const ok = {unwrap: () => Promise.resolve()};

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Test Group'});
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.assign(mockState, {
    group: {id: 'g1', name: 'Test Group', admins: ['other'], isClaimed: true},
    isMember: true,
    members: [],
    instanceIds: [],
    instances: {},
    pendingReportCount: 0,
    ...overrides,
  });
}

// A suite's first full-screen render runs ~1s locally but went past Jest's
// 5s default on a loaded CI runner.
jest.setTimeout(20000);

const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupOverviewScreen />);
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

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
