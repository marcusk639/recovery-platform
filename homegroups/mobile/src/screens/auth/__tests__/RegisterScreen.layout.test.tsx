/**
 * RegisterScreen chrome: the frame around the steps (logo, progress
 * indicator, sign-in link, keyboard behaviour) and how the progress
 * indicator lights up per step.
 */
import {KeyboardAvoidingView, Image, Platform} from 'react-native';
import {
  ancestor,
  atStep2,
  atStep3,
  flat,
  has,
  mockNavigate,
  press,
  render,
  setup,
  teardown,
  textNode,
  texts,
  touchable,
} from '../../../__tests__/registerScreenHarness';
import type {ReactTestInstance} from 'react-test-renderer';

beforeEach(setup);
afterEach(teardown);

const BLUE = '#2196F3';
const GREY = '#E0E0E0';

const circleColor = (root: ReactTestInstance, n: string) =>
  flat(ancestor(textNode(root, n), x => x.type === 'View')).backgroundColor;

const progressLines = (root: ReactTestInstance) =>
  root
    .findAll(
      n =>
        n.type === 'View' &&
        flat(n).height === 2 &&
        flat(n).marginHorizontal === 8,
    )
    .map(n => flat(n).backgroundColor);

const indicator = (root: ReactTestInstance) => ({
  circles: ['1', '2', '3'].map(n => circleColor(root, n)),
  numbers: ['1', '2', '3'].map(n => flat(textNode(root, n)).color),
  labels: ['Account', 'Profile', 'Terms'].map(n => flat(textNode(root, n))),
  lines: progressLines(root),
});

describe('frame', () => {
  it('renders the screen root, logo and app name', async () => {
    const root = await render();
    expect(has(root, 'register-screen')).toBe(true);
    expect(texts(root)).toContain('Homegroups');
    const logo = root.find(n => n.type === Image);
    expect(logo.props.resizeMode).toBe('contain');
    expect(logo.props.source).toBeTruthy();
  });

  it('renders the sign-in prompt and navigates to Login', async () => {
    const root = await render();
    expect(texts(root)).toEqual(
      expect.arrayContaining(['Already have an account?', 'Sign in']),
    );
    await press(touchable(root, 'register-login-link'));
    expect(mockNavigate.mock.calls).toEqual([['Login']]);
  });

  it('pads for the keyboard on iOS', async () => {
    Platform.OS = 'ios';
    const root = await render();
    expect(root.find(n => n.type === KeyboardAvoidingView).props.behavior).toBe(
      'padding',
    );
  });

  it('resizes for the keyboard on Android', async () => {
    Platform.OS = 'android';
    const root = await render();
    expect(root.find(n => n.type === KeyboardAvoidingView).props.behavior).toBe(
      'height',
    );
  });
});

describe('progress indicator', () => {
  it('lights only step 1 on the account step', async () => {
    const root = await render();
    const got = indicator(root);
    expect(got.circles).toEqual([BLUE, GREY, GREY]);
    expect(got.numbers).toEqual(['#FFFFFF', '#757575', '#757575']);
    expect(got.labels.map(s => s.color)).toEqual([BLUE, '#757575', '#757575']);
    expect(got.labels.map(s => s.fontWeight)).toEqual([
      '500',
      undefined,
      undefined,
    ]);
    expect(got.lines).toEqual([GREY, GREY]);
  });

  it('lights steps 1 and 2 on the profile step', async () => {
    const root = await atStep2();
    const got = indicator(root);
    expect(got.circles).toEqual([BLUE, BLUE, GREY]);
    expect(got.numbers).toEqual(['#FFFFFF', '#FFFFFF', '#757575']);
    expect(got.labels.map(s => s.color)).toEqual([BLUE, BLUE, '#757575']);
    expect(got.lines).toEqual([BLUE, GREY]);
  });

  it('lights every step on the terms step', async () => {
    const root = await atStep3();
    const got = indicator(root);
    expect(got.circles).toEqual([BLUE, BLUE, BLUE]);
    expect(got.numbers).toEqual(['#FFFFFF', '#FFFFFF', '#FFFFFF']);
    expect(got.labels.map(s => s.color)).toEqual([BLUE, BLUE, BLUE]);
    expect(got.lines).toEqual([BLUE, BLUE]);
  });
});
