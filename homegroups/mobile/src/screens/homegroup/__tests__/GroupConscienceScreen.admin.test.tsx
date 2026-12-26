/**
 * GroupConscienceScreen: who may start or close a vote. Only a group admin
 * gets the header "+" button, the "Start New Vote" button and the close
 * button on each open vote; both create entry points navigate with the
 * route's group.
 */
import renderer from 'react-test-renderer';
import {
  act,
  asAdmin,
  closedVote,
  mockNavigate,
  mockRouteParams,
  mockSelectGroupById,
  mockSetOptions,
  mockState,
  mockStoreState,
  openVote,
  render,
  rerender,
  resetState,
  setUp,
} from '../../../__tests__/groupConscienceHarness';
import {
  has,
  iconNames,
  one,
  pressID,
  textsIn,
} from '../../../__tests__/groupConscienceQueries';

setUp();

const headerRight = () => {
  const options = mockSetOptions.mock.calls[0][0];
  let header!: renderer.ReactTestRenderer;
  act(() => {
    header = renderer.create(options.headerRight());
  });
  return header;
};

describe('group lookup', () => {
  it('selects the group by the route groupId', async () => {
    mockRouteParams.groupId = 'g-route';
    await render();
    expect(mockSelectGroupById).toHaveBeenCalledWith(mockStoreState, 'g-route');
  });
});

describe('as an admin', () => {
  beforeEach(() =>
    asAdmin({votes: [openVote(), openVote({id: 'v2'}), closedVote()]}),
  );

  it('sets a header "+" button once', async () => {
    const tree = await render();
    await rerender(tree);
    expect(mockSetOptions).toHaveBeenCalledTimes(1);
    expect(Object.keys(mockSetOptions.mock.calls[0][0])).toEqual([
      'headerRight',
    ]);
    const header = headerRight();
    expect(has(header.root, 'new-vote-header-button')).toBe(true);
    expect(iconNames(header.root)).toEqual(['plus']);
    act(() => header.unmount());
  });

  it('header "+" opens CreateConscienceVote for this group', async () => {
    mockRouteParams.groupName = 'Fixture Group Renamed';
    await render();
    const header = headerRight();
    await pressID(header.root, 'new-vote-header-button');
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('CreateConscienceVote', {
      groupId: 'g1',
      groupName: 'Fixture Group Renamed',
    });
    act(() => header.unmount());
  });

  it('"Start New Vote" opens CreateConscienceVote for this group', async () => {
    mockRouteParams.groupId = 'g1';
    const tree = await render();
    expect(textsIn(tree.root, 'new-vote-button')).toEqual(['Start New Vote']);
    await pressID(tree.root, 'new-vote-button');
    expect(mockNavigate).toHaveBeenCalledWith('CreateConscienceVote', {
      groupId: 'g1',
      groupName: 'Fixture Group',
    });
  });

  it('shows "Start New Vote" with no active votes too', async () => {
    mockState.votes = [];
    const tree = await render();
    expect(has(tree.root, 'conscience-votes-empty')).toBe(true);
    expect(has(tree.root, 'new-vote-button')).toBe(true);
  });

  it('shows a close button on every open vote, none on closed', async () => {
    const tree = await render();
    expect(textsIn(tree.root, 'close-vote-v1')).toEqual([
      'Close & Reveal Results',
    ]);
    expect(has(tree.root, 'close-vote-v2')).toBe(true);
    expect(has(tree.root, 'close-vote-c1')).toBe(false);
    expect(iconNames(one(tree.root, 'close-vote-v1'))).toEqual(['lock']);
  });
});

describe('as a member who is not an admin', () => {
  beforeEach(() => resetState({votes: [openVote(), closedVote()]}));

  it('sets no header button', async () => {
    await render();
    expect(mockSetOptions).not.toHaveBeenCalled();
  });

  it('has no "Start New Vote" and no close buttons', async () => {
    const tree = await render();
    expect(has(tree.root, 'new-vote-button')).toBe(false);
    expect(has(tree.root, 'close-vote-v1')).toBe(false);
    expect(has(tree.root, 'vote-v1')).toBe(true);
    expect(has(tree.root, 'option-v1-Yes')).toBe(true);
  });

  it('still sees past results', async () => {
    const tree = await render();
    expect(has(tree.root, 'vote-closed-c1')).toBe(true);
  });
});

describe('admin edge cases', () => {
  it('is not an admin when the group is not in the store', async () => {
    resetState({group: undefined, votes: [openVote()]});
    const tree = await render();
    expect(mockSetOptions).not.toHaveBeenCalled();
    expect(has(tree.root, 'new-vote-button')).toBe(false);
    expect(has(tree.root, 'close-vote-v1')).toBe(false);
  });

  it('is not an admin when the group has no admins list', async () => {
    resetState({group: {id: 'g1'}, votes: [openVote()]});
    const tree = await render();
    expect(has(tree.root, 'new-vote-button')).toBe(false);
  });

  it('is not an admin when signed out', async () => {
    asAdmin({currentUser: null, votes: [openVote()]});
    const tree = await render();
    expect(mockSetOptions).not.toHaveBeenCalled();
    expect(has(tree.root, 'new-vote-button')).toBe(false);
  });

  it('treats a signed-out user as admin if admins holds an empty uid', async () => {
    resetState({
      currentUser: null,
      group: {id: 'g1', admins: ['']},
      votes: [openVote()],
    });
    const tree = await render();
    expect(has(tree.root, 'new-vote-button')).toBe(true);
    expect(has(tree.root, 'close-vote-v1')).toBe(true);
  });

  it('sets the header button when the user becomes an admin', async () => {
    const tree = await render();
    expect(mockSetOptions).not.toHaveBeenCalled();
    mockState.group = {id: 'g1', admins: ['user-1']};
    await rerender(tree);
    expect(mockSetOptions).toHaveBeenCalledTimes(1);
    expect(has(tree.root, 'new-vote-button')).toBe(true);
  });

  it('does not clear the header button when admin rights go', async () => {
    asAdmin();
    const tree = await render();
    mockState.group = {id: 'g1', admins: ['someone-else']};
    await rerender(tree);
    expect(mockSetOptions).toHaveBeenCalledTimes(1);
    expect(has(tree.root, 'new-vote-button')).toBe(false);
  });
});
