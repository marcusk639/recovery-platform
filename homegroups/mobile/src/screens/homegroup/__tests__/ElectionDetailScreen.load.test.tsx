/**
 * ElectionDetailScreen characterization: loading the election, the not-found
 * and error states, pull-to-refresh, and the header badge per status.
 */
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {
  alerts,
  baseElection,
  failNext,
  flush,
  getOpLog,
  holdLoads,
  lastOptions,
  logger,
  mockRouteParams,
  mockSetOptions,
  READ,
  renderScreen,
  resetHarness,
  seedDoc,
  mockSelectorArgs,
} from '../../../__tests__/electionDetailHarness';
import {
  byTestID,
  flat,
  hasText,
  renderElement,
  spinners,
  texts,
} from '../../../__tests__/electionDetailQueries';

beforeEach(() => resetHarness());
afterEach(() => jest.restoreAllMocks());

const refreshControl = (tree: renderer.ReactTestRenderer) =>
  tree.root.findByType(
    require('react-native').RefreshControl as React.ComponentType<any>,
  );

/** Renders the header badge the screen handed to setOptions. */
const headerBadge = () => {
  const badge = renderElement(lastOptions().headerRight());
  const view = badge.root.findAll(n => n.type === 'View')[0];
  return {label: texts(badge.root)[0], color: flat(view).backgroundColor};
};

describe('loading', () => {
  it('shows only a large blue spinner until the election arrives', async () => {
    const gate = holdLoads();
    seedDoc('group_elections/e1', baseElection());
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        React.createElement(
          require('../ElectionDetailScreen').default as React.FC,
        ),
      );
      await flush();
    });

    const [spinner] = spinners(tree!.root);
    expect(spinner.props.size).toBe('large');
    expect(spinner.props.color).toBe('#2196F3');
    expect(texts(tree!.root)).toEqual([]);
    expect(byTestID(tree!.root, 'election-detail-screen')).toHaveLength(0);

    await gate.release();
    expect(spinners(tree!.root)).toHaveLength(0);
    expect(byTestID(tree!.root, 'election-detail-screen')).toHaveLength(1);
  });

  it('reads group_elections/{electionId} from the route', async () => {
    Object.assign(mockRouteParams, {electionId: 'e9'});
    seedDoc('group_elections/e9', baseElection());
    const tree = await renderScreen(null);

    expect(getOpLog()).toEqual([{op: 'get', path: 'group_elections/e9'}]);
    expect(hasText(tree.root, 'Nominees (2)')).toBe(true);
  });

  it('selects the group named by the route groupId', async () => {
    Object.assign(mockRouteParams, {groupId: 'g7'});
    await renderScreen();

    expect(mockSelectorArgs[0][1]).toBe('g7');
  });

  it('shows "Election not found." when the document does not exist', async () => {
    const tree = await renderScreen(null);

    expect(texts(tree.root)).toEqual(['Election not found.']);
    expect(alerts()).toEqual([]);
    expect(mockSetOptions).not.toHaveBeenCalled();
  });

  it('alerts and shows not-found when the read fails', async () => {
    const boom = new Error('offline');
    failNext('get', boom);
    const tree = await renderScreen();

    expect(alerts()).toEqual([['Error', 'Failed to load election details.']]);
    expect(logger.error).toHaveBeenCalledWith('Error loading election', boom);
    expect(texts(tree.root)).toEqual(['Election not found.']);
  });
});

describe('pull to refresh', () => {
  it('re-reads the election and shows the new data', async () => {
    const tree = await renderScreen();
    seedDoc(
      'group_elections/e1',
      baseElection({nominees: [{userId: 'n-z', displayName: 'Nominee Z'}]}),
    );

    await act(async () => {
      refreshControl(tree).props.onRefresh();
      await flush();
    });

    expect(getOpLog()).toEqual([READ, READ]);
    expect(hasText(tree.root, 'Nominees (1)')).toBe(true);
    expect(hasText(tree.root, 'Nominee Z')).toBe(true);
  });

  it('is refreshing while the re-read is in flight, then not', async () => {
    const tree = await renderScreen();
    expect(refreshControl(tree).props.refreshing).toBe(false);

    const gate = holdLoads();
    await act(async () => {
      refreshControl(tree).props.onRefresh();
      await flush();
    });
    expect(refreshControl(tree).props.refreshing).toBe(true);
    // The content stays on screen while refreshing (no full-screen spinner).
    expect(hasText(tree.root, 'Nominees (2)')).toBe(true);

    await gate.release();
    expect(refreshControl(tree).props.refreshing).toBe(false);
  });

  it('keeps the old election on screen when it was deleted meanwhile', async () => {
    const tree = await renderScreen();
    require('../../../../__mocks__/firebase-modular/log').state.docs.delete(
      'group_elections/e1',
    );

    await act(async () => {
      refreshControl(tree).props.onRefresh();
      await flush();
    });

    expect(hasText(tree.root, 'Nominees (2)')).toBe(true);
    expect(hasText(tree.root, 'Election not found.')).toBe(false);
  });

  it('alerts on a failed refresh and keeps the old election', async () => {
    const tree = await renderScreen();
    failNext('get', new Error('offline'));

    await act(async () => {
      refreshControl(tree).props.onRefresh();
      await flush();
    });

    expect(alerts()).toEqual([['Error', 'Failed to load election details.']]);
    expect(hasText(tree.root, 'Nominees (2)')).toBe(true);
    expect(refreshControl(tree).props.refreshing).toBe(false);
  });
});

describe('header', () => {
  it('titles the screen with the position name', async () => {
    await renderScreen(baseElection({positionName: 'Treasurer'}));

    expect(lastOptions().title).toBe('Election: Treasurer');
  });

  it.each([
    ['nominations_open', 'NOMINATIONS', '#2196F3'],
    ['voting_open', 'VOTING', '#4CAF50'],
    ['closed', 'CLOSED', '#9E9E9E'],
    ['something_else', 'CLOSED', '#9E9E9E'],
  ])('badges %s as %s in %s', async (status, label, color) => {
    await renderScreen(baseElection({status}));

    expect(headerBadge()).toEqual({label, color});
  });

  it('styles the badge as a small bold white pill', async () => {
    await renderScreen();
    const badge = renderElement(lastOptions().headerRight());
    const [view] = badge.root.findAll(n => n.type === 'View');
    const [text] = badge.root.findAll(n => n.type === 'Text');

    expect(flat(view)).toMatchObject({
      marginRight: 12,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 4,
    });
    expect(flat(text)).toEqual({color: '#FFF', fontSize: 11, fontWeight: '700'});
  });

  it('updates the header after a reload changes the status', async () => {
    const tree = await renderScreen();
    seedDoc('group_elections/e1', baseElection({status: 'voting_open'}));

    await act(async () => {
      refreshControl(tree).props.onRefresh();
      await flush();
    });

    expect(headerBadge().label).toBe('VOTING');
  });
});

describe('other states', () => {
  it('renders only the spacer when closed without a result', async () => {
    const tree = await renderScreen(baseElection({status: 'closed'}));

    expect(texts(tree.root)).toEqual([]);
    const screen = byTestID(tree.root, 'election-detail-screen')[0];
    expect(screen).toBeDefined();
  });

  it('does not show any nominations, close or deadline dates', async () => {
    const {Timestamp} = require('../../../../__mocks__/firebase-modular/log');
    const tree = await renderScreen(
      baseElection({
        nominationsOpenAt: Timestamp.fromMillis(Date.UTC(2031, 0, 1, 23, 30)),
        nominationsCloseAt: Timestamp.fromMillis(Date.UTC(2031, 0, 2, 0, 30)),
      }),
    );

    expect(texts(tree.root).join(' ')).not.toMatch(/2031|Jan|202\d/);
  });

  it('uses the grey page background and ends with a 32pt spacer', async () => {
    const tree = await renderScreen();
    const screen = byTestID(tree.root, 'election-detail-screen')[0];

    expect(flat(screen)).toMatchObject({flex: 1, backgroundColor: '#F5F5F5'});
    const views = tree.root.findAll(n => n.type === 'View');
    expect(flat(views[views.length - 1])).toEqual({height: 32});
  });
});
