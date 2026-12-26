/**
 * Queries and interactions for the DirectMessageScreen suites. Mocks live in
 * directMessageHarness; import that first.
 */
import {Alert, FlatList} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';
import {flush, mockSetOptions} from './directMessageHarness';

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type !== 'string');
export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

export const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === 'Text')
    .map(n => [n.props.children].flat(Infinity).join(''));

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).some(t => t.includes(text));

export const press = (root: ReactTestInstance, id: string) =>
  act(() => {
    byTestID(root, id)[0].props.onPress();
  });

export async function pressAsync(root: ReactTestInstance, id: string) {
  await act(async () => {
    byTestID(root, id)[0].props.onPress();
    await flush();
  });
}

export function type(root: ReactTestInstance, text: string) {
  act(() => byTestID(root, 'dm-message-input')[0].props.onChangeText(text));
}

export const send = (root: ReactTestInstance) =>
  pressAsync(root, 'dm-send-button');

export function longPress(root: ReactTestInstance, messageId: string) {
  act(() => byTestID(root, `chat-message-${messageId}`)[0].props.onLongPress());
}

export const list = (root: ReactTestInstance) => root.findByType(FlatList);

/** The ids FlatList is given, in order. */
export const listIds = (root: ReactTestInstance) =>
  (list(root).props.data as {id: string}[]).map(m => m.id);

export async function scrollBegin(root: ReactTestInstance, y: number) {
  await act(async () => {
    list(root).props.onScrollBeginDrag({nativeEvent: {contentOffset: {y}}});
    await flush();
  });
}

/** The header the screen last set: its title and its mute button element. */
export function header() {
  const options = mockSetOptions.mock.calls.at(-1)![0];
  const button = options.headerRight();
  return {
    title: options.title as string,
    button,
    icon: button.props.children.props as {name: string; color: string},
  };
}

export async function pressMute() {
  await act(async () => {
    await header().button.props.onPress();
    await flush();
  });
}

export const alertCalls = () => (Alert.alert as jest.Mock).mock.calls;

export const alertButton = (call: number, text: string) =>
  alertCalls()[call][2].find((b: {text: string}) => b.text === text);

/**
 * Runs the device's local-time formatting in `timeZone`. Jest's sandbox does
 * not pass process.env.TZ through, so toLocaleTimeString is shimmed instead.
 * Install it in beforeEach or the test: the harness restores all mocks.
 */
export function useZone(timeZone: string) {
  const realLocaleTime = Date.prototype.toLocaleTimeString;
  jest
    .spyOn(Date.prototype, 'toLocaleTimeString')
    .mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return realLocaleTime.call(this, locales, {timeZone, ...options});
    });
}

/** ICU puts a narrow no-break space before AM/PM; compare plain spaces. */
export const plain = (s: string) => s.replace(/\s/g, ' ');
