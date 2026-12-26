/**
 * HandoffConfirmationScreen: data loading and the loading / not-found /
 * not-accepted states.
 */
import {
  cancelHandoff,
  completeHandoff,
  fetchHandoffById,
  fetchTreasuryStats,
  icons,
  mockDispatch,
  mockGoBack,
  mockPopTo,
  mockRouteParams,
  mockState,
  pressText,
  render,
  rerender,
  setHandoff,
  setUp,
  spinners,
  texts,
} from '../../../__tests__/handoffConfirmationHarness';

setUp();

describe('loading data', () => {
  it('fetches the handoff and the treasury stats once on mount', async () => {
    await render();

    expect(fetchHandoffById).toHaveBeenCalledTimes(1);
    expect(fetchHandoffById).toHaveBeenCalledWith({
      groupId: 'g1',
      handoffId: 'h1',
    });
    expect(fetchTreasuryStats).toHaveBeenCalledTimes(1);
    expect(fetchTreasuryStats).toHaveBeenCalledWith('g1');
    expect(mockDispatch.mock.calls.map(c => c[0])).toEqual([
      {type: 'handoff/fetch', arg: {groupId: 'g1', handoffId: 'h1'}},
      {type: 'treasury/fetch', id: 'g1'},
    ]);
    expect(completeHandoff).not.toHaveBeenCalled();
    expect(cancelHandoff).not.toHaveBeenCalled();
  });

  it('does not refetch on a re-render with the same params', async () => {
    const tree = await render();
    await rerender(tree);

    expect(mockDispatch).toHaveBeenCalledTimes(2);
  });

  it('refetches both when the handoff id param changes', async () => {
    const tree = await render();
    mockRouteParams.handoffId = 'h2';
    mockState.handoffs.h2 = mockState.handoffs.h1;
    await rerender(tree);

    expect(fetchHandoffById).toHaveBeenLastCalledWith({
      groupId: 'g1',
      handoffId: 'h2',
    });
    expect(fetchTreasuryStats).toHaveBeenCalledTimes(2);
  });

  it('shows the loading state while loading with no handoff yet', async () => {
    mockState.status = 'loading';
    mockState.handoffs = {};
    const tree = await render();

    expect(texts(tree.root)).toEqual(['Loading handoff details...']);
    const [spinner] = spinners(tree.root);
    expect(spinner.props.size).toBe('large');
    expect(spinner.props.color).toBe('#1976D2');
  });

  it('shows the handoff, not the spinner, while loading with a cached handoff', async () => {
    mockState.status = 'loading';
    const tree = await render();

    expect(texts(tree.root)).toContain('Ready to Complete');
    expect(texts(tree.root)).not.toContain('Loading handoff details...');
  });

  it('reads the handoff by the route handoff id', async () => {
    mockState.handoffs = {other: mockState.handoffs.h1};
    const tree = await render();

    expect(texts(tree.root)).toContain('Handoff Not Found');
  });
});

describe('handoff not found', () => {
  it.each(['idle', 'succeeded', 'failed'])(
    'shows Not Found when status is %s and there is no handoff',
    async status => {
      mockState.status = status;
      mockState.handoffs = {};
      const tree = await render();

      expect(texts(tree.root)).toEqual([
        'Handoff Not Found',
        'This handoff request could not be found.',
        'Go Back',
      ]);
      expect(icons(tree.root)).toEqual([
        {name: 'alert-circle', size: 48, color: '#F44336'},
      ]);
    },
  );

  it('Go Back goes back', async () => {
    mockState.handoffs = {};
    const tree = await render();
    await pressText(tree.root, 'Go Back');

    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockPopTo).not.toHaveBeenCalled();
  });
});

describe('handoff not yet accepted or already closed', () => {
  it('pending: awaiting acceptance, naming the new treasurer', async () => {
    setHandoff({status: 'pending'});
    const tree = await render();

    expect(texts(tree.root)).toEqual([
      'Awaiting Acceptance',
      'Bailey Sample has not yet accepted the handoff request.',
      'Go Back',
    ]);
    expect(icons(tree.root)).toEqual([
      {name: 'clock-outline', size: 48, color: '#FF9800'},
    ]);
  });

  it.each([
    [
      'completed',
      'Handoff Already Complete',
      'check-circle',
      '#4CAF50',
      'This handoff has already been completed.',
    ],
    [
      'rejected',
      'Handoff Declined',
      'close-circle',
      '#9E9E9E',
      'This handoff has already been rejected.',
    ],
    [
      'cancelled',
      'Handoff Cancelled',
      'close-circle',
      '#9E9E9E',
      'This handoff has already been cancelled.',
    ],
    [
      'expired',
      'Handoff Cancelled',
      'close-circle',
      '#9E9E9E',
      'This handoff has already been expired.',
    ],
  ])('%s: shows "%s"', async (status, title, icon, color, body) => {
    setHandoff({status});
    const tree = await render();

    expect(texts(tree.root)).toEqual([title, body, 'Go Back']);
    expect(icons(tree.root)).toEqual([{name: icon, size: 48, color}]);
  });

  it('shows no Complete or Cancel action unless accepted', async () => {
    setHandoff({status: 'pending'});
    const tree = await render();

    expect(texts(tree.root)).not.toContain('Complete Handoff');
    expect(texts(tree.root)).not.toContain('Cancel');
  });

  it('Go Back goes back', async () => {
    setHandoff({status: 'completed'});
    const tree = await render();
    await pressText(tree.root, 'Go Back');

    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('switches to the closed view when the stored handoff changes status', async () => {
    const tree = await render();
    expect(texts(tree.root)).toContain('Ready to Complete');

    setHandoff({status: 'completed'});
    await rerender(tree);

    expect(texts(tree.root)).toEqual([
      'Handoff Already Complete',
      'This handoff has already been completed.',
      'Go Back',
    ]);
  });
});
