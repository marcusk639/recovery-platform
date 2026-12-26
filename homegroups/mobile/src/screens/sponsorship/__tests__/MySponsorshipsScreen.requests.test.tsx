/**
 * MySponsorshipsScreen: accepting and declining a request sent to me, their
 * confirm alerts, dispatched thunk arguments, error messages, the in-flight
 * state and the reload afterwards.
 */
import {
  ME,
  acceptSponsorshipRequest,
  act,
  alertSpy,
  deferred,
  flush,
  lastAlert,
  mockDispatch,
  mockGetDocs,
  pressAlertButton,
  pressText,
  pressableOf,
  rejectSponsorshipRequest,
  render,
  requestDoc,
  resetState,
  setUp,
  textNodes,
  texts,
  unwrapRejects,
  unwrapWith,
} from '../../../__tests__/mySponsorshipsHarness';

setUp();

const twoRequests = () =>
  resetState({
    requestsToMe: [
      requestDoc('r1', 'g1', {sponseeId: 'u2', sponseeName: 'Sponsee One'}),
      requestDoc('r2', 'g2', {sponseeId: 'u3', sponseeName: 'Sponsee Two'}),
    ],
  });

describe('accept', () => {
  it('confirms with the sponsee name before doing anything', async () => {
    twoRequests();
    const tree = await render();
    await pressText(tree.root, 'Accept', 1);
    const [title, message, buttons] = lastAlert();
    expect(title).toBe('Accept Sponsorship Request');
    expect(message).toBe(
      "Are you sure you want to become Sponsee Two's sponsor?",
    );
    expect(buttons?.map(b => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Accept', undefined],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('dispatches acceptSponsorshipRequest with the path groupId, then thanks and reloads', async () => {
    twoRequests();
    const tree = await render();
    await pressText(tree.root, 'Accept', 1);
    await pressAlertButton('Accept');
    expect(acceptSponsorshipRequest).toHaveBeenCalledWith({
      groupId: 'g2',
      requestId: 'r2',
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'sponsorship/accept',
      arg: {groupId: 'g2', requestId: 'r2'},
    });
    expect(lastAlert()).toEqual(['Success', "You are now Sponsee Two's sponsor!"]);
    expect(mockGetDocs).toHaveBeenCalledTimes(8);
  });

  it('takes the groupId from the segment after "groups" in the doc path', async () => {
    resetState({
      requestsToMe: [
        requestDoc(
          'r5',
          'ignored',
          {sponseeId: 'u2'},
          'tenants/t1/groups/g-deep/sponsorshipRequests/r5',
        ),
      ],
    });
    const tree = await render();
    await pressText(tree.root, 'Accept');
    await pressAlertButton('Accept');
    expect(acceptSponsorshipRequest).toHaveBeenCalledWith({
      groupId: 'g-deep',
      requestId: 'r5',
    });
  });

  it('uses the first path segment when the path has no "groups" segment', async () => {
    resetState({
      requestsToMe: [
        requestDoc('r6', 'x', {sponseeId: 'u2'}, 'sponsorshipRequests/r6'),
      ],
    });
    const tree = await render();
    await pressText(tree.root, 'Accept');
    await pressAlertButton('Accept');
    expect(acceptSponsorshipRequest).toHaveBeenCalledWith({
      groupId: 'sponsorshipRequests',
      requestId: 'r6',
    });
  });

  it('does nothing on Cancel', async () => {
    twoRequests();
    const tree = await render();
    await pressText(tree.root, 'Accept');
    await pressAlertButton('Cancel');
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(alertSpy()).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a rejected string', 'Already has a sponsor', 'Already has a sponsor'],
    ['an Error', new Error('Request expired'), 'Request expired'],
    ['an object without a message', {}, 'Failed to accept request.'],
    ['undefined', undefined, 'Failed to accept request.'],
  ])('shows %s as the error and does not reload', async (_l, err, shown) => {
    twoRequests();
    const tree = await render();
    unwrapRejects(err);
    await pressText(tree.root, 'Accept');
    await pressAlertButton('Accept');
    expect(lastAlert()).toEqual(['Error', shown]);
    expect(mockGetDocs).toHaveBeenCalledTimes(4);
  });

  it('disables only that card and shows a spinner while accepting, then restores it', async () => {
    twoRequests();
    const tree = await render();
    const pending = deferred();
    unwrapWith(pending.promise);
    await pressText(tree.root, 'Accept');
    await pressAlertButton('Accept');

    expect(textNodes(tree.root, 'Accept')).toHaveLength(1);
    const spinners = tree.root.findAll(n => n.type === 'ActivityIndicator');
    expect(spinners).toHaveLength(1);
    expect(spinners[0].props.color).toBe('#FFFFFF');
    expect(pressableOf(spinners[0]).props.disabled).toBe(true);
    expect(pressableOf(textNodes(tree.root, 'Decline')[0]).props.disabled).toBe(
      true,
    );
    expect(pressableOf(textNodes(tree.root, 'Decline')[1]).props.disabled).toBe(
      false,
    );
    expect(pressableOf(textNodes(tree.root, 'Accept')[0]).props.disabled).toBe(
      false,
    );

    await act(async () => {
      pending.reject('nope');
      await flush();
    });
    expect(textNodes(tree.root, 'Accept')).toHaveLength(2);
    expect(pressableOf(textNodes(tree.root, 'Decline')[0]).props.disabled).toBe(
      false,
    );
  });
});

describe('decline', () => {
  it('confirms destructively with the sponsee name', async () => {
    twoRequests();
    const tree = await render();
    await pressText(tree.root, 'Decline');
    const [title, message, buttons] = lastAlert();
    expect(title).toBe('Decline Sponsorship Request');
    expect(message).toBe(
      "Are you sure you want to decline Sponsee One's request?",
    );
    expect(buttons?.map(b => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Decline', 'destructive'],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('dispatches rejectSponsorshipRequest, confirms and reloads', async () => {
    twoRequests();
    const tree = await render();
    await pressText(tree.root, 'Decline');
    await pressAlertButton('Decline');
    expect(rejectSponsorshipRequest).toHaveBeenCalledWith({
      groupId: 'g1',
      requestId: 'r1',
    });
    expect(acceptSponsorshipRequest).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'sponsorship/reject',
      arg: {groupId: 'g1', requestId: 'r1'},
    });
    expect(lastAlert()).toEqual([
      'Request Declined',
      'The sponsorship request has been declined.',
    ]);
    expect(mockGetDocs).toHaveBeenCalledTimes(8);
  });

  it('does nothing on Cancel', async () => {
    twoRequests();
    const tree = await render();
    await pressText(tree.root, 'Decline');
    await pressAlertButton('Cancel');
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it.each([
    ['a rejected string', 'Not allowed', 'Not allowed'],
    ['an Error', new Error('Gone'), 'Gone'],
    ['an object without a message', {code: 'x'}, 'Failed to decline request.'],
    ['null', null, 'Failed to decline request.'],
  ])('shows %s as the error and does not reload', async (_l, err, shown) => {
    twoRequests();
    const tree = await render();
    unwrapRejects(err);
    await pressText(tree.root, 'Decline');
    await pressAlertButton('Decline');
    expect(lastAlert()).toEqual(['Error', shown]);
    expect(mockGetDocs).toHaveBeenCalledTimes(4);
  });

  it('disables that card while declining and restores it after success', async () => {
    twoRequests();
    const tree = await render();
    const pending = deferred();
    unwrapWith(pending.promise);
    await pressText(tree.root, 'Decline', 1);
    await pressAlertButton('Decline');
    expect(pressableOf(textNodes(tree.root, 'Decline')[1]).props.disabled).toBe(
      true,
    );
    expect(pressableOf(textNodes(tree.root, 'Decline')[0]).props.disabled).toBe(
      false,
    );
    await act(async () => {
      pending.resolve(undefined);
      await flush();
    });
    expect(pressableOf(textNodes(tree.root, 'Decline')[1]).props.disabled).toBe(
      false,
    );
    expect(texts(tree.root)).not.toContain(ME);
  });
});
