import {
  asAdmin,
  asTreasurer,
  has,
  mockChildProps,
  mockNavigate,
  pressID,
  render,
  resetState,
  setUp,
} from './groupTreasuryHarness';

// Characterization tests: pin what each role sees on the treasury screen, so
// the screen can be split without drift.
setUp();

const MANAGE_IDS = [
  'treasury-add-transaction-button',
  'treasury-generate-report-button',
  'treasury-saved-reports-button',
  'treasury-manage-recurring-button',
  'treasury-year-end-summary-button',
  'edit-prudent-reserve-button',
];
const HANDOFF_IDS = [
  'treasury-initiate-handoff-button',
  'view-handoff-history-button',
];
const visible = async (ids: string[]) => {
  const root = (await render()).root;
  return ids.filter(id => has(root, id));
};

describe('GroupTreasuryScreen — member', () => {
  it('shows the summary and the ask-admin banner, and no manage actions', async () => {
    const root = (await render()).root;
    expect(has(root, 'group-treasury-screen-g1')).toBe(true);
    expect(has(root, 'treasury-summary-section')).toBe(true);
    expect(has(root, 'treasury-ask-admin-upgrade-button')).toBe(true);
    expect(await visible(MANAGE_IDS)).toEqual([]);
    expect(await visible(HANDOFF_IDS)).toEqual([]);
    expect(has(root, 'treasury-trends-button')).toBe(false);
  });

  it('never shows the expired banner to a member, even when expired', async () => {
    resetState({trial: {isInTrial: false, isActive: false, isExpired: true}});
    const root = (await render()).root;
    expect(has(root, 'treasury-subscription-expired-banner')).toBe(false);
    expect(has(root, 'treasury-ask-admin-upgrade-button')).toBe(true);
  });
});

describe('GroupTreasuryScreen — admin', () => {
  it('shows every manage action and hides the ask-admin banner', async () => {
    asAdmin();
    expect(await visible(MANAGE_IDS)).toEqual(MANAGE_IDS);
    const root = (await render()).root;
    expect(has(root, 'treasury-ask-admin-upgrade-button')).toBe(false);
  });

  it('shows Trends only when the analytics flag is on', async () => {
    asAdmin();
    expect(has((await render()).root, 'treasury-trends-button')).toBe(false);
    asAdmin({trendsFlag: true});
    expect(has((await render()).root, 'treasury-trends-button')).toBe(true);
  });

  it('shows no handoff actions to an admin who is not the treasurer', async () => {
    asAdmin({
      positions: [{id: 'pos-t', name: 'Treasurer', currentHolderId: 'user1'}],
    });
    expect(await visible(HANDOFF_IDS)).toEqual([]);
  });

  it('wraps Add Transaction in the treasury_add feature tooltip', async () => {
    asAdmin();
    await render();
    expect(mockChildProps.FeatureTooltip).toEqual({
      featureId: 'treasury_add',
      title: 'Premium Feature: Treasury',
      description:
        'Track income, expenses, and generate reports. Included in your subscription!',
    });
  });
});

describe('GroupTreasuryScreen — treasurer', () => {
  it('gives a position treasurer the manage and handoff actions', async () => {
    asTreasurer();
    expect(await visible(MANAGE_IDS)).toEqual(MANAGE_IDS);
    expect(await visible(HANDOFF_IDS)).toEqual(HANDOFF_IDS);
    const root = (await render()).root;
    expect(has(root, 'treasury-ask-admin-upgrade-button')).toBe(false);
  });

  it('hides Trends from a treasurer even with the flag on', async () => {
    asTreasurer({trendsFlag: true});
    expect(has((await render()).root, 'treasury-trends-button')).toBe(false);
  });

  it('matches the position name case-insensitively', async () => {
    asTreasurer({
      positions: [{id: 'p', name: 'TREASURER', currentHolderId: 'user1'}],
    });
    expect(await visible(HANDOFF_IDS)).toEqual(HANDOFF_IDS);
  });

  it('hides handoff actions when the treasurer position is held by someone else', async () => {
    asTreasurer({
      positions: [{id: 'p', name: 'Treasurer', currentHolderId: 'other'}],
    });
    expect(await visible(MANAGE_IDS)).toEqual(MANAGE_IDS);
    expect(await visible(HANDOFF_IDS)).toEqual([]);
  });

  it('treats a legacy group.treasurers entry as treasurer, without handoff actions', async () => {
    resetState({
      group: {id: 'g1', admins: ['other'], treasurers: ['user1']},
    });
    expect(await visible(MANAGE_IDS)).toEqual(MANAGE_IDS);
    expect(await visible(HANDOFF_IDS)).toEqual([]);
  });

  it('treats a group without a treasurers array as no legacy treasurer', async () => {
    resetState({group: {id: 'g1', admins: ['other']}});
    expect(await visible(MANAGE_IDS)).toEqual([]);
  });
});

describe('GroupTreasuryScreen — subscription gate', () => {
  const expiredBanner = 'treasury-subscription-expired-banner';
  const cases: [string, Record<string, boolean>, boolean][] = [
    ['active', {isInTrial: false, isActive: true, isExpired: false}, false],
    ['in trial', {isInTrial: true, isActive: false, isExpired: false}, false],
    [
      'trial expired',
      {isInTrial: true, isActive: false, isExpired: true},
      true,
    ],
    ['lapsed', {isInTrial: false, isActive: false, isExpired: false}, true],
    [
      'active, flagged expired',
      {isInTrial: false, isActive: true, isExpired: true},
      false,
    ],
  ];
  it.each(cases)('admin, %s: expired banner %s', async (_, trial, shown) => {
    asAdmin({trial: trial as any});
    expect(has((await render()).root, expiredBanner)).toBe(shown);
  });

  it('shows the expired banner to a treasurer and opens the upgrade screen', async () => {
    asTreasurer({trial: {isInTrial: false, isActive: false, isExpired: true}});
    const root = (await render()).root;
    await pressID(root, expiredBanner);
    expect(mockNavigate).toHaveBeenCalledWith('SubscriptionUpgrade', {
      groupId: 'g1',
      groupName: 'Test Group',
    });
  });

  it('keeps every manage action visible while expired', async () => {
    asAdmin({trial: {isInTrial: false, isActive: false, isExpired: true}});
    expect(await visible(MANAGE_IDS)).toEqual(MANAGE_IDS);
  });

  it('sends Add Transaction to the upgrade screen while expired', async () => {
    asAdmin({trial: {isInTrial: false, isActive: false, isExpired: true}});
    await pressID((await render()).root, 'treasury-add-transaction-button');
    expect(mockNavigate.mock.calls).toEqual([
      ['SubscriptionUpgrade', {groupId: 'g1', groupName: 'Test Group'}],
    ]);
  });

  it('opens Add Transaction while active', async () => {
    asAdmin();
    await pressID((await render()).root, 'treasury-add-transaction-button');
    expect(mockNavigate.mock.calls).toEqual([
      ['AddTransaction', {groupId: 'g1', groupName: 'Test Group'}],
    ]);
  });
});
