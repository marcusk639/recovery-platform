import {
  TreasuryModel,
  alertSpy,
  hasText,
  icons,
  mockNavigate,
  mockRouteParams,
  mockSelectGroupById,
  mockSelectIsTreasurer,
  mockUseTrialStatus,
  pressText,
  render,
  resetState,
  savedReport,
  setUp,
  texts,
} from '../../../__tests__/treasuryReportHarness';

// Characterization tests: who may open the report, and the subscription gate.
setUp();

const DENIED = 'Only treasurers and admins can generate treasury reports.';
const upgrade = ['SubscriptionUpgrade', {groupId: 'g1', groupName: 'Test Group'}];

describe('TreasuryReportScreen — role gating', () => {
  it('lets a group admin in and generates the report', async () => {
    const root = await render();
    expect(hasText(root, 'Access Denied')).toBe(false);
    expect(hasText(root, 'Summary')).toBe(true);
    expect(TreasuryModel.generateReport).toHaveBeenCalledTimes(1);
  });

  it('lets a treasurer listed on the group in', async () => {
    resetState({
      group: {id: 'g1', admins: ['other'], treasurers: ['user1']},
    });
    const root = await render();
    expect(hasText(root, 'Access Denied')).toBe(false);
    expect(TreasuryModel.generateReport).toHaveBeenCalledTimes(1);
  });

  it('lets the holder of the Treasurer position in', async () => {
    resetState({
      group: {id: 'g1', admins: ['other'], treasurers: []},
      isTreasurerFromPosition: true,
    });
    const root = await render();
    expect(hasText(root, 'Access Denied')).toBe(false);
    expect(hasText(root, 'Summary')).toBe(true);
  });

  it('denies a plain member: lock, title, text and a permission alert', async () => {
    resetState({group: {id: 'g1', admins: ['other'], treasurers: ['x']}});
    const root = await render();
    expect(texts(root)).toEqual(['Access Denied', DENIED]);
    expect(icons(root, 'lock')).toHaveLength(1);
    expect(icons(root, 'lock')[0].props).toMatchObject({
      size: 48,
      color: '#9E9E9E',
    });
    // The initial effect still runs and generateReport refuses.
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'You do not have permission to generate reports'],
    ]);
    expect(TreasuryModel.generateReport).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('denies when the group is not loaded', async () => {
    resetState({group: undefined});
    const root = await render();
    expect(hasText(root, 'Access Denied')).toBe(true);
  });

  it('denies when the group has no treasurers field and user is not admin', async () => {
    resetState({group: {id: 'g1', admins: ['other']}});
    const root = await render();
    expect(hasText(root, 'Access Denied')).toBe(true);
  });

  it('denies a signed-out user, looking up position with an empty uid', async () => {
    resetState({currentUser: null});
    const root = await render();
    expect(hasText(root, 'Access Denied')).toBe(true);
    expect(mockSelectIsTreasurer).toHaveBeenCalledWith({}, 'g1', '');
  });

  it('reads the group, the position and the trial for the route group', async () => {
    mockRouteParams.groupId = 'g7';
    await render();
    expect(mockSelectGroupById).toHaveBeenCalledWith({}, 'g7');
    expect(mockSelectIsTreasurer).toHaveBeenCalledWith({}, 'g7', 'user1');
    expect(mockUseTrialStatus).toHaveBeenCalledWith('g7');
  });

  it('still loads a saved report for a denied user but shows Access Denied', async () => {
    resetState({group: {id: 'g1', admins: ['other'], treasurers: []}});
    mockRouteParams.savedReportId = 'saved-1';
    const saved = savedReport();
    (TreasuryModel.getSavedReports as jest.Mock).mockResolvedValue([saved]);
    const root = await render();
    expect(TreasuryModel.getSavedReports).toHaveBeenCalledWith('g1');
    expect(texts(root)).toEqual(['Access Denied', DENIED]);
    expect(alertSpy()).not.toHaveBeenCalled();
  });
});

describe('TreasuryReportScreen — subscription gate', () => {
  it.each([
    ['active', {isInTrial: false, isActive: true, isExpired: false}],
    ['in trial', {isInTrial: true, isActive: false, isExpired: false}],
    ['expired but active', {isInTrial: true, isActive: true, isExpired: true}],
  ])('generates when %s', async (_label, trial) => {
    resetState({trial});
    await render();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(TreasuryModel.generateReport).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['trial expired', {isInTrial: true, isActive: false, isExpired: true}],
    ['no subscription', {isInTrial: false, isActive: false, isExpired: false}],
    [
      'expired, not in trial',
      {isInTrial: false, isActive: false, isExpired: true},
    ],
  ])('sends to SubscriptionUpgrade when %s', async (_label, trial) => {
    resetState({trial});
    const root = await render();
    expect(mockNavigate.mock.calls).toEqual([upgrade]);
    expect(TreasuryModel.generateReport).not.toHaveBeenCalled();
    expect(hasText(root, 'Generate Report')).toBe(true);
  });

  it('passes the route group name to SubscriptionUpgrade', async () => {
    resetState({trial: {isInTrial: false, isActive: false, isExpired: false}});
    Object.assign(mockRouteParams, {groupId: 'g2', groupName: 'Other Group'});
    await render();
    expect(mockNavigate.mock.calls).toEqual([
      ['SubscriptionUpgrade', {groupId: 'g2', groupName: 'Other Group'}],
    ]);
  });

  it('Generate Report sends to SubscriptionUpgrade again when inactive', async () => {
    resetState({trial: {isInTrial: false, isActive: false, isExpired: false}});
    const root = await render();
    await pressText(root, 'Generate Report');
    expect(mockNavigate.mock.calls).toEqual([upgrade, upgrade]);
    expect(TreasuryModel.generateReport).not.toHaveBeenCalled();
  });

  it('does not fetch a saved report when inactive', async () => {
    resetState({trial: {isInTrial: false, isActive: false, isExpired: false}});
    mockRouteParams.savedReportId = 'saved-1';
    await render();
    expect(mockNavigate.mock.calls).toEqual([upgrade]);
    expect(TreasuryModel.getSavedReports).not.toHaveBeenCalled();
  });

  it('a denied user with no subscription is sent to upgrade without an alert', async () => {
    resetState({
      group: {id: 'g1', admins: ['other'], treasurers: []},
      trial: {isInTrial: false, isActive: false, isExpired: false},
    });
    const root = await render();
    expect(mockNavigate.mock.calls).toEqual([upgrade]);
    expect(alertSpy()).not.toHaveBeenCalled();
    expect(hasText(root, 'Access Denied')).toBe(true);
  });
});
