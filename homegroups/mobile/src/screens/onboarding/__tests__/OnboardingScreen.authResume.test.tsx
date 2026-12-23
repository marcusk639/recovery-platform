/**
 * Joining a group during onboarding while signed out opens AuthModal; once the
 * person signs in, the pending join resumes and onboarding is saved for them
 * (completeOnboarding), which routes them to the group.
 *
 * AuthModal calls the onAuthSuccess it was rendered with, from before sign-in.
 * handleCompleteOnboarding read the signed-in user from that render's Redux
 * state, saw none, and took the signed-out "seeker" path: onboarding was
 * marked complete locally, never saved, and the app opened the group list
 * instead of the group (found by nav-onboarding-member-join on homegroups-e2e).
 */
import React from 'react';
import {Dimensions} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);

const mockState = {auth: {user: null as null | {uid: string}}};
const mockDispatched: {type: string; [key: string]: unknown}[] = [];
jest.mock('../../../store/index', () => ({
  useAppDispatch: () => (action: {type: string}) => {
    mockDispatched.push(action);
    return {unwrap: () => Promise.resolve()};
  },
  useAppSelector: (selector: (s: object) => unknown) => selector(mockState),
}));

jest.mock('../../../store/slices/authSlice', () => ({
  completeOnboarding: (args: object) => ({type: 'completeOnboarding', args}),
  setOnboardingComplete: (value: boolean) => ({
    type: 'setOnboardingComplete',
    value,
  }),
}));

jest.mock('../../../store/slices/groupsSlice', () => ({
  joinGroup: (groupId: string) => ({type: 'joinGroup', groupId}),
}));

// The latest props each mocked child was rendered with.
const mockProps: Record<string, any> = {};
jest.mock('../../../components/onboarding', () => {
  const capture = (name: string) => (props: object) => {
    mockProps[name] = props;
    return null;
  };
  return {
    IntentSelectionSlide: capture('IntentSelectionSlide'),
    GroupSearchOnboarding: capture('GroupSearchOnboarding'),
    GroupPreviewCard: capture('GroupPreviewCard'),
    GroupNotFoundModal: capture('GroupNotFoundModal'),
    AuthModal: capture('AuthModal'),
  };
});
jest.mock(
  '../../../components/onboarding/AdminValuePropSlide',
  () => () => null,
);
jest.mock('../OnboardingSlide', () => () => null);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import OnboardingScreen from '../OnboardingScreen';

const group = {id: 'g1', name: 'Hope Group', isClaimed: false};

const pressText = (tree: renderer.ReactTestRenderer, text: string) => {
  let node: renderer.ReactTestInstance | null = tree.root.find(
    n => typeof n.type === 'string' && n.props.children === text,
  );
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  return node!.props.onPress();
};

afterEach(() => {
  setCurrentUser(null);
  mockState.auth.user = null;
  mockDispatched.length = 0;
});

it('saves onboarding for the person who just signed in and joins their group', async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<OnboardingScreen />);
  });

  // Welcome -> privacy (the slides FlatList reports the second page).
  const slides = tree!.root.find(n => n.props.pagingEnabled === true);
  await act(async () => {
    slides.props.onScroll({
      nativeEvent: {contentOffset: {x: Dimensions.get('window').width}},
    });
  });
  await act(async () => pressText(tree!, 'Continue'));
  await act(async () => mockProps.IntentSelectionSlide.onSelect('member'));
  await act(async () => pressText(tree!, 'Continue'));
  await act(async () => mockProps.GroupSearchOnboarding.onSelectGroup(group));
  // Signed out: joining opens AuthModal.
  await act(async () => mockProps.GroupPreviewCard.onJoin());
  expect(mockProps.AuthModal.visible).toBe(true);

  // Sign-in finishes; AuthModal calls the callback it already holds.
  const onAuthSuccess = mockProps.AuthModal.onAuthSuccess;
  setCurrentUser({uid: 'u1'});
  mockState.auth.user = {uid: 'u1'};
  await act(async () => onAuthSuccess());

  expect(mockDispatched).toEqual([
    {type: 'joinGroup', groupId: 'g1'},
    {
      type: 'completeOnboarding',
      args: {userId: 'u1', intent: 'member', groupId: 'g1', action: undefined},
    },
  ]);
});
