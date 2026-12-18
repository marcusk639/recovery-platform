/**
 * React Navigation 6 -> 7 behaviour the app relies on (RN 0.88 upgrade).
 *
 * Real core navigators (StackRouter, TabRouter) shaped like the app's tree,
 * with the app's container props, so a regression in routing semantics fails
 * here rather than silently on a device.
 *
 * - v7 passes an action a navigator can't handle down to child navigators only
 *   with `navigationInChildEnabled` (or an explicit target). Without it, the
 *   Meetings tab's navigate('MeetingDetail') and MainTabNavigator's
 *   post-onboarding navigate('Meetings') / navigate('Home', {screen}) did
 *   nothing.
 * - v7's navigate no longer goes back to a screen already in the stack; the
 *   app uses popTo for those (see popToSites.test.ts).
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {
  BaseNavigationContainer,
  createNavigationContainerRef,
  createNavigatorFactory,
  getActionFromState,
  getStateFromPath,
  useNavigationBuilder,
} from '@react-navigation/core';
import {StackRouter, TabRouter} from '@react-navigation/routers';
import {NAVIGATION_CONTAINER_PROPS} from '../containerProps';
import {linking} from '../linking';

// Stacks render the focused route; tabs keep every tab mounted, as
// bottom-tabs keeps visited tabs (Home, the initial tab, is always mounted).
const navigatorFor = (
  router: typeof StackRouter | typeof TabRouter,
  keepAllMounted: boolean,
) =>
  function TestNavigator({children, initialRouteName}: any) {
    const {state, descriptors, NavigationContent} = useNavigationBuilder(
      router as any,
      {children, initialRouteName},
    );
    const routes = keepAllMounted ? state.routes : [state.routes[state.index]];
    return (
      <NavigationContent>
        {routes.map((r: {key: string}) => (
          <React.Fragment key={r.key}>
            {descriptors[r.key].render()}
          </React.Fragment>
        ))}
      </NavigationContent>
    );
  };

const Stack = createNavigatorFactory(navigatorFor(StackRouter, false))() as any;
const Tabs = createNavigatorFactory(navigatorFor(TabRouter, true))() as any;

const nav: Record<string, any> = {};
const screen = (name: string) =>
  function Screen({navigation}: any) {
    nav[name] = navigation;
    return null;
  };
const [GroupsList, GroupOverview, MeetingDetail, CreateGroup, Meetings] = [
  'GroupsList',
  'GroupOverview',
  'MeetingDetail',
  'CreateGroup',
  'Meetings',
].map(screen);

// Root stack 'Main' (MainTabNavigator) > tabs 'Home' (GroupStackNavigator) and
// 'Meetings' (MeetingFinderScreen), as in AppNavigator / MainTabNavigator.
const HomeStack = () => (
  <Stack.Navigator initialRouteName="GroupsList">
    <Stack.Screen name="GroupsList" component={GroupsList} />
    <Stack.Screen name="GroupOverview" component={GroupOverview} />
    <Stack.Screen name="MeetingDetail" component={MeetingDetail} />
    <Stack.Screen name="CreateGroup" component={CreateGroup} />
  </Stack.Navigator>
);
const Main = ({navigation}: any) => {
  nav.Main = navigation;
  return (
    <Tabs.Navigator initialRouteName="Home">
      <Tabs.Screen name="Home" component={HomeStack} />
      <Tabs.Screen name="Meetings" component={Meetings} />
    </Tabs.Navigator>
  );
};

const mount = (initialState?: any) => {
  const ref = createNavigationContainerRef();
  act(() => {
    renderer.create(
      <BaseNavigationContainer
        ref={ref}
        initialState={initialState}
        {...NAVIGATION_CONTAINER_PROPS}>
        <Stack.Navigator>
          <Stack.Screen name="Main" component={Main} />
        </Stack.Navigator>
      </BaseNavigationContainer>,
    );
  });
  return ref;
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it('opens MeetingDetail from the Meetings tab (MeetingFinderScreen)', () => {
  const ref = mount();
  act(() => nav.Main.navigate('Meetings'));
  act(() =>
    nav.Meetings.navigate('MeetingDetail', {meetingId: 'm1', groupId: 'g1'}),
  );

  expect(ref.getCurrentRoute()?.name).toBe('MeetingDetail');
});

it('routes a seeker to the Meetings tab after onboarding', () => {
  const ref = mount();
  act(() => nav.Main.navigate('Meetings'));

  expect(ref.getCurrentRoute()?.name).toBe('Meetings');
});

it('routes a group link to that group overview after onboarding', () => {
  const ref = mount();
  act(() =>
    nav.Main.navigate('Home', {
      screen: 'GroupOverview',
      params: {groupId: 'g1', showClaimBanner: true},
    }),
  );

  expect(ref.getCurrentRoute()).toMatchObject({
    name: 'GroupOverview',
    params: {groupId: 'g1', showClaimBanner: true},
  });
});

it('routes the create intent to CreateGroup after onboarding', () => {
  const ref = mount();
  act(() => nav.Main.navigate('Home', {screen: 'CreateGroup'}));

  expect(ref.getCurrentRoute()?.name).toBe('CreateGroup');
});

it('popTo returns to an ancestor where navigate would push a duplicate', () => {
  const ref = mount();
  act(() => nav.GroupsList.navigate('GroupOverview', {groupId: 'g1'}));
  act(() => nav.GroupOverview.navigate('MeetingDetail', {meetingId: 'm1'}));

  act(() => nav.MeetingDetail.navigate('GroupOverview', {groupId: 'g1'}));
  const homeStack = () =>
    (ref.getRootState() as any).routes[0].state.routes[0].state.routes.map(
      (r: {name: string}) => r.name,
    );
  expect(homeStack()).toEqual([
    'GroupsList',
    'GroupOverview',
    'MeetingDetail',
    'GroupOverview',
  ]);

  act(() => nav.GroupOverview.popTo('GroupsList'));
  expect(homeStack()).toEqual(['GroupsList']);
});

describe('group-overview link (src/navigation/linking.ts)', () => {
  const linkState = () =>
    getStateFromPath('group-overview?groupId=g1', linking.config as any);
  const homeRoutes = (ref: any) =>
    ref.getRootState().routes[0].state.routes[0].state.routes;

  it('cold start: the overview opens over the group list', () => {
    const ref = mount(linkState());

    expect(homeRoutes(ref).map((r: {name: string}) => r.name)).toEqual([
      'GroupsList',
      'GroupOverview',
    ]);
  });

  // App.tsx handleDeepLink navigates for the same URL right after the
  // linking listener dispatches. v7's navigate updates the focused
  // same-name route instead of pushing, so there is still one overview.
  it("warm start: linking plus handleDeepLink's navigate leave one overview", () => {
    const ref: any = mount();
    const action: any = getActionFromState(
      linkState() as any,
      linking.config as any,
    );
    act(() => {
      ref.dispatch({target: ref.getRootState().key, ...action});
      ref.navigate('Main', {
        screen: 'Home',
        params: {
          screen: 'GroupOverview',
          params: {groupId: 'g1', groupName: 'Group'},
        },
      });
    });

    expect(homeRoutes(ref)).toMatchObject([
      {name: 'GroupsList'},
      {name: 'GroupOverview', params: {groupId: 'g1', groupName: 'Group'}},
    ]);
    expect(homeRoutes(ref)).toHaveLength(2);
  });
});
