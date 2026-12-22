import {
  asAdmin,
  byLabel,
  has,
  icons,
  instance,
  meeting,
  mockSetOptions,
  render,
  renderHeader,
  resetState,
  setUp,
  testIDs,
  texts,
  withInstances,
} from './groupScheduleHarness';

// Characterization tests: pin what an admin, a member and a signed-out viewer
// see, including the header buttons handed to navigation.setOptions.
setUp();

const ADMIN_EMPTY =
  'No meetings have been created yet. Press the button below to add meetings.';
const MEMBER_EMPTY =
  'No meetings have been set up yet. Check back later or contact a group admin.';

describe('GroupScheduleScreen — header buttons', () => {
  it('shows export and calendar to an admin, in that order', async () => {
    asAdmin();
    await render();
    const header = renderHeader();
    expect(
      header
        .findAll(n => typeof n.props.onPress === 'function', {deep: false})
        .map(n => n.props.accessibilityLabel),
    ).toEqual(['Export for meeting guide', 'View calendar']);
    expect(icons(header)).toEqual(['export', 'calendar-month']);
    expect(byLabel(header, 'Export for meeting guide')[0].props).toMatchObject({
      accessibilityHint:
        'Export meeting schedule as CSV for intergroup or district',
    });
    expect(byLabel(header, 'View calendar')[0].props).toMatchObject({
      accessibilityHint: 'Open the meeting calendar view',
    });
  });

  it('shows only the calendar to a member', async () => {
    await render();
    const header = renderHeader();
    expect(byLabel(header, 'Export for meeting guide')).toHaveLength(0);
    expect(icons(header)).toEqual(['calendar-month']);
  });

  it('sets only headerRight', async () => {
    await render();
    for (const [options] of mockSetOptions.mock.calls) {
      expect(Object.keys(options)).toEqual(['headerRight']);
    }
  });
});

describe('GroupScheduleScreen — who counts as an admin', () => {
  it.each([
    ['a member', {}],
    ['a signed-out viewer', {currentUser: null}],
    ['anyone when the group is missing', {group: undefined}],
    [
      'anyone when the group has no admins array',
      {group: {id: 'g1', name: 'Test Group'}},
    ],
  ])('%s gets the member view', async (_label, overrides) => {
    resetState(overrides);
    const root = (await render()).root;
    expect(texts(root)).not.toContain('Add Meeting');
    expect(texts(root)).toContain(MEMBER_EMPTY);
  });

  it('a signed-out viewer is an admin when admins holds an empty uid', async () => {
    // Pinned quirk: the check is admins.includes(uid || '').
    resetState({
      currentUser: null,
      group: {id: 'g1', name: 'Test Group', admins: ['']},
    });
    const root = (await render()).root;
    expect(texts(root)).toContain('Add Meeting');
  });
});

describe('GroupScheduleScreen — admin controls', () => {
  it('an admin gets the Add Meeting button and the admin empty text', async () => {
    asAdmin();
    const root = (await render()).root;
    expect(texts(root)).toEqual(
      expect.arrayContaining(['Add Meeting', 'No Meetings', ADMIN_EMPTY]),
    );
  });

  it('an admin gets QR and Edit on every template row', async () => {
    asAdmin({meetings: [meeting(), meeting({id: 'm2', day: 'friday'})]});
    const root = (await render()).root;
    expect(has(root, 'meeting-qr-button-m1')).toBe(true);
    expect(has(root, 'meeting-qr-button-m2')).toBe(true);
    expect(byLabel(root, 'Edit meeting')).toHaveLength(2);
    expect(byLabel(root, 'Show QR code')[0].props.accessibilityHint).toBe(
      'Double tap to show QR check-in code for this meeting',
    );
    expect(byLabel(root, 'Edit meeting')[0].props.accessibilityHint).toBe(
      'Double tap to edit this meeting',
    );
    expect(texts(root).filter(t => t === 'Edit')).toHaveLength(2);
  });

  it('a member gets neither QR nor Edit', async () => {
    resetState({meetings: [meeting()]});
    const root = (await render()).root;
    expect(has(root, 'meeting-qr-button-m1')).toBe(false);
    expect(byLabel(root, 'Edit meeting')).toHaveLength(0);
    expect(texts(root)).not.toContain('Edit');
  });

  it('an admin gets assign-chair and edit-instance on every instance', async () => {
    asAdmin();
    withInstances([instance(), instance({instanceId: 'i2'})]);
    const root = (await render()).root;
    expect(byLabel(root, 'Assign chairperson')).toHaveLength(2);
    expect(byLabel(root, 'Edit instance')).toHaveLength(2);
    expect(byLabel(root, 'Assign chairperson')[0].props.accessibilityHint).toBe(
      'Double tap to assign a chairperson for this meeting',
    );
    expect(byLabel(root, 'Edit instance')[0].props.accessibilityHint).toBe(
      'Double tap to edit this meeting instance',
    );
  });

  it('a member gets no instance actions but can still press the row', async () => {
    withInstances([instance()]);
    const root = (await render()).root;
    expect(byLabel(root, 'Assign chairperson')).toHaveLength(0);
    expect(byLabel(root, 'Edit instance')).toHaveLength(0);
    expect(has(root, 'instance-item-i1')).toBe(true);
  });
});

describe('GroupScheduleScreen — testIDs', () => {
  it('lists every testID an admin sees, in order', async () => {
    asAdmin({meetings: [meeting()]});
    withInstances([instance()]);
    const root = (await render()).root;
    expect(testIDs(root)).toEqual([
      'view-calendar-button',
      'meeting-item-m1',
      'meeting-qr-button-m1',
      'instance-item-i1',
      // The closed details modal renders no host view under React Native 0.88.
    ]);
  });

  it('the template row is not an accessibility element', async () => {
    // Keeps iOS from flattening the row and hiding the QR button from E2E.
    asAdmin({meetings: [meeting()]});
    const root = (await render()).root;
    const row = root.findAll(
      n => n.props.testID === 'meeting-item-m1' && n.props.accessible === false,
    );
    expect(row.length).toBeGreaterThan(0);
  });

  it('the closed details modal carries an "undefined" testID', async () => {
    const root = (await render()).root;
    const modal = root.findAll(
      n => n.props.testID === 'meeting-details-modal-undefined',
    );
    expect(modal.length).toBeGreaterThan(0);
    expect(modal[0].props.visible).toBe(false);
  });
});
