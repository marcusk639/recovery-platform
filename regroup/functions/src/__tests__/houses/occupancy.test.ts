// M7 (2026-12-15): houses/{houseId}.currentCapacity is the server's count of
// the house's residents with status 'active' (owner decision). Which guest
// writes change it, and the recount itself, against an in-memory store.
import { mem, memDb } from '../helpers/memFirestore';
import { occupancyRecountHouses, recountOccupancy } from '../../houses/occupancy';

const recountHouseOccupancy = async (houseId: string) =>
  (await recountOccupancy(memDb, houseId, true)).kind;

describe('occupancyRecountHouses', () => {
  const g = (extra: Record<string, unknown> = {}) => ({
    houseId: 'h1',
    status: 'active',
    balance: 0,
    ...extra,
  });

  it('a created guest recounts its house', () => {
    expect(occupancyRecountHouses(undefined, g())).toEqual(['h1']);
  });

  it('a deleted guest recounts its house', () => {
    expect(occupancyRecountHouses(g(), undefined)).toEqual(['h1']);
  });

  it('a status change recounts the house (discharge, re-activation)', () => {
    expect(occupancyRecountHouses(g(), g({ status: 'discharged' }))).toEqual(['h1']);
    expect(occupancyRecountHouses(g({ status: 'inactive' }), g())).toEqual(['h1']);
  });

  it('a move to another house recounts both houses', () => {
    expect(occupancyRecountHouses(g(), g({ houseId: 'h2' }))).toEqual(['h1', 'h2']);
  });

  it('rent, webhook and profile updates recount nothing', () => {
    expect(occupancyRecountHouses(g(), g({ balance: 500 }))).toEqual([]);
    expect(occupancyRecountHouses(g(), g({ stripeCustomerId: 'cus_1', phase: 'p2' }))).toEqual([]);
  });

  it('a guest with no house id recounts nothing', () => {
    expect(occupancyRecountHouses(undefined, g({ houseId: '' }))).toEqual([]);
    expect(occupancyRecountHouses(g({ houseId: undefined }), undefined)).toEqual([]);
  });
});

describe('recountHouseOccupancy', () => {
  beforeEach(() => mem.reset());

  const seedGuests = () => {
    mem.seed('guests/a', { houseId: 'h1', status: 'active' });
    mem.seed('guests/b', { houseId: 'h1', status: 'active' });
    mem.seed('guests/c', { houseId: 'h1', status: 'discharged' });
    mem.seed('guests/d', { houseId: 'h1', status: 'inactive' });
    mem.seed('guests/e', { houseId: 'h1' });
    mem.seed('guests/f', { houseId: 'h2', status: 'active' });
  };

  it('writes the number of active residents of the house, and nothing else', async () => {
    seedGuests();
    mem.seed('houses/h1', { id: 'h1', name: 'Oak', currentCapacity: 7 });

    expect(await recountHouseOccupancy('h1')).toBe('changed');
    expect(mem.get('houses/h1')).toEqual({ id: 'h1', name: 'Oak', currentCapacity: 2 });
  });

  it('corrects a negative count left by the old client decrement', async () => {
    seedGuests();
    mem.seed('houses/h1', { id: 'h1', currentCapacity: -1 });
    await recountHouseOccupancy('h1');
    expect(mem.get('houses/h1')?.currentCapacity).toBe(2);
  });

  it('is idempotent: a redelivered event writes nothing', async () => {
    seedGuests();
    mem.seed('houses/h1', { id: 'h1', currentCapacity: 0 });
    await recountHouseOccupancy('h1');
    const writes = mem.writes.length;

    expect(await recountHouseOccupancy('h1')).toBe('unchanged');
    expect(mem.writes.length).toBe(writes);
  });

  it('writes 0 for a house whose last active resident left', async () => {
    mem.seed('guests/c', { houseId: 'h1', status: 'discharged' });
    mem.seed('houses/h1', { id: 'h1', currentCapacity: 1 });
    await recountHouseOccupancy('h1');
    expect(mem.get('houses/h1')?.currentCapacity).toBe(0);
  });

  it('reports without writing in a dry run', async () => {
    seedGuests();
    mem.seed('houses/h1', { id: 'h1', currentCapacity: 7 });
    expect(await recountOccupancy(memDb, 'h1', false)).toEqual({
      kind: 'changed',
      previous: 7,
      count: 2,
    });
    expect(mem.writes).toHaveLength(0);
  });

  it('does not recreate a deleted house', async () => {
    seedGuests();
    expect(await recountHouseOccupancy('h1')).toBe('missing');
    expect(mem.get('houses/h1')).toBeUndefined();
    expect(mem.writes).toHaveLength(0);
  });
});
