import {addDays, format, subDays} from 'date-fns';
import {
  fakeMember,
  has,
  mockNavigation,
  pressText,
  render,
  resetState,
  setUp,
  textNode,
  texts,
} from './memberDetailHarness';

// Characterization tests: pin the header, profile card, member-since line and
// the sobriety section (shown only with explicit consent).
setUp();

const daysAgo = (n: number) => format(subDays(new Date(), n), 'yyyy-MM-dd');

async function shown(member: Record<string, unknown>) {
  resetState({member: fakeMember(member)});
  return texts((await render()).root);
}

describe('MemberDetailScreen — header and profile card', () => {
  it('renders the screen testID, title and back arrow', async () => {
    const root = (await render()).root;
    expect(has(root, 'member-detail-screen')).toBe(true);
    expect(texts(root).slice(0, 2)).toEqual(['←', 'Member Details']);
  });

  it('goes back from the back arrow', async () => {
    const root = (await render()).root;
    await pressText(root, '←');
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
  });

  it('shows the upper-cased initial and the name', async () => {
    const t = await shown({name: 'zed tester'});
    expect(t.slice(2, 4)).toEqual(['Z', 'zed tester']);
  });

  it('shows an empty initial for an empty name', async () => {
    const t = await shown({name: ''});
    expect(t.slice(2, 4)).toEqual(['', '']);
  });

  it('shows the position when set', async () => {
    expect(await shown({position: 'Secretary'})).toContain('Secretary');
  });

  it.each([undefined, ''])('hides the position for %p', async position => {
    const t = await shown({position});
    expect(t.slice(3, 5)).toEqual(['test member', 'Member Since']);
  });

  it('shows the Admin badge with a crown for an admin member', async () => {
    resetState({member: fakeMember({isAdmin: true})});
    const root = (await render()).root;
    expect(texts(root)).toContain('Admin');
    expect(root.findAll(n => n.props.name === 'crown')).toHaveLength(1);
  });

  it('hides the Admin badge for a non-admin member', async () => {
    resetState({member: fakeMember({isAdmin: false})});
    const root = (await render()).root;
    expect(texts(root)).not.toContain('Admin');
    expect(root.findAll(n => n.props.name === 'crown')).toHaveLength(0);
  });
});

describe('MemberDetailScreen — member since', () => {
  it('formats the joined date', async () => {
    const t = await shown({joinedAt: new Date(2020, 0, 15)});
    const i = t.indexOf('Member Since');
    expect(t[i + 1]).toBe('January 15, 2020');
  });

  it.each([undefined, null])('says Unknown for %p', async joinedAt => {
    const t = await shown({joinedAt});
    const i = t.indexOf('Member Since');
    expect(t[i + 1]).toBe('Unknown');
  });
});

describe('MemberDetailScreen — sobriety section', () => {
  it('shows the formatted date and time when sharing is on', async () => {
    const t = await shown({sobrietyDate: '2000-03-05', showSobrietyDate: true});
    const i = t.indexOf('Sobriety Date');
    expect(t[i + 1]).toBe('March 5, 2000');
    expect(t[i + 2]).toMatch(/^\d+ years.* of sobriety$/);
  });

  it.each([false, undefined, 'true', 1])(
    'hides the section when showSobrietyDate is %p',
    async showSobrietyDate => {
      const t = await shown({sobrietyDate: '2000-03-05', showSobrietyDate});
      expect(t).not.toContain('Sobriety Date');
      expect(t.some(s => s.includes('of sobriety'))).toBe(false);
    },
  );

  it.each([undefined, ''])(
    'hides the section without a date (%p)',
    async sobrietyDate => {
      const t = await shown({sobrietyDate, showSobrietyDate: true});
      expect(t).not.toContain('Sobriety Date');
    },
  );

  it.each([
    [0, '0 days'],
    [1, '1 day'],
    [2, '2 days'],
    [29, '29 days'],
    [30, '1 month'],
    [31, '1 month, 1 day'],
    [60, '2 months'],
    [61, '2 months, 1 day'],
    [364, '12 months, 4 days'],
    [365, '1 year, 5 days'],
    [395, '1 year, 1 month, 5 days'],
    [390, '1 year'],
    [380, '1 year, 20 days'],
    [730, '2 years, 10 days'],
    [750, '2 years'],
  ])('describes %i days as "%s"', async (n, expected) => {
    const t = await shown({sobrietyDate: daysAgo(n), showSobrietyDate: true});
    expect(t).toContain(`${expected} of sobriety`);
  });

  it('describes a future date as an empty duration', async () => {
    const future = format(addDays(new Date(), 5), 'yyyy-MM-dd');
    const t = await shown({sobrietyDate: future, showSobrietyDate: true});
    expect(t).toContain(' of sobriety');
  });

  it('echoes an unparseable date and shows NaN days', async () => {
    const t = await shown({sobrietyDate: 'not-a-date', showSobrietyDate: true});
    const i = t.indexOf('Sobriety Date');
    expect(t.slice(i + 1, i + 3)).toEqual([
      'not-a-date',
      'NaN days of sobriety',
    ]);
  });

  it('renders the sobriety section before the member-since line', async () => {
    resetState({
      member: fakeMember({sobrietyDate: '2000-03-05', showSobrietyDate: true}),
    });
    const root = (await render()).root;
    const t = texts(root);
    expect(t.indexOf('Sobriety Date')).toBeLessThan(t.indexOf('Member Since'));
    expect(textNode(root, 'March 5, 2000')).toBeDefined();
  });
});
