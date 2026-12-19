/**
 * Shared harness for the GroupOverviewScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
// Mocked in jest.setup.js; the harness only re-points httpsCallable.
import functions from '@react-native-firebase/functions';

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

jest.mock('@react-native-firebase/auth', () => () => ({
  currentUser: {uid: 'user1', email: 'u@test.com'},
}));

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
  refreshGroupById: jest.fn(() => ({type: 'groups/refresh'})),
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
jest.mock('@react-native-firebase/firestore', () => () => ({
  collection: () => ({doc: () => ({onSnapshot: jest.fn(() => jest.fn())})}),
}));
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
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
  refreshGroupById,
  requestGroupAdminAccess,
} from '../store/slices/groupsSlice';

export const ok = {unwrap: () => Promise.resolve()};

/**
 * Routes dispatched thunks by action type to an unwrap result, so a suite can
 * make one thunk fail; unlisted types succeed with undefined.
 */
export function routeDispatch(
  results: Record<string, (call: number) => Promise<unknown>>,
) {
  const calls: Record<string, number> = {};
  mockDispatch.mockImplementation((action: {type?: string}) => {
    const route = action?.type ? results[action.type] : undefined;
    if (!route) {
      return ok;
    }
    const call = (calls[action.type!] = (calls[action.type!] ?? 0) + 1);
    return {unwrap: () => route(call)};
  });
}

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

export const press = (root: ReactTestInstance, id: string) =>
  act(() => byTestID(root, id)[0].props.onPress());

export const visible = (root: ReactTestInstance, id: string) =>
  byTestID(root, id)[0].props.visible;

/** Renders an unclaimed group and opens the claim modal with a message. */
export async function openClaimWithMessage(message: string) {
  resetState({group: {id: 'g1', admins: []}});
  const root = await render();
  await act(async () => {
    byTestID(root, 'group-overview-claim-button')[0].props.onPress();
    await flush();
  });
  act(() =>
    byTestID(root, 'group-claim-message-input')[0].props.onChangeText(message),
  );
  return root;
}

/** The payment page is only reachable through the claim and value prop steps. */
export async function reachPayment(message: string) {
  const root = await openClaimWithMessage(message);
  press(root, 'group-claim-submit-button');
  act(() => mockChildProps.AdminValuePropModal.onContinue());
  expect(mockChildProps.SubscriptionWebView.visible).toBe(true);
  return root;
}

type CallableStub = (data: unknown) => Promise<{data: unknown}>;

/** Routes httpsCallable(name) to a stub; unknown names resolve to {data: {}}. */
export function stubCallables(stubs: Record<string, CallableStub>) {
  (functions().httpsCallable as jest.Mock).mockImplementation(
    (name: string) => stubs[name] ?? (() => Promise.resolve({data: {}})),
  );
}

export function setUp() {
  // The first render of the screen in a worker compiles React Native's lazily
  // required modules. On a busy CI runner that took over 20s, so it happens
  // here, with its own allowance, instead of inside the first test.
  beforeAll(async () => {
    mockDispatch.mockReturnValue(ok);
    stubCallables({});
    resetState();
    await render();
    unmountAll();
    jest.clearAllMocks();
  }, 60000);
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    stubCallables({});
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
