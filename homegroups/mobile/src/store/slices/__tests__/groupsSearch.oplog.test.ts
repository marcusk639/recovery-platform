/**
 * groupsSlice.searchGroups against the normalized Firebase operation log: the
 * geohash callable and the location-only city query that the slice runs
 * itself (GroupModel's own reads are pinned with GroupModel).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a converts
 * all of groupsSlice): written and passing on the namespaced API, and must
 * pass unchanged after the slice moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedCall,
  seedQuery,
} from '../../../../__mocks__/firebase-modular/log';
import {searchGroups} from '../groupsSlice';

const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
});

afterEach(() => {
  setCurrentUser(null);
});

it('coordinates call searchGroupsByLocation with lat, lng, radius and type', async () => {
  seedCall('searchGroupsByLocation', [{id: 'g1', name: 'Near'}]);

  const action = await run(
    searchGroups({
      coordinates: {
        latitude: 40.1,
        longitude: -75.2,
        radiusKm: 10,
        programType: 'AA',
      },
      limit: 5,
    }),
  );

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'searchGroupsByLocation',
      data: {lat: 40.1, lng: -75.2, radius: 10, type: 'AA'},
    },
  ]);
  expect(action.payload).toEqual([{id: 'g1', name: 'Near'}]);
});

it('a location-only search queries groups by exact city, up to the limit', async () => {
  seedQuery('groups', [{id: 'g2', name: 'Downtown', city: 'Austin'}]);

  const action = await run(searchGroups({location: 'Austin', limit: 7}));

  const cityQueries = getOpLog().filter(
    e =>
      e.path === 'groups' &&
      JSON.stringify(e.constraints) ===
        JSON.stringify([
          ['where', 'city', '==', 'Austin'],
          ['limit', 7],
        ]),
  );
  expect(cityQueries).toEqual([
    {
      op: 'getDocs',
      path: 'groups',
      constraints: [
        ['where', 'city', '==', 'Austin'],
        ['limit', 7],
      ],
    },
  ]);
  expect(getOpLog().filter(e => e.op !== 'getDocs')).toEqual([]);
  expect(action.payload.map((g: any) => g.id)).toContain('g2');
});

// Onboarding searches before sign-in. A signed-out client can't query `groups`
// (the read rule needs auth unless a group opted into the public directory), so
// the slice asks the searchGroupsByName callable, which returns public fields.
describe('signed out', () => {
  beforeEach(() => {
    setCurrentUser(null);
  });

  it('a name search calls searchGroupsByName and reads no Firestore', async () => {
    seedCall('searchGroupsByName', [{id: 'g1', name: 'Hope', isClaimed: true}]);

    const action = await run(searchGroups({name: ' Hope ', limit: 20}));

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'searchGroupsByName', data: {name: 'Hope', limit: 20}},
    ]);
    expect(action.payload).toEqual([{id: 'g1', name: 'Hope', isClaimed: true}]);
  });

  it('a location-only search passes the location text', async () => {
    seedCall('searchGroupsByName', []);

    await run(searchGroups({name: '', location: 'Austin', limit: 7}));

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'searchGroupsByName',
        data: {location: 'Austin', limit: 7},
      },
    ]);
  });

  it('a name and location search passes both', async () => {
    seedCall('searchGroupsByName', []);

    await run(searchGroups({name: 'Hope', location: 'Austin', limit: 20}));

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'searchGroupsByName',
        data: {name: 'Hope', location: 'Austin', limit: 20},
      },
    ]);
  });
});

it('a signed-in name search still queries groups directly', async () => {
  seedQuery('groups', [{id: 'g3', name: 'Hope'}]);

  await run(searchGroups({name: 'Hope', limit: 20}));

  expect(getOpLog().filter(e => e.op === 'call')).toEqual([]);
  expect(getOpLog().some(e => e.op === 'getDocs' && e.path === 'groups')).toBe(
    true,
  );
});
