/**
 * GroupConscienceScreen: casting (or changing) a vote through the
 * castConscienceVote callable, then reloading to show the stored choice.
 */
import {
  act,
  alertCalls,
  callableLookups,
  calls,
  deferred,
  flush,
  mockCallable,
  mockFunctions,
  mockGetDocs,
  mockLoggerError,
  mockState,
  openVote,
  render,
  setUp,
} from '../../../__tests__/groupConscienceHarness';
import {
  isDisabled,
  one,
  pressID,
  startPressID,
  textsIn,
} from '../../../__tests__/groupConscienceQueries';

setUp();

const spinners = (node: ReturnType<typeof one>) =>
  node.findAll(n => n.type === 'ActivityIndicator');

describe('casting a vote', () => {
  beforeEach(() => {
    mockState.votes = [openVote(), openVote({id: 'v2'})];
  });

  it('calls castConscienceVote with the vote and option', async () => {
    const tree = await render();
    await pressID(tree.root, 'option-v1-No');
    expect(callableLookups()).toEqual([[mockFunctions, 'castConscienceVote']]);
    expect(calls()).toEqual([
      ['castConscienceVote', {voteId: 'v1', option: 'No'}],
    ]);
  });

  it('casts on the vote whose option was pressed', async () => {
    const tree = await render();
    await pressID(tree.root, 'option-v2-Abstain');
    expect(calls()).toEqual([
      ['castConscienceVote', {voteId: 'v2', option: 'Abstain'}],
    ]);
  });

  it('reloads the votes after a successful cast', async () => {
    const tree = await render();
    mockState.votes = [openVote({votes: {'user-1': 'No'}})];
    await pressID(tree.root, 'option-v1-No');
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
    expect(textsIn(tree.root, 'vote-v1')).toContain(
      'Your vote: No (tap another option to change)',
    );
    expect(alertCalls()).toEqual([]);
  });

  it('lets a member change their vote by pressing another option', async () => {
    mockState.votes = [openVote({votes: {'user-1': 'Yes'}})];
    const tree = await render();
    await pressID(tree.root, 'option-v1-No');
    expect(calls()).toEqual([
      ['castConscienceVote', {voteId: 'v1', option: 'No'}],
    ]);
  });

  it('re-sends the same choice if it is pressed again', async () => {
    mockState.votes = [openVote({votes: {'user-1': 'Yes'}})];
    const tree = await render();
    await pressID(tree.root, 'option-v1-Yes');
    expect(calls()).toHaveLength(1);
  });
});

describe('while a cast is in flight', () => {
  beforeEach(() => {
    mockState.votes = [
      openVote({votes: {'user-1': 'Yes'}}),
      openVote({id: 'v2', votes: {'user-1': 'Yes'}}),
    ];
  });

  it("disables only that vote's options and spins on the stored choice", async () => {
    const tree = await render();
    const pending = deferred();
    mockCallable.mockReturnValueOnce(pending.promise);
    const press = startPressID(tree.root, 'option-v1-No');

    expect(isDisabled(tree.root, 'option-v1-Yes')).toBe(true);
    expect(isDisabled(tree.root, 'option-v1-No')).toBe(true);
    expect(isDisabled(tree.root, 'option-v1-Abstain')).toBe(true);
    expect(isDisabled(tree.root, 'option-v2-Yes')).toBe(false);
    expect(spinners(one(tree.root, 'option-v1-Yes'))).toHaveLength(1);
    expect(spinners(one(tree.root, 'option-v1-No'))).toHaveLength(0);
    expect(spinners(one(tree.root, 'vote-v2'))).toHaveLength(0);

    await act(async () => {
      pending.resolve({data: {}});
      await press;
      await flush();
    });
    expect(isDisabled(tree.root, 'option-v1-No')).toBe(false);
    expect(spinners(one(tree.root, 'vote-v1'))).toHaveLength(0);
  });

  it('shows no spinner for a first vote (nothing stored yet)', async () => {
    mockState.votes = [openVote()];
    const tree = await render();
    const pending = deferred();
    mockCallable.mockReturnValueOnce(pending.promise);
    const press = startPressID(tree.root, 'option-v1-No');
    expect(isDisabled(tree.root, 'option-v1-No')).toBe(true);
    expect(spinners(one(tree.root, 'vote-v1'))).toHaveLength(0);
    await act(async () => {
      pending.resolve({data: {}});
      await press;
      await flush();
    });
  });

  it('keeps the options disabled until the reload settles', async () => {
    const tree = await render();
    const reload = deferred();
    mockGetDocs.mockReturnValueOnce(reload.promise);
    const press = startPressID(tree.root, 'option-v1-No');
    await act(async () => {
      await flush();
    });
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
    expect(isDisabled(tree.root, 'option-v1-No')).toBe(true);
    await act(async () => {
      reload.resolve({docs: []});
      await press;
      await flush();
    });
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });
});

describe('cast failures', () => {
  beforeEach(() => {
    mockState.votes = [openVote()];
  });

  it('refuses a signed-out member without calling the server', async () => {
    mockState.currentUser = null;
    const tree = await render();
    await pressID(tree.root, 'option-v1-Yes');
    expect(alertCalls()).toEqual([
      ['Error', 'You must be signed in to vote.'],
    ]);
    expect(callableLookups()).toEqual([]);
    expect(calls()).toEqual([]);
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
    expect(isDisabled(tree.root, 'option-v1-Yes')).toBe(false);
  });

  it("logs and alerts the server's message, without reloading", async () => {
    const failure = new Error('This vote is closed.');
    mockCallable.mockRejectedValueOnce(failure);
    const tree = await render();
    await pressID(tree.root, 'option-v1-Yes');
    expect(mockLoggerError).toHaveBeenCalledWith('Error casting vote', failure);
    expect(alertCalls()).toEqual([['Error', 'This vote is closed.']]);
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
    expect(isDisabled(tree.root, 'option-v1-Yes')).toBe(false);
  });

  it.each([
    ['an error without a message', {}],
    ['an empty message', new Error('')],
  ])('falls back to a generic message for %s', async (_label, failure) => {
    mockCallable.mockRejectedValueOnce(failure);
    const tree = await render();
    await pressID(tree.root, 'option-v1-No');
    expect(alertCalls()).toEqual([['Error', 'Failed to cast vote.']]);
  });

  it('re-enables the options after a failure so the member can retry', async () => {
    mockCallable.mockRejectedValueOnce(new Error('unavailable'));
    const tree = await render();
    await pressID(tree.root, 'option-v1-No');
    await pressID(tree.root, 'option-v1-No');
    expect(calls()).toHaveLength(2);
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });
});
