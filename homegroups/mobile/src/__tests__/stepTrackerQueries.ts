/**
 * Tree queries for the StepTrackerScreen characterization suites. Pure helpers
 * over react-test-renderer; the mocks live in stepTrackerHarness.
 */
import {StyleSheet} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

const isHost = (n: ReactTestInstance) => typeof n.type === 'string';

/** Every string rendered under `n`, nested Text included, in order. */
export const deepText = (n: ReactTestInstance): string =>
  n.children
    .map(c => (typeof c === 'string' ? c : deepText(c)))
    .join('');

/** The full text of every host Text, outermost first. */
export const texts = (root: ReactTestInstance) =>
  root.findAll(n => isHost(n) && n.type === 'Text').map(deepText);

export const hasText = (root: ReactTestInstance, label: string) =>
  texts(root).includes(label);

/** Strings rendered directly as children of a host View (not in a Text). */
export const bareStrings = (root: ReactTestInstance) =>
  root
    .findAll(n => isHost(n) && n.type !== 'Text')
    .flatMap(n => n.children.filter(c => typeof c === 'string'));

/** The nearest ancestor with onPress around the Text that reads `label`. */
export function pressableFor(root: ReactTestInstance, label: string) {
  const text = root.findAll(
    n => isHost(n) && n.type === 'Text' && deepText(n) === label,
  )[0];
  let node: ReactTestInstance | null = text ?? null;
  while (node && node.props.onPress === undefined) {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable around "${label}"`);
  }
  return node;
}

export async function press(root: ReactTestInstance, label: string) {
  const target = pressableFor(root, label);
  await act(async () => {
    await target.props.onPress();
    await flush();
  });
}

export const spinners = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'ActivityIndicator');

export const icons = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Icon').map(n => n.props.name as string);

export const NOTE_PLACEHOLDER =
  'Write your thoughts, reflections, or work for this step...';

/** The outermost TextInput element for the notes field, or undefined. */
export const noteInput = (root: ReactTestInstance) =>
  root.findAll(
    n => !isHost(n) && n.props.placeholder === NOTE_PLACEHOLDER,
  )[0] as ReactTestInstance | undefined;

export async function typeNote(root: ReactTestInstance, text: string) {
  await act(async () => {
    noteInput(root)!.props.onChangeText(text);
    await flush();
  });
}

export async function blurNote(root: ReactTestInstance) {
  await act(async () => {
    noteInput(root)!.props.onBlur();
    await flush();
  });
}

/** The outermost Switch element, or undefined. */
export const sponsorSwitch = (root: ReactTestInstance) =>
  root.findAll(n => !isHost(n) && n.props.onValueChange !== undefined)[0] as
    | ReactTestInstance
    | undefined;

export async function toggleSponsor(root: ReactTestInstance, value: boolean) {
  await act(async () => {
    await sponsorSwitch(root)!.props.onValueChange(value);
    await flush();
  });
}

const flat = (n: ReactTestInstance) =>
  (StyleSheet.flatten(n.props.style) ?? {}) as Record<string, unknown>;

/** The 12 progress dots in order, by their 24x24 round style. */
export const dots = (root: ReactTestInstance) =>
  root
    .findAll(n => {
      if (!isHost(n) || n.type !== 'View') {
        return false;
      }
      const s = flat(n);
      return s.width === 24 && s.height === 24 && s.borderRadius === 12;
    })
    .map(n => ({background: flat(n).backgroundColor, text: deepText(n)}));

/** The nearest host ancestor style of the Text that reads `label`. */
export const styleOf = (root: ReactTestInstance, label: string) =>
  flat(pressableFor(root, label));

/**
 * Pins the zone the screen formats dates in: injects `timeZone` into every
 * toLocaleDateString call (the only local-time call the screen makes).
 * Setting process.env.TZ inside a spec has no effect, so this is the only way
 * to run a zone other than the host's. Call it in the test or a beforeEach:
 * the harness restores all mocks after each test.
 */
export function useZone(timeZone: string) {
  const realLocaleDate = Date.prototype.toLocaleDateString;
  jest
    .spyOn(Date.prototype, 'toLocaleDateString')
    .mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return realLocaleDate.call(this, locales, {timeZone, ...options});
    });
}
