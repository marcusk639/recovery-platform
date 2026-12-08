import {
  Alert,
  act,
  addExternalDonation,
  advance,
  alertButtons,
  byTestID,
  confirmationVisible,
  emitAppState,
  mockDispatch,
  mockGoBack,
  mockState,
  pressable,
  press,
  render,
  setUp,
  tap,
  texts,
  typeInto,
  withGroup,
} from './groupDonationHarness';

// Characterization tests: recording a self-reported payment-link donation in
// the group treasury.
setUp();

type Root = Awaited<ReturnType<typeof render>>;
const AMOUNT = 'confirmation-amount-input';
const CONFIRM = 'Yes, Record It';
const amountValue = (root: Root) => byTestID(root, AMOUNT)[0].props.value;

async function openViaVenmo(chip?: string) {
  const root = await render();
  if (chip) {
    await press(root, chip);
  }
  await press(root, 'venmo-button');
  await emitAppState('background');
  await emitAppState('active');
  advance(500);
  return root;
}

async function openViaZelle() {
  const root = await render();
  await press(root, 'zelle-button');
  await act(async () => alertButtons('Send via Zelle')[1].onPress!());
  return root;
}

describe('GroupDonationScreen — confirming a payment-link donation', () => {
  beforeEach(() => withGroup({venmo: 'alice', zelle: 'z@x.org'}));

  it('prefills the selected amount and names the method', async () => {
    const root = await openViaVenmo('$20');
    expect(amountValue(root)).toBe('20');
    const input = byTestID(root, AMOUNT)[0];
    expect(input.props.keyboardType).toBe('decimal-pad');
    expect(input.props.autoFocus).toBe(true);
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Did you complete your donation?',
        'Via Venmo to Test Group',
        'How much did you donate?',
        "This will be recorded in the group's treasury as a self-reported donation.",
      ]),
    );
  });

  it('is anonymous by default and can be toggled', async () => {
    const root = await openViaVenmo();
    expect(texts(root)).toContain('Your name will not be shown');
    await press(root, 'Make my donation anonymous');
    expect(texts(root)).toContain('Your name will appear in the treasury');
    await press(root, 'Make my donation anonymous');
    expect(texts(root)).toContain('Your name will not be shown');
  });

  it('disables confirm while the amount is empty', async () => {
    const root = await openViaVenmo();
    await typeInto(root, AMOUNT, '');
    expect(pressable(root, CONFIRM).props.disabled).toBe(true);
    await typeInto(root, AMOUNT, '5');
    expect(pressable(root, CONFIRM).props.disabled).toBe(false);
  });

  it.each(['abc', '0', '-3', '.'])('rejects %p as an amount', async value => {
    const root = await openViaVenmo();
    await typeInto(root, AMOUNT, value);
    await press(root, CONFIRM);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Invalid Amount',
      'Please enter a valid donation amount.',
    );
    expect(addExternalDonation).not.toHaveBeenCalled();
    expect(confirmationVisible(root)).toBe(true);
  });

  it('records an anonymous donation in dollars and thanks the donor', async () => {
    mockState.currentUser = {uid: 'u1', displayName: 'Pat'};
    const root = await openViaVenmo();
    await typeInto(root, AMOUNT, '12.5');
    await press(root, CONFIRM);
    expect(addExternalDonation).toHaveBeenCalledWith({
      groupId: 'g1',
      amount: 12.5,
      paymentMethod: 'Venmo',
      donorName: undefined,
      donorId: undefined,
      isAnonymous: true,
    });
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({type: 'treasury/addExternal'}),
    );
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Thank You!',
        'Your donation of $12.5 has been processed successfully.',
      ]),
    );
    expect(mockGoBack).not.toHaveBeenCalled();
    advance(1999);
    expect(mockGoBack).not.toHaveBeenCalled();
    advance(1);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('records the donor when not anonymous', async () => {
    mockState.currentUser = {uid: 'u1', displayName: 'Pat'};
    const root = await openViaZelle();
    await press(root, 'Make my donation anonymous');
    await press(root, CONFIRM);
    expect(addExternalDonation).toHaveBeenCalledWith({
      groupId: 'g1',
      amount: 10,
      paymentMethod: 'Zelle',
      donorName: 'Pat',
      donorId: 'u1',
      isAnonymous: false,
    });
  });

  it('omits a missing display name', async () => {
    mockState.currentUser = {uid: 'u1', displayName: null};
    const root = await openViaVenmo();
    await press(root, 'Make my donation anonymous');
    await press(root, CONFIRM);
    expect(addExternalDonation).toHaveBeenCalledWith(
      expect.objectContaining({donorName: undefined, donorId: 'u1'}),
    );
  });

  // Pinned as-is: parseFloat reads the leading number and ignores the rest.
  it('records the leading number of a partly numeric amount', async () => {
    const root = await openViaVenmo();
    await typeInto(root, AMOUNT, '7abc');
    await press(root, CONFIRM);
    expect(addExternalDonation).toHaveBeenCalledWith(
      expect.objectContaining({amount: 7}),
    );
    expect(texts(root)).toContain(
      'Your donation of $7abc has been processed successfully.',
    );
  });

  it('shows a spinner and blocks both buttons while saving', async () => {
    let resolve!: () => void;
    mockDispatch.mockReturnValue({
      unwrap: () => new Promise<void>(r => (resolve = r)),
    });
    const root = await openViaVenmo();
    await tap(root, CONFIRM);
    expect(pressable(root, 'Skip').props.disabled).toBe(true);
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(1);
    expect(texts(root)).not.toContain(CONFIRM);
    await act(async () => resolve());
    expect(texts(root)).toContain('Thank You!');
  });

  it.each([
    [new Error('Treasury closed'), 'Treasury closed'],
    [{}, 'Failed to record donation. Please try again.'],
  ])(
    'reports a failed save (%p) and keeps the modal open',
    async (err, msg) => {
      mockDispatch.mockReturnValue({unwrap: () => Promise.reject(err)});
      const root = await openViaVenmo();
      await press(root, CONFIRM);
      expect(Alert.alert).toHaveBeenCalledWith('Error', msg);
      expect(confirmationVisible(root)).toBe(true);
      expect(pressable(root, CONFIRM).props.disabled).toBe(false);
      expect(texts(root)).not.toContain('Thank You!');
    },
  );

  it('skips without recording and resets the form', async () => {
    const root = await openViaVenmo();
    await press(root, 'Make my donation anonymous');
    await typeInto(root, AMOUNT, '99');
    await press(root, 'Skip');
    expect(confirmationVisible(root)).toBe(false);
    expect(addExternalDonation).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();

    await press(root, 'zelle-button');
    await act(async () => alertButtons('Send via Zelle')[1].onPress!());
    expect(amountValue(root)).toBe('10');
    expect(texts(root)).toContain('Your name will not be shown');
  });

  it('treats the Android back button as Skip', async () => {
    const root = await openViaVenmo();
    const modal = root.findAll(
      n => n.props.onRequestClose && n.props.animationType === 'slide',
    )[0];
    expect(modal.props.transparent).toBe(true);
    await act(async () => modal.props.onRequestClose());
    expect(confirmationVisible(root)).toBe(false);
    expect(addExternalDonation).not.toHaveBeenCalled();
  });
});
