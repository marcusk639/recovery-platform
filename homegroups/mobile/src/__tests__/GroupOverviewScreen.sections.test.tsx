import {Alert} from 'react-native';
import {
  act,
  byTestID,
  has,
  mockDispatch,
  mockNavigate,
  render,
  resetState,
  setUp,
  texts,
} from './groupOverviewHarness';

// Characterization tests: pin the donation gate, the upcoming-meetings list
// and the loading states, so the screen can be split without drift.
setUp();

describe('GroupOverviewScreen — donations', () => {
  it('disables the Donate tile when no donation method is set up', async () => {
    const root = await render();
    const tile = byTestID(root, 'group-overview-donation-tile')[0];
    expect(tile.props.disabled).toBe(true);
    expect(texts(root)).toContain('Not available');
  });

  it('enables the Donate tile and lists badges when a payment link exists', async () => {
    resetState({
      group: {id: 'g1', admins: ['user1'], paymentLinks: {venmo: '@g'}},
    });
    const root = await render();
    const tile = byTestID(root, 'group-overview-donation-tile')[0];
    expect(tile.props.disabled).toBe(false);
    expect(texts(root)).toEqual(
      expect.arrayContaining(['Donations Enabled', 'Venmo']),
    );
    expect(texts(root)).not.toContain('PayPal');
  });

  it('enables the Donate tile when only a Stripe account exists', async () => {
    resetState({group: {id: 'g1', admins: [], stripeConnectAccountId: 'a'}});
    const root = await render();
    const tile = byTestID(root, 'group-overview-donation-tile')[0];
    expect(tile.props.disabled).toBe(false);
  });
});

describe('GroupOverviewScreen — upcoming meetings', () => {
  const inst = (id: string, day: number, isCancelled = false) => ({
    instanceId: id,
    name: id,
    scheduledAt: new Date(2026, 0, day, 19),
    isCancelled,
  });

  it('lists the next three non-cancelled instances in date order', async () => {
    resetState({
      instanceIds: ['d', 'a', 'x', 'c', 'b'],
      instances: {
        a: inst('a', 1),
        b: inst('b', 2),
        x: inst('x', 3, true),
        c: inst('c', 4),
        d: inst('d', 5),
      },
    });
    const root = await render();
    const ids = root
      .findAll(n => /^group-overview-instance-/.test(n.props.testID ?? ''))
      .map(n => n.props.testID)
      .filter((id, i, all) => all.indexOf(id) === i);
    expect(ids).toEqual([
      'group-overview-instance-a',
      'group-overview-instance-b',
      'group-overview-instance-c',
    ]);
  });

  it('lets only an admin open an instance for editing', async () => {
    resetState({instanceIds: ['a'], instances: {a: inst('a', 1)}});
    let root = await render();
    const memberRow = byTestID(root, 'group-overview-instance-a')[0];
    expect(memberRow.props.disabled).toBe(true);

    resetState({
      group: {id: 'g1', admins: ['user1']},
      instanceIds: ['a'],
      instances: {a: inst('a', 1)},
    });
    root = await render();
    act(() => byTestID(root, 'group-overview-instance-a')[0].props.onPress());
    expect(mockNavigate).toHaveBeenCalledWith('EditMeetingInstance', {
      groupId: 'g1',
      groupName: 'Test Group',
      instanceId: 'a',
    });
  });

  it('shows the empty state when there are no instances', async () => {
    const root = await render();
    expect(has(root, 'group-overview-no-meetings')).toBe(true);
  });
});

describe('GroupOverviewScreen — loading', () => {
  it('shows "Group not found" once loading ends without a group', async () => {
    resetState({group: undefined});
    const root = await render();
    expect(texts(root)).toContain('Group not found');
  });

  it('alerts when loading fails with a real error', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockDispatch.mockReturnValue({
      unwrap: () => Promise.reject(new Error('boom')),
    });
    await render();
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to load group data. Please try again later.',
    );
  });

  it('stays silent when the fetch is skipped as already cached', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const skipped = Object.assign(new Error('skip'), {name: 'ConditionError'});
    mockDispatch.mockReturnValue({unwrap: () => Promise.reject(skipped)});
    await render();
    expect(Alert.alert).not.toHaveBeenCalled();
  });
});

describe('GroupOverviewScreen — literature placeholder', () => {
  it('shows Literature as a disabled coming-soon tile', async () => {
    const root = await render();
    const tile = byTestID(root, 'group-overview-literature-tile')[0];
    expect(tile.props.disabled).toBe(true);
    expect(texts(tile)).toEqual(['📚', 'Literature', 'Coming soon']);
  });
});
