// M8: AssignGuest's "Leave Empty" (move a resident into an occupied bed and
// leave their old bed empty) calls assignGuest. It swapped the two residents,
// exactly like "Swap Beds". Leave Empty moves the resident and leaves their
// old bed empty; the bed's previous occupant is left without a bed.
import { act, renderHook } from '@testing-library/react-native';

const mockMutateAsync = jest.fn((_args: any) => Promise.resolve(undefined));
const mockHouse = {
  id: 'house-1',
  rooms: {
    '2A': {
      id: '2A',
      beds: { b1: { id: 'b1', guestId: 'guest-a' }, b2: { id: 'b2', guestId: 'guest-b' } },
    },
    '3A': { id: '3A', beds: { c1: { id: 'c1', guestId: null } } },
  },
};

jest.mock('../../../../state/store', () => ({
  useAppSelector: () => undefined,
  useAppDispatch: () => jest.fn(),
}));
jest.mock('../../../../hooks/useSelectedHouse', () => ({
  useSelectedHouse: () => ({ house: mockHouse }),
}));
jest.mock('../../../../state/queries/guestQueries', () => ({
  useGuests: () => ({
    data: {
      'guest-a': { id: 'guest-a', firstName: 'A', lastName: 'Guest' },
      'guest-b': { id: 'guest-b', firstName: 'B', lastName: 'Guest' },
    },
  }),
}));
jest.mock('../../../../context', () => ({
  useModal: () => ({ showFormModal: jest.fn(), dismissFormModal: jest.fn() }),
  useNotification: () => ({ notify: jest.fn() }),
}));
jest.mock('../../../../state/queries/houseQueries', () => ({
  useUpdateHouse: () => ({ mutateAsync: mockMutateAsync, isPending: false, isSuccess: false }),
}));
jest.mock('../../../../util/display', () => ({ getCurrentTime: () => '2026-11-11T00:00:00Z' }));

import { useBedsManagement } from '../useBedsManagement';

const savedBeds = () => {
  const rooms = mockMutateAsync.mock.calls[0][0].values.rooms;
  return {
    b1: rooms['2A'].beds.b1.guestId,
    b2: rooms['2A'].beds.b2.guestId,
    c1: rooms['3A'].beds.c1.guestId,
  };
};

beforeEach(() => jest.clearAllMocks());

describe('assignGuest (Assign, and AssignGuest "Leave Empty")', () => {
  it("moves a resident into an occupied bed and leaves their old bed empty, without swapping", async () => {
    const { result } = renderHook(() => useBedsManagement());
    await act(() =>
      result.current.assignGuest(
        { id: 'guest-b', firstName: 'B' } as any,
        { roomId: '2A', bed: { id: 'b1', guestId: 'guest-a' } as any },
      ),
    );
    // B is in b1, B's old bed b2 is empty, A (b1's occupant) has no bed.
    expect(savedBeds()).toEqual({ b1: 'guest-b', b2: null, c1: null });
  });

  it('moves a resident into an empty bed and frees their old one', async () => {
    const { result } = renderHook(() => useBedsManagement());
    await act(() =>
      result.current.assignGuest(
        { id: 'guest-b', firstName: 'B' } as any,
        { roomId: '3A', bed: { id: 'c1', guestId: null } as any },
      ),
    );
    expect(savedBeds()).toEqual({ b1: 'guest-a', b2: null, c1: 'guest-b' });
  });
});
