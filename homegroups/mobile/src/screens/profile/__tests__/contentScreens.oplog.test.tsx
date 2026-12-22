/**
 * Content screens that call Firebase directly, against the normalized
 * operation log: PostGroupDailyThoughtScreen, IntergroupAnnouncementScreen,
 * ContributeLiteratureScreen and StepTrackerScreen (callables) and
 * MyRecoveryJourneyScreen (four reads).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * these screens move to the modular API.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    setOptions: jest.fn(),
  }),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'G', intergroupId: 'ig1'},
  }),
}));
jest.mock('../../../store', () => ({
  useAppSelector: (selector: (state: object) => unknown) => selector({}),
  useAppDispatch: () => jest.fn(),
}));
jest.mock('../../../store/slices/intergroupSlice', () => ({
  selectAffiliatedGroups: () => [{id: 'g1'}, {id: 'g2'}],
}));
jest.mock('../../../store/slices/stepWorkSlice', () => ({
  loadStepProgress: jest.fn(() => ({type: 'x'})),
  loadStepNotes: jest.fn(() => ({type: 'x'})),
  selectCurrentStep: () => 3,
  selectCompletedSteps: () => [],
  selectStepProgress: () => ({sponsorId: 's1', currentStep: 3}),
  selectStepWorkLoading: () => false,
  selectStepNote: () => () => null,
}));
jest.mock('victory-native', () => ({
  VictoryChart: () => null,
  VictoryBar: () => null,
  VictoryAxis: () => null,
  VictoryTheme: {material: {}},
}));
jest.mock('@react-native-vector-icons/ionicons/static', () => 'Icon');
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {getOpLog, resetOpLog} from '../../../../__mocks__/firebase-modular/log';
import PostGroupDailyThoughtScreen from '../../homegroup/PostGroupDailyThoughtScreen';
import IntergroupAnnouncementScreen from '../../intergroup/IntergroupAnnouncementScreen';
import ContributeLiteratureScreen from '../ContributeLiteratureScreen';
import MyRecoveryJourneyScreen from '../MyRecoveryJourneyScreen';
import StepTrackerScreen from '../StepTrackerScreen';

type Tree = renderer.ReactTestRenderer;
const NOW = new Date(2026, 2, 10, 15, 0, 0);

const mount = async (element: React.ReactElement) => {
  let tree: Tree;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree!;
};
const textOf = (children: unknown): string =>
  Array.isArray(children) ? children.join('') : String(children);
/** Presses the nearest pressable ancestor of the text containing `label`. */
const pressText = async (tree: Tree, label: string) => {
  let node: renderer.ReactTestInstance | null = tree.root.find(
    n =>
      typeof n.type === 'string' &&
      n.type === 'Text' &&
      textOf(n.props.children).includes(label),
  );
  while (node && !node.props.onPress) {
    node = node.parent;
  }
  await act(async () => {
    await node!.props.onPress();
  });
};
const typeInto = (tree: Tree, placeholder: string, text: string) =>
  act(() => {
    tree.root.findByProps({placeholder}).props.onChangeText(text);
  });

beforeEach(() => {
  jest.useFakeTimers({now: NOW, doNotFake: ['setImmediate', 'nextTick']});
  resetOpLog();
  setCurrentUser({uid: 'u1'});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("PostGroupDailyThoughtScreen calls postGroupDailyThought with today's UTC date", async () => {
  const tree = await mount(<PostGroupDailyThoughtScreen />);
  typeInto(tree, 'Write something meaningful for your group...', ' Hope ');
  await pressText(tree, 'Post to Group');

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'postGroupDailyThought',
      data: {
        groupId: 'g1',
        content: 'Hope',
        date: NOW.toISOString().slice(0, 10),
      },
    },
  ]);
});

it('IntergroupAnnouncementScreen sends to all affiliated groups without targetGroupIds', async () => {
  const tree = await mount(<IntergroupAnnouncementScreen />);
  typeInto(tree, 'Announcement title', ' Title ');
  typeInto(tree, 'Write your announcement...', ' Body ');
  await pressText(tree, 'Send to 2 groups');

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'sendIntergroupAnnouncement',
      data: {intergroupId: 'ig1', title: 'Title', content: 'Body'},
    },
  ]);
});

it('ContributeLiteratureScreen calls contributeLiterature with the trimmed payload and tags', async () => {
  const tree = await mount(<ContributeLiteratureScreen />);
  typeInto(tree, 'Resource title', ' Title ');
  typeInto(tree, 'Author name', ' Bill ');
  typeInto(
    tree,
    'Brief description of this resource (max 500 characters)',
    ' Sum ',
  );
  typeInto(tree, 'e.g. step-work, gratitude, prayer', 'a, ,b');
  await pressText(tree, 'Submit Contribution');

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'contributeLiterature',
      data: {
        title: 'Title',
        type: 'article',
        summary: 'Sum',
        tags: ['a', 'b'],
        author: 'Bill',
      },
    },
  ]);
});

it('StepTrackerScreen grants sponsor step access through grantSponsorStepAccess', async () => {
  const tree = await mount(<StepTrackerScreen />);
  // The sponsor-sharing Switch is the only native switch on the screen.
  const [sponsorSwitch] = tree.root.findAll(n => n.type === 'RCTSwitch');
  await act(async () => {
    await sponsorSwitch.props.onChange({nativeEvent: {value: true}});
  });

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'grantSponsorStepAccess',
      data: {sponsorId: 's1', allow: true},
    },
  ]);
});

it('MyRecoveryJourneyScreen reads the user, step progress, gratitude and attendance for this year', async () => {
  await mount(<MyRecoveryJourneyScreen />);

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'users/u1'},
    {op: 'get', path: 'users/u1/stepProgress/current'},
    {
      op: 'getDocs',
      path: 'users/u1/gratitudeEntries',
      constraints: [['where', 'date', '>=', '2026-01-01']],
    },
    {
      op: 'getDocs',
      path: 'users/u1/meetingAttendance',
      constraints: [['where', 'scheduledAt', '>=', new Date(2026, 0, 1)]],
    },
  ]);
});

it('MyRecoveryJourneyScreen reads nothing when signed out', async () => {
  setCurrentUser(null);

  await mount(<MyRecoveryJourneyScreen />);

  expect(getOpLog()).toEqual([]);
});
