/**
 * groupsSlice characterization: searchGroups and searchGroupsByLocation —
 * which branch runs, what it reads, and how results are filtered, merged and
 * capped. Pinned before the location-only city query moved into a model and
 * the slice was split into modules; must pass unchanged after.
 */
import {
  slice,
  makeStore,
  model,
  group,
  resetHarness,
  setCurrentUser,
  seedCall,
  seedQuery,
  getOpLog,
} from './groupsSliceHarness';

const search = async (args: Parameters<typeof slice.searchGroups>[0]) =>
  (await makeStore().dispatch(slice.searchGroups(args))) as any;

beforeEach(() => {
  resetHarness();
  model('searchGroups').mockResolvedValue([]);
});

describe('coordinates', () => {
  it('caps the callable results at the limit', async () => {
    seedCall('searchGroupsByLocation', [group('a'), group('b'), group('c')]);
    const action = await search({
      coordinates: {latitude: 1, longitude: 2},
      limit: 2,
    });
    expect(action.payload.map((g: any) => g.id)).toEqual(['a', 'b']);
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'searchGroupsByLocation',
        data: {lat: 1, lng: 2, radius: undefined, type: undefined},
      },
    ]);
  });

  it('are ignored when a name is given', async () => {
    model('searchGroups').mockResolvedValue([group('n')]);
    const action = await search({
      name: 'Hope',
      coordinates: {latitude: 1, longitude: 2},
    });
    expect(getOpLog()).toEqual([]);
    expect(model('searchGroups')).toHaveBeenCalledWith('Hope', 20);
    expect(action.payload).toEqual([group('n')]);
  });
});

describe('signed out', () => {
  beforeEach(() => setCurrentUser(null));

  it('returns nothing, calling nothing, for terms under two characters', async () => {
    const action = await search({name: ' a ', location: 'b'});
    expect(action.payload).toEqual([]);
    expect(getOpLog()).toEqual([]);
  });

  it('treats a non-array callable response as no results', async () => {
    seedCall('searchGroupsByName', {groups: []});
    expect((await search({name: 'Hope'})).payload).toEqual([]);
  });
});

describe('signed in, by text', () => {
  it('searches names through the model with the trimmed term', async () => {
    model('searchGroups').mockResolvedValue([group('g1')]);
    const action = await search({name: '  Hope ', limit: 5});
    expect(model('searchGroups')).toHaveBeenCalledWith('Hope', 5);
    expect(action.payload).toEqual([group('g1')]);
    expect(getOpLog()).toEqual([]);
  });

  it('filters name results by city, state, zip or location text', async () => {
    model('searchGroups').mockResolvedValue([
      group('city', {city: 'North Austin'}),
      group('state', {state: 'TX-austin'}),
      group('zip', {zip: 'AUSTIN1'}),
      group('loc', {location: 'near austin'}),
      group('none', {city: 'Dallas'}),
      group('empty'),
    ]);
    const action = await search({name: 'Hope', location: ' AuStIn '});
    expect(action.payload.map((g: any) => g.id)).toEqual([
      'city',
      'state',
      'zip',
      'loc',
    ]);
    expect(getOpLog()).toEqual([]);
  });

  it('returns nothing, reading nothing, for terms under two characters', async () => {
    const action = await search({name: 'a', location: ' b '});
    expect(action.payload).toEqual([]);
    expect(model('searchGroups')).not.toHaveBeenCalled();
    expect(getOpLog()).toEqual([]);
  });
});

describe('signed in, location only', () => {
  it('merges name matches and exact-city matches, name matches first', async () => {
    model('searchGroups').mockResolvedValue([
      group('n1', {name: 'Austin Hope'}),
      {name: 'no id'},
      group('both', {name: 'From name'}),
    ]);
    seedQuery('groups', [
      {id: 'both', name: 'From city', city: 'Austin'},
      {id: 'c1', name: 'Downtown', city: 'Austin'},
      {id: 'other', name: 'Elsewhere', city: 'Dallas'},
    ]);

    const action = await search({location: ' Austin ', limit: 10});

    expect(model('searchGroups')).toHaveBeenCalledWith('Austin', 10);
    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'groups',
        constraints: [
          ['where', 'city', '==', 'Austin'],
          ['limit', 10],
        ],
      },
    ]);
    expect(action.payload).toEqual([
      group('n1', {name: 'Austin Hope'}),
      group('both', {name: 'From name'}),
      {id: 'c1', name: 'Downtown', city: 'Austin', mapped: true},
    ]);
  });

  it('maps each city document through GroupModel.fromFirestore', async () => {
    seedQuery('groups', [{id: 'c1', name: 'Downtown', city: 'Austin'}]);
    await search({location: 'Austin'});
    expect(model('fromFirestore')).toHaveBeenCalledTimes(1);
    const [arg] = model('fromFirestore').mock.calls[0];
    expect(arg.id).toBe('c1');
    expect(arg.data()).toMatchObject({name: 'Downtown', city: 'Austin'});
  });

  it('caps the merged list at the limit', async () => {
    model('searchGroups').mockResolvedValue([group('n1'), group('n2')]);
    seedQuery('groups', [{id: 'c1', name: 'C', city: 'Austin'}]);
    const action = await search({location: 'Austin', limit: 2});
    expect(action.payload.map((g: any) => g.id)).toEqual(['n1', 'n2']);
  });
});

describe('searchGroups errors', () => {
  it('rejects with the message, or a fallback', async () => {
    model('searchGroups').mockRejectedValueOnce(new Error('index missing'));
    expect((await search({name: 'Hope'})).payload).toBe('index missing');
    model('searchGroups').mockRejectedValueOnce({});
    expect((await search({name: 'Hope'})).payload).toBe(
      'Failed to search groups',
    );
  });
});

describe('searchGroupsByLocation', () => {
  it('asks the model with a 25 km default radius', async () => {
    model('searchGroupsByLocation').mockResolvedValue([group('g1')]);
    const action: any = await makeStore().dispatch(
      slice.searchGroupsByLocation({latitude: 1, longitude: 2}),
    );
    expect(model('searchGroupsByLocation')).toHaveBeenCalledWith(1, 2, 25);
    expect(action.payload).toEqual([group('g1')]);
  });

  it('passes an explicit radius and rejects with a fallback', async () => {
    model('searchGroupsByLocation').mockRejectedValue({});
    const action: any = await makeStore().dispatch(
      slice.searchGroupsByLocation({latitude: 1, longitude: 2, radius: 5}),
    );
    expect(model('searchGroupsByLocation')).toHaveBeenCalledWith(1, 2, 5);
    expect(action.payload).toBe('Failed to search groups by location');
  });
});
