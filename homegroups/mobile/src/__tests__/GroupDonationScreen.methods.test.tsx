import {StyleSheet} from 'react-native';
import {
  Alert,
  act,
  byTestID,
  has,
  mockState,
  pressable,
  press,
  render,
  setUp,
  texts,
  withGroup,
} from './groupDonationHarness';

// Characterization tests: which donation methods the screen offers for what
// the group has configured, and how the amount chips drive them.
setUp();

const ALL_LINKS = {
  venmo: 'alice',
  cashApp: 'bob',
  paypal: 'carol',
  zelle: 'z@x.org',
};
const METHOD_IDS = [
  'venmo-button',
  'cashapp-button',
  'paypal-button',
  'zelle-button',
];
const shown = (root: Awaited<ReturnType<typeof render>>) =>
  METHOD_IDS.filter(id => has(root, id));
const bg = (root: Awaited<ReturnType<typeof render>>, idOrText: string) =>
  StyleSheet.flatten(pressable(root, idOrText).props.style).backgroundColor;

describe('GroupDonationScreen — what the group has configured', () => {
  it('shows only the header and footer when nothing is configured', async () => {
    const root = await render();
    expect(shown(root)).toEqual([]);
    expect(has(root, 'stripe-option-button')).toBe(false);
    const all = texts(root);
    expect(all).toEqual(
      expect.arrayContaining([
        '💝',
        'Donate to Test Group',
        'Support the 7th Tradition',
        'Your contribution helps cover group expenses like rent and literature.',
      ]),
    );
    expect(all).not.toContain('Select amount');
  });

  it('renders the same empty screen while the group is not loaded', async () => {
    mockState.group = undefined;
    const root = await render();
    expect(shown(root)).toEqual([]);
    expect(has(root, 'stripe-option-button')).toBe(false);
    expect(texts(root)).toContain('Donate to Test Group');
  });

  it.each([
    ['venmo', 'venmo-button'],
    ['cashApp', 'cashapp-button'],
    ['paypal', 'paypal-button'],
    ['zelle', 'zelle-button'],
  ])('shows only the %s button when it is the only link', async (key, id) => {
    withGroup({[key]: 'handle'});
    const root = await render();
    expect(shown(root)).toEqual([id]);
    expect(texts(root)).toEqual(
      expect.arrayContaining(['Select amount', 'Choose how to donate']),
    );
    expect(has(root, 'stripe-option-button')).toBe(false);
  });

  it('lists every configured link in a fixed order', async () => {
    withGroup({zelle: 'z', paypal: 'p', venmo: 'v', cashApp: 'c'});
    const root = await render();
    const order = root
      .findAll(
        n => METHOD_IDS.includes(n.props.testID) && typeof n.type === 'string',
      )
      .map(n => n.props.testID);
    expect(order).toEqual(METHOD_IDS);
  });

  it('treats an empty handle as not configured', async () => {
    withGroup({venmo: '', zelle: 'z@x.org'});
    const root = await render();
    expect(shown(root)).toEqual(['zelle-button']);
  });

  it('renders no link section when every handle is empty', async () => {
    withGroup({venmo: '', zelle: ''}, 'acct_1');
    const root = await render();
    expect(shown(root)).toEqual([]);
    expect(texts(root)).not.toContain('Select amount');
    expect(texts(root)).not.toContain('or');
    expect(has(root, 'stripe-option-button')).toBe(true);
  });

  it('labels each button with the amount and handle', async () => {
    withGroup(ALL_LINKS);
    const all = texts(await render());
    expect(all).toEqual(
      expect.arrayContaining([
        'Pay $10 with Venmo',
        '@alice',
        'Pay $10 with Cash App',
        '$bob',
        'Pay $10 with PayPal',
        'paypal.me/carol',
        'Send $10 via Zelle',
        'z@x.org',
        'V',
        '$',
        'P',
        'Z',
      ]),
    );
  });

  it('colors each button in its brand color', async () => {
    withGroup(ALL_LINKS);
    const root = await render();
    expect(METHOD_IDS.map(id => bg(root, id))).toEqual([
      '#008CFF',
      '#00D632',
      '#003087',
      '#6D1ED4',
    ]);
  });

  // Pinned as-is: the screen prefixes "@" and "$" itself, so a handle saved
  // with its prefix (which PaymentLinks allows) shows it twice.
  it('doubles a prefix the treasurer already typed', async () => {
    withGroup({venmo: '@alice', cashApp: '$bob'});
    const all = texts(await render());
    expect(all).toEqual(expect.arrayContaining(['@@alice', '$$bob']));
  });

  it('offers only the card option when only Stripe is connected', async () => {
    withGroup({}, 'acct_1');
    const root = await render();
    expect(shown(root)).toEqual([]);
    expect(has(root, 'stripe-option-button')).toBe(true);
    expect(texts(root)).toContain('Pay with Credit Card');
    expect(texts(root)).not.toContain('or');
  });

  it('separates links and the card option with "or"', async () => {
    withGroup({venmo: 'alice'}, 'acct_1');
    const root = await render();
    expect(shown(root)).toEqual(['venmo-button']);
    expect(has(root, 'stripe-option-button')).toBe(true);
    expect(texts(root)).toContain('or');
  });
});

describe('GroupDonationScreen — amount chips', () => {
  beforeEach(() => withGroup(ALL_LINKS));

  it('offers $5, $10, $20, $50 and Other, with $10 selected', async () => {
    const root = await render();
    const chips = ['$5', '$10', '$20', '$50', 'Other'];
    chips.forEach(chip => expect(texts(root)).toContain(chip));
    expect(chips.map(chip => bg(root, chip))).toEqual([
      '#F5F5F5',
      '#E3F2FD',
      '#F5F5F5',
      '#F5F5F5',
      '#F5F5F5',
    ]);
  });

  it('updates every button when a preset is chosen', async () => {
    const root = await render();
    await press(root, '$50');
    expect(bg(root, '$50')).toBe('#E3F2FD');
    expect(bg(root, '$10')).toBe('#F5F5F5');
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Pay $50 with Venmo',
        'Pay $50 with Cash App',
        'Pay $50 with PayPal',
        'Send $50 via Zelle',
      ]),
    );
  });

  async function enterCustom(value: string | undefined) {
    const root = await render();
    await press(root, 'Other');
    const [title, message, buttons, type, defaultValue, keyboard] = (
      Alert.prompt as jest.Mock
    ).mock.calls[0];
    expect([title, message, type, defaultValue, keyboard]).toEqual([
      'Custom Amount',
      'Enter donation amount',
      'plain-text',
      '10',
      'number-pad',
    ]);
    expect(buttons.map((b: {text: string}) => b.text)).toEqual([
      'Cancel',
      'OK',
    ]);
    expect(buttons[0].style).toBe('cancel');
    act(() => buttons[1].onPress(value));
    return root;
  }

  it('selects a custom amount and shows it on the Other chip', async () => {
    const root = await enterCustom('15');
    expect(texts(root)).toEqual(
      expect.arrayContaining(['$15', 'Pay $15 with Venmo']),
    );
    expect(texts(root)).not.toContain('Other');
    expect(bg(root, '$15')).toBe('#E3F2FD');
    expect(bg(root, '$10')).toBe('#F5F5F5');
    await press(root, '$15');
    expect((Alert.prompt as jest.Mock).mock.calls[1][4]).toBe('15');
  });

  it('drops the cents from a decimal custom amount', async () => {
    const root = await enterCustom('12.75');
    expect(texts(root)).toContain('Pay $12 with Venmo');
  });

  it('selects the matching preset when a custom amount equals one', async () => {
    const root = await enterCustom('20');
    expect(texts(root)).toContain('Other');
    expect(bg(root, '$20')).toBe('#E3F2FD');
  });

  it.each(['abc', '0', '-5', '', undefined])(
    'ignores the custom amount %p',
    async value => {
      const root = await enterCustom(value);
      expect(texts(root)).toEqual(
        expect.arrayContaining(['Other', 'Pay $10 with Venmo']),
      );
    },
  );

  it('hides the chips when only Stripe is connected', async () => {
    withGroup({}, 'acct_1');
    const root = await render();
    expect(texts(root)).not.toContain('$10');
    expect(byTestID(root, 'venmo-button')).toHaveLength(0);
  });
});
