// OD-5: the peer-leader discharge setting and who is offered a discharge.
jest.mock('../../../firebase-setup', () => require('../../../__mocks__/firebase-modular/setup'));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
import { getOpLog, resetOpLog, seedDoc } from '../../../__mocks__/firebase-modular/log';
import {
  mayDischargeResidents,
  peerLeadersMayDischarge,
  setPeerLeadersCanDischarge,
} from '../peerLeaderDischarge';

beforeEach(() => resetOpLog());

describe('peerLeadersMayDischarge', () => {
  it('is on only when the house says true; absent means off', () => {
    expect(peerLeadersMayDischarge({ peerLeadersCanDischarge: true })).toBe(true);
    expect(peerLeadersMayDischarge({ peerLeadersCanDischarge: false })).toBe(false);
    expect(peerLeadersMayDischarge({})).toBe(false);
    expect(peerLeadersMayDischarge(undefined)).toBe(false);
  });
});

describe('mayDischargeResidents', () => {
  const off = { peerLeadersCanDischarge: false };
  const on = { peerLeadersCanDischarge: true };

  it('always offers it to owners and managers', () => {
    expect(mayDischargeResidents({ isStaff: true, isOwnerOrManager: true, house: off })).toBe(true);
  });

  it('offers it to a peer leader only where the house allows it', () => {
    expect(mayDischargeResidents({ isStaff: true, isOwnerOrManager: false, house: off })).toBe(
      false,
    );
    expect(mayDischargeResidents({ isStaff: true, isOwnerOrManager: false, house: {} })).toBe(
      false,
    );
    expect(mayDischargeResidents({ isStaff: true, isOwnerOrManager: false, house: on })).toBe(true);
  });

  it('never to someone who is not house staff', () => {
    expect(mayDischargeResidents({ isStaff: false, isOwnerOrManager: false, house: on })).toBe(
      false,
    );
  });
});

describe('setPeerLeadersCanDischarge', () => {
  it('writes only that field on the house', async () => {
    seedDoc('houses/h1', { id: 'h1', name: 'Oak' });
    await setPeerLeadersCanDischarge('h1', true);
    expect(getOpLog()).toEqual([
      { op: 'update', path: 'houses/h1', data: { peerLeadersCanDischarge: true } },
    ]);
  });
});
