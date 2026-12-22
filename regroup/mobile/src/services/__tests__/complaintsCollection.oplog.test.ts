// Owner decision OD-7: complaints are filed into, and read from, the
// confidential complaints collection, never the resident-readable house map.
jest.mock('../../../firebase-setup', () => require('../../../__mocks__/firebase-modular/setup'));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
import { getOpLog, resetOpLog, seedDoc, seedQuery } from '../../../__mocks__/firebase-modular/log';
import {
  fileComplaint,
  listHouseComplaints,
  listMyComplaints,
  replyToComplaint,
} from '../complaints';

beforeEach(() => resetOpLog());

describe('fileComplaint', () => {
  it('files into complaints/{id} with the filer as plaintiff, never the house map', async () => {
    await fileComplaint({
      id: 'c1',
      houseId: 'h1',
      plaintiffUid: 'uid-alice',
      guestId: 'guest-alice',
      plaintiffType: 'guest',
      description: 'Noise after midnight',
      now: '2026-12-07T00:00:00.000Z',
    });
    const log = getOpLog();
    expect(log.some((e) => e.path.startsWith('houses/'))).toBe(false);
    const write = log.find((e) => e.path === 'complaints/c1');
    expect(write?.data).toEqual(
      expect.objectContaining({
        houseId: 'h1',
        plaintiff: 'uid-alice',
        guestId: 'guest-alice',
        plaintiffType: 'guest',
        description: 'Noise after midnight',
        reply: '',
      }),
    );
  });
});

describe('reading complaints', () => {
  const docs = [
    { id: 'c1', houseId: 'h1', plaintiff: 'uid-alice', description: 'a' },
    { id: 'c2', houseId: 'h1', plaintiff: 'uid-bob', description: 'b' },
    { id: 'c3', houseId: 'h2', plaintiff: 'uid-alice', description: 'c' },
  ];

  it('a resident reads only their own, constrained so the rules can prove it', async () => {
    seedQuery('complaints', docs);
    const mine = await listMyComplaints('h1', 'uid-alice');
    expect(mine.map((c) => c.id)).toEqual(['c1']);
    expect(getOpLog()[0].constraints).toEqual([
      ['where', 'houseId', '==', 'h1'],
      ['where', 'plaintiff', '==', 'uid-alice'],
    ]);
  });

  it('staff read every complaint in the house', async () => {
    seedQuery('complaints', docs);
    const all = await listHouseComplaints('h1');
    expect(all.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
  });
});

describe('replyToComplaint', () => {
  it('writes only the reply and its time', async () => {
    seedDoc('complaints/c1', { id: 'c1', houseId: 'h1', plaintiff: 'uid-alice' });
    await replyToComplaint('c1', 'Handled', '2026-12-07T01:00:00.000Z');
    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'complaints/c1',
        data: { reply: 'Handled', updatedAt: '2026-12-07T01:00:00.000Z' },
      },
    ]);
  });
});
