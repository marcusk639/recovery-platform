import {
  asAdmin,
  byTestID,
  icons,
  instance,
  meeting,
  mockState,
  render,
  resetState,
  SCHEDULED,
  setUp,
  strayChildren,
  testIDs,
  texts,
  withInstances,
} from './groupScheduleHarness';
import type {ReactTestInstance} from 'react-test-renderer';

// Characterization tests: pin the sections, the empty state and every string
// an instance row can show, plus the instance ordering.
setUp();

const row = (root: ReactTestInstance, id: string) => byTestID(root, id)[0];

describe('GroupScheduleScreen — sections', () => {
  it('titles the sections and lists templates before instances', async () => {
    resetState({meetings: [meeting()]});
    withInstances([instance()]);
    const shown = texts((await render()).root);
    expect(shown.indexOf('Meeting Templates')).toBeLessThan(
      shown.indexOf('Upcoming Meetings'),
    );
    expect(shown).not.toContain('No Meetings');
  });

  it('hides the templates section when there are none', async () => {
    withInstances([instance()]);
    const shown = texts((await render()).root);
    expect(shown).not.toContain('Meeting Templates');
    expect(shown).toContain('Upcoming Meetings');
    expect(shown).not.toContain('No Meetings');
  });

  it('hides the upcoming section when there are no instances', async () => {
    resetState({meetings: [meeting()]});
    const shown = texts((await render()).root);
    expect(shown).toContain('Meeting Templates');
    expect(shown).not.toContain('Upcoming Meetings');
  });

  it('always shows the calendar shortcut', async () => {
    const root = (await render()).root;
    expect(texts(root)).toContain('View Calendar');
    expect(icons(byTestID(root, 'view-calendar-button')[0])).toEqual([
      'calendar-month',
      'chevron-right',
    ]);
  });

  it('shows the empty state with its icon when there is nothing', async () => {
    const root = (await render()).root;
    expect(texts(root)).toContain('No Meetings');
    expect(icons(root)).toContain('calendar-clock');
  });
});

describe('GroupScheduleScreen — instance rows', () => {
  const instanceRow = async (fields: Record<string, unknown> = {}) => {
    withInstances([instance(fields)]);
    const root = (await render()).root;
    return row(root, `instance-item-${fields.instanceId ?? 'i1'}`);
  };

  it('shows the date, time, name and location', async () => {
    expect(texts(await instanceRow({locationName: 'Hall'}))).toEqual([
      'Jan 15',
      '7:30 PM',
      'Tuesday Night Group',
      'Hall',
    ]);
  });

  it.each([
    ['isOnline wins', {isOnline: true, locationName: 'Hall'}, 'Online Meeting'],
    ['template online is ignored', {online: true}, 'Location TBD'],
    ['locationName first', {locationName: 'Hall', address: '1 Main'}, 'Hall'],
    ['then address', {address: '1 Main'}, '1 Main'],
  ])('location: %s', async (_label, fields, shown) => {
    expect(texts(await instanceRow(fields))[3]).toBe(shown);
  });

  it('shows the chair when one is assigned', async () => {
    expect(texts(await instanceRow({chairpersonName: 'Pat'}))).toContain(
      'Chair: Pat',
    );
  });

  it('marks a cancelled instance and hides its notice', async () => {
    const r = await instanceRow({isCancelled: true, instanceNotice: 'Moved'});
    expect(texts(r)).toContain('Cancelled');
    expect(texts(r)).not.toContain('Moved');
    expect(icons(r)).toContain('cancel');
    expect([r.props.style].flat(Infinity)).toContainEqual(
      expect.objectContaining({opacity: 0.7}),
    );
  });

  it('shows the notice on a live instance', async () => {
    const r = await instanceRow({instanceNotice: 'Speaker meeting'});
    expect(texts(r)).toContain('Speaker meeting');
    expect(icons(r)).toContain('information');
    expect(texts(r)).not.toContain('Cancelled');
  });

  it.each([
    ['some overrides', {overriddenFields: {location: true}}, true],
    ['an empty overrides map', {overriddenFields: {}}, false],
    ['no overrides', {}, false],
  ])('shows the override icon with %s: %p', async (_l, fields, shown) => {
    expect(icons(await instanceRow(fields)).includes('alert-circle')).toBe(
      shown,
    );
  });

  it('renders a stray empty string for an empty chair or notice', async () => {
    // Pinned quirk: `'' && <Text/>` renders '' straight into a View.
    const r = await instanceRow({chairpersonName: '', instanceNotice: ''});
    expect(strayChildren(r)).toEqual(['', '']);
  });

  it('orders instances by scheduled time and drops missing ones', async () => {
    const later = instance({
      instanceId: 'late',
      scheduledAt: new Date(SCHEDULED.getTime() + 86400000),
    });
    const sooner = instance({instanceId: 'soon'});
    withInstances([later, sooner]);
    mockState.instanceIds!.splice(1, 0, 'ghost');
    const ids = testIDs((await render()).root).filter(id =>
      id.startsWith('instance-item-'),
    );
    expect(ids).toEqual(['instance-item-soon', 'instance-item-late']);
  });

  it('shows no instances when the group has no instance list', async () => {
    resetState({instanceIds: undefined});
    expect(texts((await render()).root)).toContain('No Meetings');
  });

  it('an admin row still shows the same text', async () => {
    asAdmin();
    expect(texts(await instanceRow({chairpersonName: 'Pat'}))).toEqual([
      'Jan 15',
      '7:30 PM',
      'Tuesday Night Group',
      'Location TBD',
      'Chair: Pat',
    ]);
  });
});
