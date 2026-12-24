import {render, resetState, setUp, texts} from './memberDetailHarness';

// Characterization tests: pin the service positions list (names, descriptions,
// term line) and the sponsorship status block.
setUp();

const START = '2026-01-01T12:00:00.000Z';
const END = '2026-12-31T12:00:00.000Z';
const local = (iso: string) => new Date(iso).toLocaleDateString();

const position = (fields: Record<string, unknown> = {}) => ({
  id: 'p1',
  name: 'Secretary',
  ...fields,
});

async function shownWith(overrides: Parameters<typeof resetState>[0]) {
  resetState(overrides);
  return (await render()).root;
}

describe('MemberDetailScreen — service positions', () => {
  it.each([[[]], [undefined]])('hides the section for %p', async list => {
    const root = await shownWith({servicePositions: list});
    expect(texts(root)).not.toContain('Service Positions');
    expect(root.findAll(n => n.props.name === 'badge-account')).toHaveLength(0);
  });

  it('lists every position name in order with the badge icon', async () => {
    const root = await shownWith({
      servicePositions: [position(), position({id: 'p2', name: 'Treasurer'})],
    });
    const t = texts(root);
    const i = t.indexOf('Service Positions');
    expect(t.slice(i, i + 3)).toEqual([
      'Service Positions',
      'Secretary',
      'Treasurer',
    ]);
    expect(root.findAll(n => n.props.name === 'badge-account')).toHaveLength(1);
  });

  it('shows a description when set', async () => {
    const root = await shownWith({
      servicePositions: [position({description: 'Keeps the minutes'})],
    });
    const t = texts(root);
    expect(t[t.indexOf('Secretary') + 1]).toBe('Keeps the minutes');
  });

  it.each([undefined, ''])('omits the description for %p', async d => {
    const root = await shownWith({
      servicePositions: [position({description: d})],
    });
    const t = texts(root);
    expect(t[t.indexOf('Secretary') + 1]).toBe('Sponsorship Status');
  });

  it('shows start - end when both term dates are set', async () => {
    const root = await shownWith({
      servicePositions: [
        position({termStartDate: START, termEndDate: END, commitmentLength: 6}),
      ],
    });
    expect(texts(root)).toContain(`${local(START)} - ${local(END)}`);
    expect(root.findAll(n => n.props.name === 'calendar')).toHaveLength(1);
  });

  it('shows start and the commitment without an end date', async () => {
    const root = await shownWith({
      servicePositions: [
        position({termStartDate: START, commitmentLength: 12}),
      ],
    });
    expect(texts(root)).toContain(`${local(START)} (12 months)`);
  });

  it.each([undefined, 0])(
    'shows only the start with commitment %p',
    async commitmentLength => {
      const root = await shownWith({
        servicePositions: [position({termStartDate: START, commitmentLength})],
      });
      expect(texts(root)).toContain(local(START));
    },
  );

  it('says Started when only the end date is set', async () => {
    const root = await shownWith({
      servicePositions: [position({termEndDate: END})],
    });
    expect(texts(root)).toContain(`Started - ${local(END)}`);
  });

  it('omits the term line without term dates, even with a commitment', async () => {
    const root = await shownWith({
      servicePositions: [position({commitmentLength: 12})],
    });
    expect(root.findAll(n => n.props.name === 'calendar')).toHaveLength(0);
    expect(texts(root).some(s => s.includes('months'))).toBe(false);
  });
});

describe('MemberDetailScreen — sponsorship status', () => {
  it.each([[undefined], [{isAvailable: false, bio: 'hidden bio'}]])(
    'says not available for %p',
    async sponsorSettings => {
      const root = await shownWith({sponsorSettings});
      const t = texts(root);
      expect(t[t.indexOf('Sponsorship Status') + 1]).toBe(
        'Not available to sponsor',
      );
      expect(t).not.toContain('hidden bio');
      expect(root.findAll(n => n.props.name === 'account-check')).toHaveLength(
        0,
      );
    },
  );

  it('says available with the bio and a check icon', async () => {
    const root = await shownWith({
      sponsorSettings: {isAvailable: true, bio: 'Happy to help'},
    });
    const t = texts(root);
    const i = t.indexOf('Sponsorship Status');
    expect(t.slice(i, i + 3)).toEqual([
      'Sponsorship Status',
      'Available to sponsor',
      'Happy to help',
    ]);
    expect(root.findAll(n => n.props.name === 'account-check')).toHaveLength(1);
  });

  it.each([undefined, ''])('omits an empty bio (%p)', async bio => {
    const root = await shownWith({sponsorSettings: {isAvailable: true, bio}});
    const t = texts(root);
    expect(t[t.indexOf('Available to sponsor') + 1]).toBe('Message');
  });

  it('ignores active sponsorship records in the store', async () => {
    const root = await shownWith({
      sponsorships: [
        {sponsorId: 'm-other', sponseeId: 'x', status: 'active'},
        {sponsorId: 'x', sponseeId: 'm-other', status: 'active'},
      ],
    });
    const t = texts(root);
    expect(t[t.indexOf('Sponsorship Status') + 1]).toBe(
      'Not available to sponsor',
    );
  });
});
