/**
 * Pure tree queries for the ManageAgendaScreen suites (no mocks here).
 * The harness re-exports them; specs import only from the harness.
 */
import type {ReactTestInstance} from 'react-test-renderer';

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNode = (root: ReactTestInstance, text: string) =>
  root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];

export const icons = (root: ReactTestInstance, name?: string) =>
  root.findAll(
    n => n.type === 'Icon' && (name === undefined || n.props.name === name),
  );

/** The nearest pressable ancestor (one with an onPress) of a node. */
export function pressableOf(node: ReactTestInstance): ReactTestInstance {
  let current: ReactTestInstance | null = node;
  while (current && typeof current.props.onPress !== 'function') {
    current = current.parent;
  }
  if (!current) {
    throw new Error('no pressable ancestor');
  }
  return current;
}

/** The visible Modal host elements, in render order. */
export const modals = (root: ReactTestInstance) =>
  root.findAll(
    n =>
      typeof n.type === 'string' &&
      typeof n.props.onRequestClose === 'function',
  );

/** The visible add/edit form's TextInputs keyed by placeholder. */
export function input(root: ReactTestInstance, placeholder: string) {
  const [node] = root.findAll(
    n => n.type === 'TextInput' && n.props.placeholder === placeholder,
  );
  return node;
}

export const TITLE = 'Enter agenda item title';
export const DESCRIPTION = 'Enter description (optional)';
export const MINUTES = 'e.g., 10';

/** The card titles (texts starting "Fake Item"), in render order. */
export const cardTitles = (root: ReactTestInstance) =>
  texts(root).filter(t => t.startsWith('Fake Item'));
