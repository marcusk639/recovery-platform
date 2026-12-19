import {
  act,
  createGroup,
  fillMeeting,
  flush,
  isIDDisabled,
  mockCallable,
  mockCreatePaymentMethod,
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
  // Bug kept: the createGroup thunk calls onSuccess without awaiting it (see
  // the groupsSlice createGroup test), so the store reaches 'succeeded' while
  // applyReferralCode is still running and the screen is still on step 4.
  // Create Group is enabled again, and a second press creates a second
  // payment method, group, Stripe customer and subscription.
  it('BUG (pinned): Create Group is enabled again and a second press creates a second group', async () => {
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
      await flush();
    });
    await updateState({status: 'succeeded'});

    expect(mockHttpsCallable).toHaveBeenCalledWith('applyReferralCode');
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(false);

    await next(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(2);
    expect(createGroup).toHaveBeenCalledTimes(2);

    await act(async () => {
      finishReferral({data: {}});
      await flush();
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });
});
