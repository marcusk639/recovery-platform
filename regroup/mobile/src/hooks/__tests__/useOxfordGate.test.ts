// The Oxford rules gate on the house (houseType 'oxford' with an active or
// trialing plan, owner decision OD-1a). The app gate read only the viewer's
// own subscriptionMetadata.oxfordEnabled, which only the operator's user doc
// carries, so residents and peer-leader officers never reached the Oxford
// screens the rules let them use.
const mockUseSelectedHouse = jest.fn();
jest.mock('../useSelectedHouse', () => ({
  useSelectedHouse: () => mockUseSelectedHouse(),
}));
let mockUser: any = null;
jest.mock('../../state/store', () => ({
  useAppSelector: (selector: any) => selector({ user: { user: mockUser } }),
}));

import { houseOxfordActive, useOxfordGate } from '../useOxfordGate';

const setHouse = (house: any) => mockUseSelectedHouse.mockReturnValue({ house });

describe('useOxfordGate', () => {
  beforeEach(() => {
    mockUser = { id: 'resident' }; // a resident: no subscriptionMetadata
  });

  it('lets a resident of an active Oxford house in', () => {
    setHouse({ id: 'h1', houseType: 'oxford', subscriptionStatus: 'active' });
    expect(useOxfordGate()).toEqual({ allowed: true, houseId: 'h1' });
  });

  it('lets a resident of a trialing Oxford house in', () => {
    setHouse({ id: 'h1', houseType: 'oxford', subscriptionStatus: 'trialing' });
    expect(useOxfordGate().allowed).toBe(true);
  });

  it('keeps everyone out of a lapsed Oxford house, as the rules do', () => {
    setHouse({ id: 'h1', houseType: 'oxford', subscriptionStatus: 'past_due' });
    expect(useOxfordGate().allowed).toBe(false);
  });

  it('keeps everyone out of a non-Oxford house', () => {
    mockUser = { subscriptionMetadata: { oxfordEnabled: true } };
    setHouse({ id: 'h1', houseType: 'traditional', subscriptionStatus: 'active' });
    expect(useOxfordGate().allowed).toBe(false);
  });

  it('still lets the operator in by their own Oxford plan flag', () => {
    mockUser = { subscriptionMetadata: { oxfordEnabled: true } };
    setHouse({ id: 'h1', houseType: 'oxford' });
    expect(useOxfordGate().allowed).toBe(true);
  });

  it('houseOxfordActive needs an Oxford house with an active or trialing plan', () => {
    expect(houseOxfordActive({ houseType: 'oxford', subscriptionStatus: 'active' })).toBe(true);
    expect(houseOxfordActive({ houseType: 'oxford' })).toBe(false);
    expect(houseOxfordActive({ houseType: 'traditional', subscriptionStatus: 'active' })).toBe(false);
    expect(houseOxfordActive(undefined)).toBe(false);
  });
});
