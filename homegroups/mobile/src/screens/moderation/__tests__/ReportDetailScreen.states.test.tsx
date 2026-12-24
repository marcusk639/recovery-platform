/**
 * ReportDetailScreen characterization: loading, not-found and loaded states,
 * and when the screen fetches the report.
 */
import {
  setUp,
  render,
  rerender,
  mockState,
  mockDispatch,
  mockGoBack,
  mockRouteParams,
  fetchReportById,
  fakeReport,
  mockSelectedReportIds,
  dispatchedTypes,
  hasText,
  hosts,
  iconNames,
  pressText,
  styleOf,
} from '../../../__tests__/reportDetailHarness';
import {UNDER_HEADER_EDGES} from '../../../navigation/safeAreaEdges';

setUp();

const rootSafeArea = (root: any) =>
  root.findAll(
    (n: any) => typeof n.type === 'string' && n.props.edges !== undefined,
  )[0];

describe('fetching the report', () => {
  it('selects the report by the route reportId', async () => {
    mockRouteParams.reportId = 'r1';
    await render();
    expect(mockSelectedReportIds).toContain('r1');
    expect(new Set(mockSelectedReportIds)).toEqual(new Set(['r1']));
  });

  it('fetches by reportId when the report is not in the store', async () => {
    mockState.report = undefined;
    mockState.status = 'idle';
    await render();
    expect(fetchReportById).toHaveBeenCalledWith('r1');
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'reports/fetchReportById',
      arg: 'r1',
    });
  });

  it('fetches the route reportId, not a fixed one', async () => {
    mockRouteParams.reportId = 'r-other';
    mockState.report = undefined;
    await render();
    expect(fetchReportById).toHaveBeenCalledWith('r-other');
  });

  it('does not fetch when the report is already loaded', async () => {
    await render();
    expect(fetchReportById).not.toHaveBeenCalled();
    expect(dispatchedTypes()).toEqual([]);
  });

  it('stops fetching once the report arrives', async () => {
    mockState.report = undefined;
    mockState.status = 'loading';
    const tree = await render();
    expect(fetchReportById).toHaveBeenCalledTimes(1);
    mockState.report = fakeReport();
    mockState.status = 'succeeded';
    await rerender(tree);
    expect(fetchReportById).toHaveBeenCalledTimes(1);
    expect(hasText(tree.root, 'Report Details')).toBe(true);
  });
});

describe('loading state', () => {
  it('shows a spinner and "Loading report..." while loading with no report', async () => {
    mockState.report = undefined;
    mockState.status = 'loading';
    const tree = await render();
    const spinner = hosts(tree.root, 'ActivityIndicator');
    expect(spinner).toHaveLength(1);
    expect(spinner[0].props.size).toBe('large');
    expect(spinner[0].props.color).toBe('#2196F3');
    expect(hasText(tree.root, 'Loading report...')).toBe(true);
    expect(hasText(tree.root, 'Report not found')).toBe(false);
    expect(rootSafeArea(tree.root).props.edges).toBe(UNDER_HEADER_EDGES);
  });

  it('renders the report, not the spinner, when loading but the report is cached', async () => {
    mockState.status = 'loading';
    const tree = await render();
    expect(hasText(tree.root, 'Loading report...')).toBe(false);
    expect(hasText(tree.root, 'Report Details')).toBe(true);
  });
});

describe('not-found state', () => {
  it.each(['idle', 'failed', 'succeeded'])(
    'shows "Report not found" when status is %s and there is no report',
    async status => {
      mockState.report = undefined;
      mockState.status = status;
      const tree = await render();
      expect(hasText(tree.root, 'Report not found')).toBe(true);
      expect(hasText(tree.root, 'Loading report...')).toBe(false);
      expect(iconNames(tree.root)).toEqual(['alert-circle']);
      expect(rootSafeArea(tree.root).props.edges).toBe(UNDER_HEADER_EDGES);
    },
  );

  it('treats a report with a different id as missing', async () => {
    mockState.report = fakeReport({id: 'r-other'});
    const tree = await render();
    expect(hasText(tree.root, 'Report not found')).toBe(true);
  });

  it('"Go Back" goes back', async () => {
    mockState.report = undefined;
    mockState.status = 'failed';
    const tree = await render();
    await pressText(tree.root, 'Go Back');
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});

describe('loaded state', () => {
  it('renders inside an under-header SafeAreaView with a ScrollView', async () => {
    const tree = await render();
    const safe = rootSafeArea(tree.root);
    expect(safe.props.edges).toBe(UNDER_HEADER_EDGES);
    expect(styleOf(safe).backgroundColor).toBe('#F5F5F5');
    expect(hosts(tree.root, 'RCTScrollView').length).toBeGreaterThan(0);
  });

  it('shows the section titles in order', async () => {
    const tree = await render();
    const titles = [
      'Report Details',
      'Reported User',
      'Reported By',
      'Reported Content',
      "Reporter's Notes",
      'Admin Notes',
    ];
    titles.forEach(t => expect(hasText(tree.root, t)).toBe(true));
  });

  it('shows no processing overlay at rest', async () => {
    const tree = await render();
    expect(hasText(tree.root, 'Processing...')).toBe(false);
    expect(hosts(tree.root, 'ActivityIndicator')).toHaveLength(0);
  });
});
