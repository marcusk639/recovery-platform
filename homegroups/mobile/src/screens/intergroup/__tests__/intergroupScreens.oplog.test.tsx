/**
 * The facility dashboard, SSO and affiliate-groups screens against the
 * normalized Firebase operation log.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code: getFacilityStats and exportFacilityComplianceReport
 * payloads and the missing-dates refusal; configureSSO's payload and the
 * no-group refusal; the groups page query (orderBy name, limit 100, then
 * startAfter the last doc) and the affiliate flow's callable and reloads.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn(), goBack: mockGoBack}),
  useRoute: () => ({params: {intergroupId: 'i1'}, name: 'Intergroup'}),
}));
jest.mock('../../../store', () => {
  const redux = require('react-redux');
  return {useAppDispatch: redux.useDispatch, useAppSelector: redux.useSelector};
});

import React from 'react';
import {Alert, FlatList, Text, TextInput} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {Provider} from 'react-redux';
import {configureStore} from '@reduxjs/toolkit';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import intergroupReducer, {
  loadAffiliatedGroups,
  loadIntergroup,
} from '../../../store/slices/intergroupSlice';
import FacilityDashboardScreen from '../FacilityDashboardScreen';
import IntergroupSSOScreen from '../IntergroupSSOScreen';
import IntergroupGroupsScreen from '../IntergroupGroupsScreen';

type Tree = renderer.ReactTestRenderer;

const FACILITY_STATS = {
  stats: {
    sobrietyBuckets: {
      under30Days: 1,
      thirtyToNinetyDays: 0,
      ninetyDaysToOneYear: 0,
      oneToTwoYears: 0,
      twoToFiveYears: 0,
      fiveYearsPlus: 0,
    },
  },
  dataAsOf: '2026-01-01T00:00:00Z',
};

const makeStore = () =>
  configureStore({reducer: {intergroup: intergroupReducer}});

async function mount(Screen: React.ComponentType, store = makeStore()) {
  let tree: Tree;
  await act(async () => {
    tree = renderer.create(
      <Provider store={store}>
        <Screen />
      </Provider>,
    );
  });
  return tree!;
}

/** Presses the innermost pressable whose text is `label`. */
async function press(tree: Tree, label: string) {
  const hits = tree.root.findAll(
    n =>
      typeof n.type !== 'string' &&
      typeof n.props.onPress === 'function' &&
      n.findAllByType(Text).some(t => t.props.children === label),
  );
  await act(async () => {
    await hits[hits.length - 1].props.onPress();
  });
}

beforeEach(() => {
  resetOpLog();
  mockGoBack.mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('FacilityDashboardScreen', () => {
  it('loads stats without a forced refresh', async () => {
    seedCall('getFacilityStats', FACILITY_STATS);
    await mount(FacilityDashboardScreen);
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'getFacilityStats',
        data: {intergroupId: 'i1', forceRefresh: false},
      },
    ]);
  });

  it('refuses an export without dates, then exports the CSV report', async () => {
    seedCall('getFacilityStats', FACILITY_STATS);
    seedCall('exportFacilityComplianceReport', {
      downloadUrl: 'https://x',
      reportId: 'r1',
    });
    const tree = await mount(FacilityDashboardScreen);
    await press(tree, 'Export Compliance Report');

    await press(tree, 'Generate');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Please enter start and end dates',
    );
    expect(getOpLog().map(e => e.path)).toEqual(['getFacilityStats']);

    const [start, end] = tree.root.findAllByType(TextInput);
    await act(async () => {
      start.props.onChangeText('2026-01-01');
      end.props.onChangeText('2026-03-31');
    });
    await press(tree, 'Generate');

    expect(getOpLog()[1]).toEqual({
      op: 'call',
      path: 'exportFacilityComplianceReport',
      data: {
        intergroupId: 'i1',
        reportPeriod: {startDate: '2026-01-01', endDate: '2026-03-31'},
        format: 'csv',
        includeAttendance: true,
        includeMilestones: true,
        includeMeetingSchedule: true,
      },
    });
    expect((Alert.alert as jest.Mock).mock.calls[1][0]).toBe('Report Ready');
  });

  it('shows the load error', async () => {
    failNext('call', new Error('not-tier-b'), 'getFacilityStats');
    await mount(FacilityDashboardScreen);
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'not-tier-b');
  });
});

describe('IntergroupSSOScreen', () => {
  async function tierBStore() {
    const store = makeStore();
    seedDoc('intergroups/i1', {
      tier: 'tier_b',
      emailDomains: ['clinic.test'],
      ssoEnabled: true,
      affiliatedGroupIds: ['g1'],
    });
    seedDoc('groups/g1', {name: 'Morning Group', memberCount: 4});
    await store.dispatch(loadIntergroup('i1'));
    await store.dispatch(loadAffiliatedGroups('i1'));
    resetOpLog();
    return store;
  }

  it('refuses to save with no auto-join group', async () => {
    const tree = await mount(IntergroupSSOScreen, await tierBStore());
    await press(tree, 'Save Changes');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Please select a group for auto-join',
    );
    expect(getOpLog()).toEqual([]);
  });

  it('saves domains, the auto-join group and the flag', async () => {
    const tree = await mount(IntergroupSSOScreen, await tierBStore());
    await press(tree, 'Morning Group');
    await press(tree, 'Save Changes');

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'configureSSO',
        data: {
          intergroupId: 'i1',
          emailDomains: ['clinic.test'],
          autoJoinGroupId: 'g1',
          enabled: true,
        },
      },
    ]);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});

describe('IntergroupGroupsScreen', () => {
  it('pages groups by name, 100 at a time, after the last doc', async () => {
    for (let i = 0; i < 101; i++) {
      seedDoc(`groups/g${String(i).padStart(3, '0')}`, {
        name: `G${String(i).padStart(3, '0')}`,
      });
    }
    const tree = await mount(IntergroupGroupsScreen);

    await act(async () => {
      await tree.root.findByType(FlatList).props.onEndReached();
    });

    const log = getOpLog();
    expect(log.map(e => [e.op, e.path])).toEqual([
      ['getDocs', 'groups'],
      ['getDocs', 'groups'],
    ]);
    expect(log[0].constraints).toEqual([
      ['orderBy', 'name'],
      ['limit', 100],
    ]);
    expect(log[1].constraints).toEqual([
      ['orderBy', 'name'],
      ['limit', 100],
      ['startAfter', {__snap: 'groups/g099'}],
    ]);
  });

  it('affiliates a group, then reloads the intergroup and its groups', async () => {
    seedDoc('groups/g1', {name: 'Free Group'});
    const tree = await mount(IntergroupGroupsScreen);
    resetOpLog(); // also clears the store
    seedDoc('intergroups/i1', {affiliatedGroupIds: []});

    await press(tree, 'Affiliate');
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2];
    await act(async () => {
      await buttons[1].onPress();
    });

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'affiliateGroupToIntergroup',
        data: {intergroupId: 'i1', groupId: 'g1'},
      },
      {op: 'get', path: 'intergroups/i1'},
      {op: 'get', path: 'intergroups/i1'},
    ]);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});
