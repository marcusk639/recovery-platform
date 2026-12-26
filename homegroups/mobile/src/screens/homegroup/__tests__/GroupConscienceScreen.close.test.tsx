/**
 * GroupConscienceScreen: an admin closing a vote. A confirmation alert comes
 * first; confirming calls closeConscienceVote, reloads and confirms success.
 */
import {
  alertCalls,
  alertMock,
  asAdmin,
  callableLookups,
  calls,
  lastAlert,
  mockCallable,
  mockFunctions,
  mockGetDocs,
  mockLoggerError,
  mockState,
  openVote,
  pressAlertButton,
  render,
  setUp,
  snapshotOf,
} from '../../../__tests__/groupConscienceHarness';
import {has, pressID} from '../../../__tests__/groupConscienceQueries';

setUp();

beforeEach(() =>
  asAdmin({
    votes: [openVote(), openVote({id: 'v2', title: 'Fixture proposal B'})],
  }),
);

describe('the confirmation', () => {
  it('asks before closing, naming the vote', async () => {
    const tree = await render();
    await pressID(tree.root, 'close-vote-v2');
    expect(alertCalls()).toHaveLength(1);
    const [title, message, buttons] = lastAlert();
    expect(title).toBe('Close Vote');
    expect(message).toBe(
      'Are you sure you want to close the vote "Fixture proposal B"? Results will be revealed to all members.',
    );
    expect(buttons.map((b: {text: string; style: string}) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Close Vote', 'destructive'],
    ]);
    expect(buttons[0].onPress).toBeUndefined();
    expect(calls()).toEqual([]);
  });

  it('does nothing on Cancel', async () => {
    const tree = await render();
    await pressID(tree.root, 'close-vote-v1');
    await pressAlertButton('Cancel');
    expect(calls()).toEqual([]);
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
    expect(alertCalls()).toHaveLength(1);
  });
});

describe('confirming', () => {
  it('calls closeConscienceVote with only the vote id', async () => {
    const tree = await render();
    await pressID(tree.root, 'close-vote-v2');
    await pressAlertButton('Close Vote');
    expect(callableLookups()).toEqual([[mockFunctions, 'closeConscienceVote']]);
    expect(calls()).toEqual([['closeConscienceVote', {voteId: 'v2'}]]);
  });

  it('reloads, then confirms success', async () => {
    const tree = await render();
    mockState.votes = [openVote()];
    await pressID(tree.root, 'close-vote-v2');
    await pressAlertButton('Close Vote');
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
    expect(has(tree.root, 'vote-v2')).toBe(false);
    expect(alertCalls()[1]).toEqual([
      'Success',
      'Vote closed and results sent to members.',
    ]);
    expect(alertCalls()).toHaveLength(2);
  });

  it('reloads before the success alert', async () => {
    const order: string[] = [];
    mockGetDocs.mockImplementation(async () => {
      order.push('reload');
      return snapshotOf(mockState.votes);
    });
    const tree = await render();
    alertMock().mockImplementation(
      (title: string) => order.push(title),
    );
    await pressID(tree.root, 'close-vote-v1');
    await pressAlertButton('Close Vote');
    expect(order).toEqual(['reload', 'Close Vote', 'reload', 'Success']);
  });
});

describe('close failures', () => {
  it("logs and alerts the server's message, with no success alert", async () => {
    const failure = new Error('Only admins can close votes.');
    mockCallable.mockRejectedValueOnce(failure);
    const tree = await render();
    await pressID(tree.root, 'close-vote-v1');
    await pressAlertButton('Close Vote');
    expect(mockLoggerError).toHaveBeenCalledWith('Error closing vote', failure);
    expect(alertCalls()[1]).toEqual(['Error', 'Only admins can close votes.']);
    expect(alertCalls()).toHaveLength(2);
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
    expect(has(tree.root, 'vote-v1')).toBe(true);
  });

  it.each([
    ['an error without a message', {}],
    ['an empty message', new Error('')],
  ])('falls back to a generic message for %s', async (_label, failure) => {
    mockCallable.mockRejectedValueOnce(failure);
    const tree = await render();
    await pressID(tree.root, 'close-vote-v1');
    await pressAlertButton('Close Vote');
    expect(alertCalls()[1]).toEqual(['Error', 'Failed to close vote.']);
  });

  it('still says success when only the reload fails', async () => {
    const tree = await render();
    mockGetDocs.mockRejectedValueOnce(new Error('unavailable'));
    await pressID(tree.root, 'close-vote-v1');
    await pressAlertButton('Close Vote');
    expect(alertCalls().map(c => c[0])).toEqual([
      'Close Vote',
      'Error',
      'Success',
    ]);
    expect(mockLoggerError).toHaveBeenCalledWith(
      'Error loading votes',
      expect.any(Error),
    );
  });

  it('leaves the close button usable after a failure', async () => {
    mockCallable.mockRejectedValueOnce(new Error('unavailable'));
    const tree = await render();
    await pressID(tree.root, 'close-vote-v1');
    await pressAlertButton('Close Vote');
    await pressID(tree.root, 'close-vote-v1');
    await pressAlertButton('Close Vote');
    expect(calls()).toEqual([
      ['closeConscienceVote', {voteId: 'v1'}],
      ['closeConscienceVote', {voteId: 'v1'}],
    ]);
  });
});
