import {ReactTestInstance} from 'react-test-renderer';
import {
  cardOf,
  icons,
  member,
  mockState,
  pinNow,
  render,
  setUp,
  styleOf,
  texts,
  userImages,
} from '../../../__tests__/groupSponsorsHarness';

setUp();

const NOW = Date.UTC(2026, 5, 20, 12, 0, 0);
beforeEach(() => {
  pinNow(NOW);
});

const NAME = 'Test Sponsor a';

async function cardFor(fields: Record<string, unknown>) {
  mockState.members = [member('a', fields)];
  const tree = await render();
  return {tree, card: cardOf(tree.root, NAME)};
}

const sobrietyLines = (card: ReactTestInstance) =>
  texts(card).filter(t => t.startsWith('Sober for'));

describe('GroupSponsorsScreen, sponsor card', () => {
  it('shows the name and hands the photo and name to UserImage', async () => {
    const {card} = await cardFor({photoUrl: 'https://example.test/p.png'});
    expect(texts(card)).toContain(NAME);
    const [image] = userImages(card);
    expect(image.props.photoUrl).toBe('https://example.test/p.png');
    expect(image.props.displayName).toBe(NAME);
    expect(styleOf(image)).toMatchObject({width: 60, height: 60});
  });

  it('passes an undefined photo through', async () => {
    const {card} = await cardFor({});
    expect(userImages(card)[0].props.photoUrl).toBeUndefined();
  });

  it('shows sobriety time when a date is set and not hidden', async () => {
    const {card} = await cardFor({sobrietyDate: '2026-06-10'});
    expect(sobrietyLines(card)).toEqual(['Sober for 11 days']);
  });

  it('shows sobriety time when showSobrietyDate is true', async () => {
    const {card} = await cardFor({
      sobrietyDate: '2020-03-10',
      showSobrietyDate: true,
    });
    expect(sobrietyLines(card)).toEqual(['Sober for over 6 years']);
  });

  it('hides sobriety time when the member hides it', async () => {
    const {card} = await cardFor({
      sobrietyDate: '2020-03-10',
      showSobrietyDate: false,
    });
    expect(sobrietyLines(card)).toEqual([]);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['an empty string', ''],
  ])('hides sobriety time when the date is %s', async (_label, value) => {
    const {card} = await cardFor({sobrietyDate: value});
    expect(sobrietyLines(card)).toEqual([]);
    expect(texts(card).join('|')).not.toMatch(/^0$|\|0\||\|0$/);
  });

  it('renders a future sobriety date as a plain distance', async () => {
    const {card} = await cardFor({sobrietyDate: '2026-07-20'});
    expect(sobrietyLines(card)).toEqual(['Sober for 30 days']);
  });

  it('fails to render on an unparseable sobriety date', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockState.members = [member('a', {sobrietyDate: 'not-a-date'})];
    await expect(render()).rejects.toThrow('Invalid time value');
  });

  it('shows the bio under About', async () => {
    const {card} = await cardFor({
      sponsorSettings: {isAvailable: true, bio: 'Test bio text'},
    });
    const all = texts(card);
    expect(all).toContain('About');
    expect(all[all.indexOf('About') + 1]).toBe('Test bio text');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
  ])('omits About when the bio is %s', async (_label, bio) => {
    const {card} = await cardFor({sponsorSettings: {isAvailable: true, bio}});
    expect(texts(card)).not.toContain('About');
    expect(texts(card)).not.toContain('');
  });

  it('lists every requirement as a bullet, in order', async () => {
    const {card} = await cardFor({
      sponsorSettings: {
        isAvailable: true,
        requirements: ['Call daily', 'Work the steps'],
      },
    });
    const all = texts(card);
    const at = all.indexOf('Requirements');
    expect(at).toBeGreaterThan(-1);
    expect(all.slice(at + 1, at + 3)).toEqual([
      '• Call daily',
      '• Work the steps',
    ]);
  });

  it.each([
    ['missing', undefined],
    ['empty', []],
  ])('omits Requirements when the list is %s', async (_label, requirements) => {
    const {card} = await cardFor({
      sponsorSettings: {isAvailable: true, requirements},
    });
    expect(texts(card)).not.toContain('Requirements');
    expect(texts(card)).not.toContain('0');
  });

  it('shows About before Requirements', async () => {
    const {card} = await cardFor({
      sponsorSettings: {isAvailable: true, bio: 'B', requirements: ['R']},
    });
    const all = texts(card);
    expect(all.indexOf('About')).toBeLessThan(all.indexOf('Requirements'));
  });

  it('shows no group badge in This Group mode', async () => {
    const {card} = await cardFor({_groupName: 'Test Group X'});
    expect(texts(card)).not.toContain('Test Group X');
    expect(icons(card).map(i => i.props.name)).toEqual(['hand-heart']);
  });

  it('shows an enabled Request as Sponsor button', async () => {
    const {card} = await cardFor({});
    const [label] = card.findAll(
      n => n.type === 'Text' && texts(n)[0] === 'Request as Sponsor',
    );
    expect(styleOf(label).color).toBe('#FFFFFF');
    const [icon] = icons(card);
    expect(icon.props).toMatchObject({
      name: 'hand-heart',
      size: 20,
      color: '#FFFFFF',
    });
    let button: ReactTestInstance | null = label;
    while (button && typeof button.props.onPress !== 'function') {
      button = button.parent;
    }
    expect(button!.props.disabled).toBe(false);
    expect(styleOf(button!).backgroundColor).toBe('#2196F3');
  });
});
