import {
  act,
  createGroup,
  fillMeeting,
  flush,
  isIDDisabled,
  mockCallable,
  mockCreatePaymentMethod,
  mockDispatch,
  mockHttpsCallable,
  mockNavigate,
  next,
  render,
  setUp,
  submit,
  submitted,
  toStep2,
  typeInto,
  updateState,
} from './createGroupHarness';

setUp();

describe('CreateGroupScreen — while the referral code is being applied', () => {
  // The createGroup thunk calls onSuccess without awaiting it (see the
  // groupsSlice createGroup test), so the store reaches 'succeeded' while
  // applyReferralCode is still running and the screen is still on step 4.
  // Create Group used to be enabled again there, and a second press created
  // a second payment method, group, Stripe customer and subscription. A
  // created group now keeps the submit locked.
  it('keeps Create Group locked once the group exists, so a second press creates nothing', async () => {
    let fulfil!: (action: unknown) => void;
    // What the real store returns: the thunk's promise.
    mockDispatch.mockImplementation(
      () => new Promise(resolve => (fulfil = resolve)),
    );
    let finishReferral!: (value: unknown) => void;
    mockCallable.mockReturnValue(
      new Promise(resolve => (finishReferral = resolve)),
    );
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await next(root);
    await typeInto(root, 'e.g. JOHN2024', 'abc12');
    await next(root);
    await submit(root);

    // What the real thunk does: pending, then onSuccess (not awaited), then
    // fulfilled, all before the referral callable settles.
    await updateState({status: 'loading'});
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);
    await act(async () => {
      submitted().onSuccess({id: 'g1', name: 'Serenity'});
      fulfil({type: 'groups/create/fulfilled'});
      await flush();
    });
    await updateState({status: 'succeeded'});

    expect(mockHttpsCallable).toHaveBeenCalledWith('applyReferralCode');
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);

    await next(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(1);
    expect(createGroup).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishReferral({data: {}});
      await flush();
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });
});
