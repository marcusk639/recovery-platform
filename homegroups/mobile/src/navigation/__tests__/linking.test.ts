/**
 * Deep-link config (src/navigation/linking.ts) against React Navigation 7's
 * own link resolution: getStateFromPath builds the state for a URL path and
 * getActionFromState turns it into the action the container dispatches.
 * These are the functions useLinking calls; they are imported from
 * @react-navigation/core because jest.setup.js mocks @react-navigation/native
 * (which only re-exports them).
 */
import {getActionFromState, getStateFromPath} from '@react-navigation/core';
import {linking} from '../linking';

const config = linking.config as any;

const homeStackFor = (path: string) => {
  const state: any = getStateFromPath(path, config);
  const main = state.routes.find((r: any) => r.name === 'Main');
  return main.state.routes.find((r: any) => r.name === 'Home').state;
};

describe('group-overview link', () => {
  const path = 'group-overview?groupId=g1';

  it('puts the group list under the overview in the Home stack', () => {
    const home = homeStackFor(path);

    expect(home.routes.map((r: any) => r.name)).toEqual([
      'GroupsList',
      'GroupOverview',
    ]);
    expect(home.routes[1].params).toEqual({groupId: 'g1'});
  });

  it('builds an action that keeps the Home stack initial route', () => {
    const action: any = getActionFromState(
      getStateFromPath(path, config) as any,
      config,
    );
    const homeParams = action.payload.params.params;

    expect(action).toMatchObject({
      type: 'NAVIGATE',
      payload: {name: 'Main', params: {screen: 'Home'}},
    });
    expect(homeParams).toMatchObject({
      screen: 'GroupOverview',
      initial: false,
      params: {groupId: 'g1'},
    });
  });
});

describe('join link', () => {
  const path = 'join?code=ABC123';

  it('resolves to JoinGroupFlow with the invite code', () => {
    const state: any = getStateFromPath(path, config);

    expect(state.routes).toHaveLength(1);
    expect(state.routes[0]).toMatchObject({
      name: 'JoinGroupFlow',
      params: {code: 'ABC123'},
    });
  });

  it('navigates straight to JoinGroupFlow', () => {
    const action: any = getActionFromState(
      getStateFromPath(path, config) as any,
      config,
    );

    expect(action).toMatchObject({
      type: 'NAVIGATE',
      payload: {name: 'JoinGroupFlow', params: {code: 'ABC123'}},
    });
  });
});
