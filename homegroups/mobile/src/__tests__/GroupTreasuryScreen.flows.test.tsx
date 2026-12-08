import type {ReactTestRendererJSON} from 'react-test-renderer';
import {
  asAdmin,
  asTreasurer,
  mockChildProps,
  mockDispatch,
  mockNavigate,
  press,
  pressID,
  render,
  resetState,
  setUp,
  textNode,
  texts,
  tx,
  act,
} from './groupTreasuryHarness';

// Characterization tests: pin navigation params, handoff cards, transaction
// editing and the ask-admin modal.
setUp();

const params = {groupId: 'g1', groupName: 'Test Group'};

describe('GroupTreasuryScreen — navigation', () => {
  it.each([
    ['treasury-generate-report-button', 'TreasuryReport'],
    ['treasury-saved-reports-button', 'SavedTreasuryReports'],
    ['treasury-manage-recurring-button', 'ManageRecurring'],
    ['treasury-year-end-summary-button', 'YearEndSummary'],
    ['treasury-trends-button', 'TreasuryTrends'],
  ])('%s opens %s with the group params', async (id, screen) => {
    asAdmin({trendsFlag: true});
    await pressID((await render()).root, id);
    expect(mockNavigate.mock.calls).toEqual([[screen, params]]);
  });

  it('opens InitiateHandoff with the treasurer position id', async () => {
    asTreasurer();
    await pressID((await render()).root, 'treasury-initiate-handoff-button');
    expect(mockNavigate.mock.calls).toEqual([
      ['InitiateHandoff', {...params, positionId: 'pos-t'}],
    ]);
  });

  it('opens HandoffHistory with the group params', async () => {
    asTreasurer();
    await pressID((await render()).root, 'view-handoff-history-button');
    expect(mockNavigate.mock.calls).toEqual([['HandoffHistory', params]]);
  });

  it('uses the route groupName, not the group document name', async () => {
    asAdmin({
      group: {id: 'g1', name: 'Stored Name', admins: ['user1']},
    });
    await pressID((await render()).root, 'treasury-generate-report-button');
    expect(mockNavigate).toHaveBeenCalledWith('TreasuryReport', params);
  });
});

describe('GroupTreasuryScreen — handoff cards', () => {
  const pending = {id: 'h1', groupId: 'g1', previousTreasurerName: 'Pat'};
  const accepted = {id: 'h2', groupId: 'g1', newTreasurerName: 'Sam'};

  it('shows a pending request for this group and opens it', async () => {
    resetState({
      pendingHandoffs: [pending, {...pending, id: 'hx', groupId: 'g2'}],
    });
    const root = (await render()).root;
    const shown = texts(root);
    expect(shown).toContain('Pending Handoff Request');
    expect(
      shown.filter(t => t.includes('wants to transfer the treasurer role')),
    ).toEqual(['Pat wants to transfer the treasurer role to you']);
    await press(textNode(root, 'Review Request'));
    expect(mockNavigate.mock.calls).toEqual([
      ['HandoffRequest', {...params, handoffId: 'h1'}],
    ]);
  });

  it('shows an accepted handoff for this group and completes it', async () => {
    resetState({acceptedHandoffs: [accepted]});
    const root = (await render()).root;
    expect(texts(root)).toEqual(
      expect.arrayContaining([
        'Ready to Complete Handoff',
        'Sam has accepted. Complete the transfer.',
      ]),
    );
    await press(textNode(root, 'Complete Handoff'));
    expect(mockNavigate.mock.calls).toEqual([
      ['HandoffConfirmation', {...params, handoffId: 'h2'}],
    ]);
  });

  it('renders one card per handoff, pending before accepted', async () => {
    resetState({
      pendingHandoffs: [pending, {...pending, id: 'h3'}],
      acceptedHandoffs: [accepted],
    });
    const shown = texts((await render()).root);
    const titles = shown.filter(
      t => t.endsWith('Handoff Request') || t.startsWith('Ready'),
    );
    expect(titles).toEqual([
      'Pending Handoff Request',
      'Ready to Complete Handoff',
    ]);
    expect(shown.filter(t => t === 'Review Request')).toHaveLength(2);
  });

  it('hides both sections when no handoff is for this group', async () => {
    resetState({
      pendingHandoffs: [{...pending, groupId: 'g2'}],
      acceptedHandoffs: [{...accepted, groupId: 'g2'}],
    });
    const shown = texts((await render()).root);
    expect(shown).not.toContain('Pending Handoff Request');
    expect(shown).not.toContain('Ready to Complete Handoff');
  });
});

// What the device draws: host Text strings from toJSON, where React has
// already dropped null and undefined children (joining props.children would
// turn them into '' and could hide a literal "undefined").
function renderedTexts(node: ReactTestRendererJSON | string): string[] {
  if (typeof node === 'string') {
    return [];
  }
  const kids = node.children ?? [];
  const own =
    node.type === 'Text'
      ? [kids.filter((k): k is string => typeof k === 'string').join('')]
      : [];
  return own.concat(...kids.map(renderedTexts));
}
const drawn = async () =>
  renderedTexts((await render()).toJSON() as ReactTestRendererJSON);

describe('GroupTreasuryScreen — handoff card with a missing name', () => {
  it.each([undefined, null])(
    'drops a %p outgoing name and keeps the leading space',
    async name => {
      resetState({
        pendingHandoffs: [
          {id: 'h1', groupId: 'g1', previousTreasurerName: name},
        ],
      });
      expect(await drawn()).toContain(
        ' wants to transfer the treasurer role to you',
      );
    },
  );

  it.each([undefined, null])(
    'drops a %p incoming name and keeps the leading space',
    async name => {
      resetState({
        acceptedHandoffs: [{id: 'h2', groupId: 'g1', newTreasurerName: name}],
      });
      expect(await drawn()).toContain(' has accepted. Complete the transfer.');
    },
  );
});

describe('GroupTreasuryScreen — editing a transaction', () => {
  const row = tx({id: 't9', amount: 5});

  it('opens the edit modal for an admin with the pressed transaction', async () => {
    asAdmin({transactions: [row]});
    const root = (await render()).root;
    expect(mockChildProps.EditTransactionModal).toMatchObject({
      visible: false,
      transaction: null,
      groupId: 'g1',
    });
    await pressID(root, 'transaction-item-t9');
    expect(mockChildProps.EditTransactionModal).toMatchObject({
      visible: true,
      transaction: row,
    });
  });

  it('lets a treasurer edit too', async () => {
    asTreasurer({transactions: [row]});
    await pressID((await render()).root, 'transaction-item-t9');
    expect(mockChildProps.EditTransactionModal.visible).toBe(true);
  });

  it('disables rows for a member and ignores presses', async () => {
    resetState({transactions: [row]});
    const root = (await render()).root;
    const item = root.findAll(n => n.props.testID === 'transaction-item-t9')[0];
    expect(item.props.disabled).toBe(true);
    expect(item.props.activeOpacity).toBe(1);
    await expect(press(item)).rejects.toThrow('pressed a disabled control');
    // The handler guards too: calling it directly still opens nothing.
    await act(async () => item.props.onPress());
    expect(mockChildProps.EditTransactionModal.visible).toBe(false);
  });

  it('enables rows for an admin with 0.7 press opacity', async () => {
    asAdmin({transactions: [row]});
    const root = (await render()).root;
    const item = root.findAll(n => n.props.testID === 'transaction-item-t9')[0];
    expect(item.props.disabled).toBe(false);
    expect(item.props.activeOpacity).toBe(0.7);
  });

  it('closing the modal clears the selection and refetches transactions', async () => {
    asAdmin({transactions: [row]});
    await pressID((await render()).root, 'transaction-item-t9');
    mockDispatch.mockClear();
    await act(async () => mockChildProps.EditTransactionModal.onClose());
    expect(mockChildProps.EditTransactionModal).toMatchObject({
      visible: false,
      transaction: null,
    });
    expect(mockDispatch.mock.calls.map(c => c[0])).toEqual([
      {type: 'transactions/fetch', arg: {groupId: 'g1'}},
    ]);
  });
});

describe('GroupTreasuryScreen — ask admin', () => {
  it('opens and closes the ask-admin modal with the treasury feature', async () => {
    const root = (await render()).root;
    expect(mockChildProps.AskAdminUpgradeModal).toMatchObject({
      visible: false,
      groupId: 'g1',
      featureName: 'Treasury Management',
      adminName: undefined,
    });
    await pressID(root, 'treasury-ask-admin-upgrade-button');
    expect(mockChildProps.AskAdminUpgradeModal.visible).toBe(true);
    await act(async () => mockChildProps.AskAdminUpgradeModal.onClose());
    expect(mockChildProps.AskAdminUpgradeModal.visible).toBe(false);
  });

  it('names the first member, in member order, who is an admin', async () => {
    resetState({
      group: {id: 'g1', admins: ['a2', 'a1']},
      members: [
        {userId: 'm', name: 'Member'},
        {userId: 'a1', name: 'First'},
        {userId: 'a2', name: 'Second'},
      ],
    });
    await render();
    expect(mockChildProps.AskAdminUpgradeModal.adminName).toBe('First');
  });

  it('passes no admin name when the admin has no name or no member record', async () => {
    resetState({
      group: {id: 'g1', admins: ['a1']},
      members: [{userId: 'a1', name: ''}],
    });
    await render();
    expect(mockChildProps.AskAdminUpgradeModal.adminName).toBeUndefined();
    resetState({group: {id: 'g1', admins: ['a1']}, members: []});
    await render();
    expect(mockChildProps.AskAdminUpgradeModal.adminName).toBeUndefined();
  });
});
