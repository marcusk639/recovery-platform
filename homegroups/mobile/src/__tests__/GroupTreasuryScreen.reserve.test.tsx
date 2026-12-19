import {Alert} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  act,
  asAdmin,
  asTreasurer,
  byTestID,
  dispatchedTypes,
  has,
  mockDispatch,
  mockState,
  press,
  pressableOf,
  pressID,
  render,
  setUp,
  textNode,
  texts,
} from './groupTreasuryHarness';

// Characterization tests: pin the prudent-reserve editor, its validation and
// its save flow.
setUp();

let alert: jest.SpyInstance;
beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

async function openEditor(): Promise<ReactTestInstance> {
  const root = (await render()).root;
  await pressID(root, 'edit-prudent-reserve-button');
  return root;
}
const input = (root: ReactTestInstance) =>
  byTestID(root, 'prudent-reserve-input')[0];
async function type(root: ReactTestInstance, value: string) {
  await act(async () => input(root).props.onChangeText(value));
}
const save = (root: ReactTestInstance) =>
  pressID(root, 'save-prudent-reserve-button');
const modalOpen = (root: ReactTestInstance) =>
  has(root, 'prudent-reserve-input');

describe('GroupTreasuryScreen — reserve editor', () => {
  it('is closed until the pencil is pressed', async () => {
    asAdmin();
    const root = (await render()).root;
    expect(modalOpen(root)).toBe(false);
    await pressID(root, 'edit-prudent-reserve-button');
    expect(modalOpen(root)).toBe(true);
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Edit Prudent Reserve',
        "Set your group's prudent reserve goal. Most groups use $200-$2,000 (typically 2-3 months of expenses).",
        '$',
        'Cancel',
        'Save',
      ]),
    );
  });

  it('prefills the current reserve as a plain number string', async () => {
    asTreasurer({stats: {...mockState.stats, prudentReserve: 250.5}});
    const root = await openEditor();
    expect(input(root).props).toMatchObject({
      value: '250.5',
      placeholder: '600',
      keyboardType: 'decimal-pad',
    });
  });

  it('prefills a zero reserve as "0", not the 600 default', async () => {
    // The '600' fallback is unreachable: a missing reserve crashes the
    // summary first (pinned in the loading suite).
    asAdmin({stats: {...mockState.stats, prudentReserve: 0}});
    expect(input(await openEditor()).props.value).toBe('0');
  });

  it('closes on Cancel and on the hardware back request', async () => {
    asAdmin();
    let root = await openEditor();
    await press(textNode(root, 'Cancel'));
    expect(modalOpen(root)).toBe(false);
    root = await openEditor();
    const modal = root.findAll(
      n => typeof n.props.onRequestClose === 'function',
    )[0];
    await act(async () => modal.props.onRequestClose());
    expect(modalOpen(root)).toBe(false);
  });
});

describe('GroupTreasuryScreen — reserve validation', () => {
  it.each([
    ['abc', 'Please enter a valid amount'],
    ['', 'Please enter a valid amount'],
    ['-5', 'Please enter a valid amount'],
    ['10000.01', 'Prudent reserve cannot exceed $10,000'],
  ])('rejects %p with "%s" and saves nothing', async (value, message) => {
    asAdmin();
    const root = await openEditor();
    await type(root, value);
    await save(root);
    expect(alert).toHaveBeenCalledWith('Error', message);
    expect(dispatchedTypes()).not.toContain('treasury/updateReserve');
    expect(modalOpen(root)).toBe(true);
  });

  it.each([
    ['10000', 10000],
    ['0', 0],
    ['12abc', 12],
    ['1,500', 1],
    [' 42.5 ', 42.5],
  ])('accepts %p as %p (parseFloat semantics)', async (value, amount) => {
    asAdmin();
    const root = await openEditor();
    await type(root, value);
    await save(root);
    expect(mockDispatch.mock.calls.map(c => c[0])).toContainEqual({
      type: 'treasury/updateReserve',
      arg: {groupId: 'g1', amount},
    });
  });
});

describe('GroupTreasuryScreen — reserve save', () => {
  it('saves, refetches stats, closes and confirms', async () => {
    asAdmin();
    const root = await openEditor();
    await type(root, '750');
    mockDispatch.mockClear();
    await save(root);
    expect(mockDispatch.mock.calls.map(c => c[0])).toEqual([
      {type: 'treasury/updateReserve', arg: {groupId: 'g1', amount: 750}},
      {type: 'treasury/fetch', id: 'g1'},
    ]);
    expect(modalOpen(root)).toBe(false);
    expect(alert).toHaveBeenCalledWith('Success', 'Prudent reserve updated');
  });

  it('shows an Error message and keeps the modal open', async () => {
    asAdmin();
    const root = await openEditor();
    mockDispatch.mockReturnValueOnce({
      unwrap: () => Promise.reject(new Error('Network down')),
    });
    await save(root);
    expect(alert).toHaveBeenCalledWith('Error', 'Network down');
    expect(dispatchedTypes()).not.toContain('treasury/fetch');
    expect(modalOpen(root)).toBe(true);
  });

  it('drops a rejected string and shows the generic message', async () => {
    // updatePrudentReserve rejects with a plain string (rejectWithValue), so
    // error.message is undefined here and the server's text is lost.
    asAdmin();
    const root = await openEditor();
    mockDispatch.mockReturnValueOnce({
      unwrap: () => Promise.reject('Permission denied'),
    });
    await save(root);
    expect(alert).toHaveBeenCalledWith(
      'Error',
      'Failed to update prudent reserve',
    );
  });

  it('disables both buttons and shows a spinner while saving', async () => {
    asAdmin();
    const root = await openEditor();
    let finish!: () => void;
    mockDispatch.mockReturnValueOnce({
      unwrap: () => new Promise<void>(resolve => (finish = resolve)),
    });
    const saveButton = () =>
      root.findAll(n => n.props.testID === 'save-prudent-reserve-button')[0];
    await act(async () => {
      saveButton().props.onPress();
    });
    expect(saveButton().props.disabled).toBe(true);
    expect(textNode(root, 'Save')).toBeUndefined();
    expect(pressableOf(textNode(root, 'Cancel')).props.disabled).toBe(true);
    await act(async () => finish());
    expect(modalOpen(root)).toBe(false);
    expect(alert).toHaveBeenCalledWith('Success', 'Prudent reserve updated');
  });
});
