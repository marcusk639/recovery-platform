/**
 * MainTabNavigator routes by onboarding intent only right after onboarding
 * is completed in this session, never on a later launch.
 *
 * onboardingData is persisted on the user doc and reloaded on every launch
 * (checkOnboardingStatus), so routing on it jumped users to the Meetings tab
 * or a group on every cold launch, sometimes seconds after they had already
 * navigated elsewhere. The navigation itself is covered with real navigators
 * in reactNavigation7.test.tsx; this suite pins when it fires.
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {Provider} from 'react-redux';
import {configureStore} from '@reduxjs/toolkit';
import {useNavigation} from '@react-navigation/native';

jest.mock('../../store/index', () => {
  const redux = require('react-redux');
  return {useAppDispatch: redux.useDispatch, useAppSelector: redux.useSelector};
});
jest.mock('../../store/slices/directMessagesSlice', () => ({
  fetchConversations: jest.fn(() => ({type: 'dm/fetch'})),
  selectTotalUnreadCount: () => 0,
}));
jest.mock('../../store/slices/chatSlice', () => ({
  fetchAllUnreadCounts: jest.fn(() => ({type: 'chat/fetchAll'})),
}));
jest.mock('../../store/slices/groupsSlice', () => {
  const none: string[] = [];
  return {selectMemberGroupIds: () => none};
});
jest.mock('../GroupStackNavigator', () => () => null);
jest.mock('../ProfileNavigator', () => () => null);
jest.mock('../MessagesNavigator', () => () => null);
jest.mock('../../screens/meetings/MeetingFinderScreen', () => () => null);
jest.mock('../../screens/homegroup/GroupSearchScreen', () => () => null);
jest.mock('../../screens/admin/AdminPanelScreen', () => () => null);
jest.mock('../../components/onboarding', () => ({AuthModal: () => null}));
jest.mock('../../models/GroupModel', () => ({GroupModel: {}}));
jest.mock('../../models/UserModel', () => ({
  UserModel: {isSuperAdmin: jest.fn(() => Promise.resolve(false))},
}));

import authReducer, {
  checkOnboardingStatus,
  completeOnboarding,
  setOnboardingData,
  signOut,
  signUpAndCompleteOnboarding,
} from '../../store/slices/authSlice';
import type {OnboardingData} from '../../store/slices/authSlice';
import MainTabNavigator from '../MainTabNavigator';

const navigate = jest.fn();
const navigation = {navigate, goBack: jest.fn(), dispatch: jest.fn()};

const makeStore = () => configureStore({reducer: {auth: authReducer}});
type Store = ReturnType<typeof makeStore>;

const data = (extra: Partial<OnboardingData>): OnboardingData => ({
  intent: 'seeker',
  groupId: null,
  completedAt: 1,
  ...extra,
});
const completed = (d: OnboardingData) =>
  completeOnboarding.fulfilled(d, 'req', {
    userId: 'u1',
    intent: d.intent,
    groupId: d.groupId,
    action: d.action,
  });
const loadedFromUserDoc = (d: OnboardingData) =>
  checkOnboardingStatus.fulfilled({complete: true, data: d}, 'req', 'u1');

const mount = async (store: Store) => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <Provider store={store}>
        <MainTabNavigator />
      </Provider>,
    );
  });
  return tree!;
};
const settle = async () => {
  await act(async () => {
    jest.advanceTimersByTime(500);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  navigate.mockReset();
  (useNavigation as jest.Mock).mockReturnValue(navigation);
});
afterEach(() => {
  jest.useRealTimers();
});

describe('after onboarding completes in this session', () => {
  it('routes a seeker to the Meetings tab', async () => {
    const store = makeStore();
    store.dispatch(completed(data({intent: 'seeker'})));

    await mount(store);
    await settle();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('Meetings');
  });

  it('routes a group link to that group overview', async () => {
    const store = makeStore();
    store.dispatch(
      completed(data({intent: 'admin', groupId: 'g1', action: 'claim'})),
    );

    await mount(store);
    await settle();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('Home', {
      screen: 'GroupOverview',
      params: {groupId: 'g1', showClaimBanner: true},
    });
  });

  it('routes the create intent to CreateGroup', async () => {
    const store = makeStore();
    store.dispatch(completed(data({intent: 'admin', action: 'create'})));

    await mount(store);
    await settle();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('Home', {screen: 'CreateGroup'});
  });

  it('routes after sign-up-and-complete as well', async () => {
    const store = makeStore();
    const d = data({intent: 'member', groupId: 'g2'});
    store.dispatch(
      signUpAndCompleteOnboarding.fulfilled(
        {user: {uid: 'u1'}, onboardingData: d},
        'req',
        {email: 'e', password: 'p', displayName: 'n', intent: 'member'},
      ),
    );

    await mount(store);
    await settle();

    expect(navigate).toHaveBeenCalledWith('Home', {
      screen: 'GroupOverview',
      params: {groupId: 'g2', showClaimBanner: false},
    });
  });

  it('routes at most once, even if the navigator remounts', async () => {
    const store = makeStore();
    store.dispatch(completed(data({intent: 'seeker'})));

    const tree = await mount(store);
    await settle();
    store.dispatch(loadedFromUserDoc(data({intent: 'seeker'})));
    await settle();
    act(() => tree.unmount());
    await mount(store);
    await settle();

    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('clears a pending route on sign-out', async () => {
    const store = makeStore();
    store.dispatch(completed(data({intent: 'seeker'})));
    store.dispatch(signOut.fulfilled(null, 'req', 'u1'));

    await mount(store);
    await settle();

    expect(store.getState().auth.onboardingRoute).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('on a later launch', () => {
  it('does not route when onboardingData merely loads from the user doc', async () => {
    const store = makeStore();
    await mount(store);
    await settle();

    // The user doc loads late, after the user may already have navigated.
    store.dispatch(loadedFromUserDoc(data({intent: 'seeker'})));
    await settle();
    store.dispatch(setOnboardingData(data({intent: 'member', groupId: 'g1'})));
    await settle();

    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not route when the user doc already loaded before the tabs mounted', async () => {
    const store = makeStore();
    store.dispatch(loadedFromUserDoc(data({intent: 'admin', groupId: 'g1'})));

    await mount(store);
    await settle();

    expect(navigate).not.toHaveBeenCalled();
  });
});
