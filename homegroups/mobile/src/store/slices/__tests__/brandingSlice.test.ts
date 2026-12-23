/**
 * Characterization of brandingSlice at the Firestore boundary: the
 * groups/{id} -> intergroups/{orgId} -> branding/{brandingId} chain, its
 * read order, skips, payloads, state and rejections. Oddities are pinned as
 * they are, with a comment.
 */
import {
  buildStore,
  docSnapshot,
  failOn,
  firebaseCalls,
  resetFirebaseFake,
  respondTo,
} from './firebaseFakeExtensions';
import branding, {clearBranding, loadBrandingForUser} from '../brandingSlice';

const make = () => buildStore({branding});
const group = (id: string, data?: object) =>
  respondTo('get', `groups/${id}`, docSnapshot(id, data));
const intergroup = (id: string, data?: object) =>
  respondTo('get', `intergroups/${id}`, docSnapshot(id, data));
const brand = (id: string, data?: object) =>
  respondTo('get', `branding/${id}`, docSnapshot(id, data));
const paths = () => firebaseCalls().map(c => `${c.op} ${c.path}`);

beforeEach(() => resetFirebaseFake());

describe('loadBrandingForUser', () => {
  it('follows group -> intergroup -> approved branding and stops there', async () => {
    group('g1', {orgId: 'ig-1'});
    intergroup('ig-1', {brandingId: 'b-1'});
    brand('b-1', {status: 'approved', primaryColor: '#000', id: 'stored'});
    const store = make();
    const result: any = await store.dispatch(loadBrandingForUser(['g1', 'g2']));
    expect(paths()).toEqual([
      'get groups/g1',
      'get intergroups/ig-1',
      'get branding/b-1',
    ]);
    // A stored id field wins over the document id.
    expect(result.payload).toEqual({
      id: 'stored',
      status: 'approved',
      primaryColor: '#000',
    });
    expect(store.getState().branding).toEqual({
      branding: result.payload,
      status: 'succeeded',
      error: null,
    });
  });

  it('skips each dead end and reads at most five groups', async () => {
    group('g2', {});
    group('g3', {orgId: 'ig-3'});
    group('g4', {orgId: 'ig-4'});
    intergroup('ig-4', {});
    group('g5', {orgId: 'ig-5'});
    intergroup('ig-5', {brandingId: 'b-5'});
    brand('b-5', {status: 'pending'});
    group('g6', {orgId: 'ig-5'});
    const result: any = await make().dispatch(
      loadBrandingForUser(['g1', 'g2', 'g3', 'g4', 'g5', 'g6']),
    );
    expect(paths()).toEqual([
      'get groups/g1',
      'get groups/g2',
      'get groups/g3',
      'get intergroups/ig-3',
      'get groups/g4',
      'get intergroups/ig-4',
      'get groups/g5',
      'get intergroups/ig-5',
      'get branding/b-5',
    ]);
    expect(result.type).toBe('branding/loadForUser/fulfilled');
    expect(result.payload).toBeNull();
  });

  it('skips a missing branding document and tries the next group', async () => {
    group('g1', {orgId: 'ig-1'});
    intergroup('ig-1', {brandingId: 'gone'});
    group('g2', {orgId: 'ig-2'});
    intergroup('ig-2', {brandingId: 'b-2'});
    brand('b-2', {status: 'approved'});
    const result: any = await make().dispatch(
      loadBrandingForUser(['g1', 'g2']),
    );
    expect(paths()).toEqual([
      'get groups/g1',
      'get intergroups/ig-1',
      'get branding/gone',
      'get groups/g2',
      'get intergroups/ig-2',
      'get branding/b-2',
    ]);
    expect(result.payload).toEqual({id: 'b-2', status: 'approved'});
  });

  it('fulfills with null, reading nothing, for no groups', async () => {
    expect(
      ((await make().dispatch(loadBrandingForUser([]))) as any).payload,
    ).toBeNull();
    expect(
      ((await make().dispatch(loadBrandingForUser(undefined as any))) as any)
        .payload,
    ).toBeNull();
    expect(firebaseCalls()).toEqual([]);
  });

  // Oddity: one failed read rejects the whole lookup, even if a later group
  // would have resolved.
  it('rejects on the first read error, or with the fallback', async () => {
    group('g1', {orgId: 'ig-1'});
    failOn('get', 'intergroups/ig-1', new Error('rules'));
    const store = make();
    const result: any = await store.dispatch(loadBrandingForUser(['g1', 'g2']));
    expect(result.payload).toBe('rules');
    expect(paths()).toEqual(['get groups/g1', 'get intergroups/ig-1']);
    expect(store.getState().branding).toMatchObject({
      status: 'failed',
      error: 'rules',
    });
    failOn('get', 'groups/g1', {});
    expect(
      ((await make().dispatch(loadBrandingForUser(['g1']))) as any).payload,
    ).toBe('Failed to load branding');
  });

  // Oddity: a failure keeps the previously loaded branding.
  it('keeps earlier branding after a failure, until clearBranding', async () => {
    group('g1', {orgId: 'ig-1'});
    intergroup('ig-1', {brandingId: 'b-1'});
    brand('b-1', {status: 'approved'});
    const store = make();
    await store.dispatch(loadBrandingForUser(['g1']));
    failOn('get', 'groups/g1', new Error('offline'));
    await store.dispatch(loadBrandingForUser(['g1']));
    expect(store.getState().branding.branding).toEqual({
      id: 'b-1',
      status: 'approved',
    });
    store.dispatch(clearBranding());
    expect(store.getState().branding).toEqual({
      branding: null,
      status: 'idle',
      error: null,
    });
  });
});
