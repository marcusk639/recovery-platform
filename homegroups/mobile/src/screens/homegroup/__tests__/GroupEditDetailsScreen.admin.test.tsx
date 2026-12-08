/**
 * GroupEditDetailsScreen's admin gate: the signed-in user must be in the
 * group's admins, or the screen alerts and navigates back. Signed out counts
 * as not an admin.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d-2), written
 * on the namespaced code (auth instance from services/firebase/config).
 * GroupModel and the store are stubbed; only the auth read is real.
 */
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('../../../models/GroupModel', () => ({
  GroupModel: {getById: jest.fn(), update: jest.fn()},
}));
const mockDispatch = jest.fn();
jest.mock('../../../store', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: () => undefined,
}));
jest.mock('../../../store/slices/treasurySlice', () => ({
  fetchTreasuryStats: (groupId: string) => ({
    type: 'fetchTreasuryStats',
    groupId,
  }),
  selectTreasuryStatsByGroupId: () => undefined,
  updatePrudentReserve: jest.fn(),
}));
jest.mock('../../../store/slices/groupsSlice', () => ({
  updateGroup: jest.fn(),
}));
jest.mock('../../../components/groups/LocationPicker', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
}));

import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {GroupModel} from '../../../models/GroupModel';
import GroupEditDetailsScreen from '../GroupEditDetailsScreen';

const getById = GroupModel.getById as jest.Mock;
const flush = () => new Promise(resolve => setImmediate(resolve));

let goBack: jest.Mock;
let alert: jest.SpyInstance;

beforeEach(() => {
  setCurrentUser(null);
  goBack = jest.fn();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  getById.mockReset();
  getById.mockResolvedValue({
    id: 'g1',
    name: 'Noon Group',
    admins: ['admin-1'],
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

const render = async () => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <GroupEditDetailsScreen
        navigation={{goBack, navigate: jest.fn(), setOptions: jest.fn()} as any}
        route={{params: {groupId: 'g1', groupName: 'Noon Group'}} as any}
      />,
    );
    await flush();
  });
  return tree;
};

describe('admin gate', () => {
  it('lets a group admin stay on the screen', async () => {
    setCurrentUser({uid: 'admin-1'});

    await render();

    expect(getById).toHaveBeenCalledWith('g1');
    expect(alert).not.toHaveBeenCalled();
    expect(goBack).not.toHaveBeenCalled();
  });

  it('alerts and goes back for a signed-in non-admin', async () => {
    setCurrentUser({uid: 'member-1'});

    await render();

    expect(alert).toHaveBeenCalledWith(
      'Error',
      'You do not have permission to edit this group',
    );
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it('alerts and goes back when signed out', async () => {
    await render();

    expect(alert).toHaveBeenCalledWith(
      'Error',
      'You do not have permission to edit this group',
    );
    expect(goBack).toHaveBeenCalledTimes(1);
  });
});
