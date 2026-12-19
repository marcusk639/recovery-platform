import {
  Alert,
  Linking,
  advance,
  alertButtons,
  act,
  byTestID,
  confirmationVisible,
  emitAppState,
  mockRouteParams,
  pressable,
  press,
  render,
  setUp,
  texts,
  withGroup,
} from './groupDonationHarness';

// Characterization tests: the deep links built for each payment app, the
// fallbacks, Zelle's instructions and the return-from-app confirmation.
setUp();

const openURL = Linking.openURL as jest.Mock;
const canOpenURL = Linking.canOpenURL as jest.Mock;

const VENMO_APP =
  'venmo://paycharge?txn=pay&recipients=alice&note=Donation%20to%20Test%20Group&amount=10';

describe('GroupDonationScreen — payment app links', () => {
  beforeEach(() =>
    withGroup({venmo: 'alice', cashApp: 'bob', paypal: 'carol', zelle: 'z'}),
  );

  it('opens the Venmo app with recipient, note and amount', async () => {
    const root = await render();
    await press(root, 'venmo-button');
    expect(canOpenURL).toHaveBeenCalledWith(VENMO_APP);
    expect(openURL.mock.calls).toEqual([[VENMO_APP]]);
  });

  it('falls back to the Venmo profile page, without the amount', async () => {
    canOpenURL.mockResolvedValue(false);
    const root = await render();
    await press(root, 'venmo-button');
    expect(canOpenURL).toHaveBeenCalledWith(VENMO_APP);
    expect(openURL.mock.calls).toEqual([['https://venmo.com/u/alice']]);
  });

  it('encodes the route group name in the Venmo note', async () => {
    mockRouteParams.groupName = 'A & B';
    const root = await render();
    await press(root, 'venmo-button');
    expect(openURL).toHaveBeenCalledWith(
      'venmo://paycharge?txn=pay&recipients=alice&note=Donation%20to%20A%20%26%20B&amount=10',
    );
  });

  it.each([
    ['cashapp-button', 'https://cash.app/$bob/10'],
    ['paypal-button', 'https://paypal.me/carol/10'],
  ])('%s opens %s whether or not it can be opened', async (id, url) => {
    let root = await render();
    await press(root, id);
    expect(canOpenURL).toHaveBeenCalledWith(url);
    expect(openURL.mock.calls).toEqual([[url]]);

    openURL.mockClear();
    canOpenURL.mockResolvedValue(false);
    root = await render();
    await press(root, id);
    expect(openURL.mock.calls).toEqual([[url]]);
  });

  it('sends the selected chip amount', async () => {
    const root = await render();
    await press(root, '$50');
    await press(root, 'cashapp-button');
    await press(root, 'paypal-button');
    await press(root, 'venmo-button');
    expect(openURL.mock.calls).toEqual([
      ['https://cash.app/$bob/50'],
      ['https://paypal.me/carol/50'],
      [VENMO_APP.replace('amount=10', 'amount=50')],
    ]);
  });

  // Pinned as-is: handles go into the URL unencoded and unstripped, so a
  // PayPal.me link saved in full (which PaymentLinks allows) is nested.
  it('puts the stored handle into the URL verbatim', async () => {
    withGroup({paypal: 'https://paypal.me/carol', cashApp: '$bob'});
    const root = await render();
    await press(root, 'paypal-button');
    await press(root, 'cashapp-button');
    expect(openURL.mock.calls).toEqual([
      ['https://paypal.me/https://paypal.me/carol/10'],
      ['https://cash.app/$$bob/10'],
    ]);
  });

  it('opens the web fallback when the app check throws', async () => {
    canOpenURL.mockRejectedValue(new Error('no'));
    const root = await render();
    await press(root, 'venmo-button');
    expect(openURL.mock.calls).toEqual([['https://venmo.com/u/alice']]);
  });

  it('retries with the web fallback when opening the app fails', async () => {
    openURL.mockRejectedValueOnce(new Error('no'));
    const root = await render();
    await press(root, 'paypal-button');
    expect(openURL.mock.calls).toEqual([
      ['https://paypal.me/carol/10'],
      ['https://paypal.me/carol/10'],
    ]);
  });

  // Pinned as-is: a failing fallback is not caught, so the press rejects.
  it('lets a failing fallback reject the press', async () => {
    openURL.mockRejectedValue(new Error('no'));
    const root = await render();
    const venmo = pressable(root, 'venmo-button');
    await act(async () => {
      await expect(venmo.props.onPress()).rejects.toThrow('no');
    });
  });
});

describe('GroupDonationScreen — Zelle', () => {
  beforeEach(() => withGroup({zelle: 'z@x.org'}));

  it('shows instructions with the amount, handle and group name', async () => {
    const root = await render();
    await press(root, '$20');
    await press(root, 'zelle-button');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Send via Zelle',
      'Open your banking app and send $20 to:\n\nz@x.org\n\nInclude "Test Group" in the memo.',
      expect.any(Array),
    );
    expect(alertButtons('Send via Zelle')).toEqual([
      {text: 'Copy Info', onPress: expect.any(Function)},
      {text: 'I Sent It', onPress: expect.any(Function)},
      {text: 'Cancel', style: 'cancel'},
    ]);
    expect(canOpenURL).not.toHaveBeenCalled();
    expect(openURL).not.toHaveBeenCalled();
    expect(confirmationVisible(root)).toBe(false);
  });

  it('asks for confirmation once the user says they sent it', async () => {
    const root = await render();
    await press(root, '$20');
    await press(root, 'zelle-button');
    await act(async () => alertButtons('Send via Zelle')[1].onPress!());
    expect(confirmationVisible(root)).toBe(true);
    expect(texts(root)).toContain('Via Zelle to Test Group');
    const input = byTestID(root, 'confirmation-amount-input')[0];
    expect(input.props.value).toBe('20');
  });
});

describe('GroupDonationScreen — returning from the payment app', () => {
  beforeEach(() => withGroup({venmo: 'alice', paypal: 'carol'}));

  async function leaveAndReturn() {
    await emitAppState('background');
    await emitAppState('active');
  }

  it('asks for confirmation 500ms after the user comes back', async () => {
    const root = await render();
    await press(root, 'venmo-button');
    await leaveAndReturn();
    expect(confirmationVisible(root)).toBe(false);
    advance(499);
    expect(confirmationVisible(root)).toBe(false);
    advance(1);
    expect(confirmationVisible(root)).toBe(true);
    expect(texts(root)).toContain('Via Venmo to Test Group');
  });

  it('also asks after coming back from inactive', async () => {
    const root = await render();
    await press(root, 'paypal-button');
    await emitAppState('inactive');
    await emitAppState('active');
    advance(500);
    expect(confirmationVisible(root)).toBe(true);
    expect(texts(root)).toContain('Via PayPal to Test Group');
  });

  it('asks after the web fallback too', async () => {
    canOpenURL.mockResolvedValue(false);
    const root = await render();
    await press(root, 'venmo-button');
    await leaveAndReturn();
    advance(500);
    expect(confirmationVisible(root)).toBe(true);
  });

  it('does not ask when no payment app was opened', async () => {
    const root = await render();
    await leaveAndReturn();
    advance(1000);
    expect(confirmationVisible(root)).toBe(false);
  });

  it('asks only once per opened link', async () => {
    const root = await render();
    await press(root, 'venmo-button');
    await leaveAndReturn();
    advance(500);
    await press(root, 'Skip');
    expect(confirmationVisible(root)).toBe(false);
    await leaveAndReturn();
    advance(1000);
    expect(confirmationVisible(root)).toBe(false);
  });
});
