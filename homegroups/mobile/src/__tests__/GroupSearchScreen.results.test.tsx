import {
  act,
  dispatched,
  group,
  iconNames,
  render,
  resetState,
  setUp,
  textNode,
  texts,
  unmountAll,
} from './groupSearchHarness';
import type {ReactTestInstance} from 'react-test-renderer';

// Characterization tests: pin the group cards and local filtering by text.
setUp();

/** The card holding a group's name: the name sits in the header View. */
function cardOf(root: ReactTestInstance, name: string): ReactTestInstance {
  const hostViews: ReactTestInstance[] = [];
  for (let p = textNode(root, name).parent; p; p = p.parent) {
    if (p.type === 'View') {
      hostViews.push(p);
    }
  }
  return hostViews[1];
}

const groupNames = (root: ReactTestInstance) =>
  texts(root).filter(t => t.startsWith('Group '));

async function type(root: ReactTestInstance, text: string) {
  const [input] = root.findAll(
    n => n.props.testID === 'group-search-input' && n.type === 'TextInput',
  );
  await act(async () => {
    input.props.onChangeText(text);
  });
}

describe('GroupSearchScreen — group cards', () => {
  it('renders a card with every field in order', async () => {
    resetState({nearbyGroups: [group({distanceInKm: 3.24})]});
    const root = (await render()).root;
    const shown = texts(root);
    const start = shown.indexOf('Sunrise Group');
    expect(shown.slice(start)).toEqual([
      'Sunrise Group',
      'Join',
      'Downtown',
      'Morning meeting',
      'Type: AA',
      'Members: 12',
      'Distance: 3.2 miles',
      'View Details',
    ]);
    const card = cardOf(root, 'Sunrise Group');
    expect(texts(card)).toEqual(shown.slice(start));
    expect(iconNames(card)).toEqual(['map-marker']);
  });

  it('formats city, state and zip ahead of the free-text location', async () => {
    resetState({
      nearbyGroups: [
        group({id: 'a', city: 'Springfield', state: 'IL', zip: '62701'}),
        group({id: 'b', city: 'Springfield'}),
        group({id: 'c', zip: '62701'}),
        group({id: 'd', state: 'IL', zip: '62701'}),
      ],
    });
    const shown = texts((await render()).root);
    expect(shown).toEqual(
      expect.arrayContaining([
        'Springfield, IL 62701',
        'Springfield',
        ' 62701',
        'IL 62701',
      ]),
    );
    expect(shown).not.toContain('Downtown');
  });

  it('omits the location row when a group has no location at all', async () => {
    resetState({nearbyGroups: [group({location: ''})]});
    const root = (await render()).root;
    const card = cardOf(root, 'Sunrise Group');
    expect(texts(card)).toContain('Morning meeting');
    expect(iconNames(card)).toEqual([]);
  });

  it('omits the distance unless the group has one, and shows 0 as 0.0', async () => {
    resetState({
      nearbyGroups: [
        group({id: 'a', name: 'Group A'}),
        group({id: 'b', name: 'Group B', distanceInKm: 0}),
      ],
    });
    const shown = texts((await render()).root);
    expect(shown.filter(t => t.startsWith('Distance'))).toEqual([
      'Distance: 0.0 miles',
    ]);
  });

  // Bug kept as-is: the value is distanceInKm but the label says miles.
  it('labels distanceInKm as miles without converting it', async () => {
    resetState({nearbyGroups: [group({distanceInKm: 10})]});
    expect(texts((await render()).root)).toContain('Distance: 10.0 miles');
  });

  // Bug kept as-is: only undefined is checked, so a null distance crashes.
  it('crashes on a null distanceInKm', async () => {
    resetState({nearbyGroups: [group({distanceInKm: null})]});
    await expect(render()).rejects.toThrow(/reading 'toFixed'/);
    unmountAll();
  });

  it('renders an empty description and the raw member count', async () => {
    resetState({
      nearbyGroups: [group({description: undefined, memberCount: 0})],
    });
    const shown = texts((await render()).root);
    expect(shown).toContain('Members: 0');
    expect(shown[shown.indexOf('Downtown') + 1]).toBe('');
  });

  it('shows Joined instead of Join for groups the user belongs to', async () => {
    resetState({
      userData: {homeGroups: ['b']},
      nearbyGroups: [
        group({id: 'a', name: 'Group A'}),
        group({id: 'b', name: 'Group B'}),
      ],
    });
    const shown = texts((await render()).root);
    expect(shown.filter(t => t === 'Join' || t === 'Joined')).toEqual([
      'Join',
      'Joined',
    ]);
  });

  it('treats missing user data as no memberships', async () => {
    resetState({userData: null, nearbyGroups: [group()]});
    expect(texts((await render()).root)).toContain('Join');
  });

  it('keeps the store order of the groups', async () => {
    resetState({
      nearbyGroups: [
        group({id: 'c', name: 'Group C'}),
        group({id: 'a', name: 'Group A'}),
        group({id: 'b', name: 'Group B'}),
      ],
    });
    expect(groupNames((await render()).root)).toEqual([
      'Group C',
      'Group A',
      'Group B',
    ]);
  });
});

describe('GroupSearchScreen — text filter', () => {
  const groups = [
    group({id: 'a', name: 'Group Alpha', description: 'x', location: 'L'}),
    group({id: 'b', name: 'Group B', description: 'Beach walk', location: ''}),
    group({id: 'c', name: 'Group C', description: 'x', location: 'Lakeside'}),
    group({id: 'd', name: 'Group D', description: 'x', city: 'Boston'}),
    group({id: 'e', name: 'Group E', description: 'x', state: 'Maine'}),
  ];

  it.each([
    ['alpha', ['Group Alpha']],
    ['BEACH', ['Group B']],
    ['lakes', ['Group C']],
    ['boston', ['Group D']],
    ['maine', ['Group E']],
    ['   ', groups.map(g => g.name)],
  ])('"%s" keeps %j', async (query, expected) => {
    resetState({nearbyGroups: groups});
    const root = (await render()).root;
    await type(root, query);
    expect(groupNames(root)).toEqual(expected);
  });

  it('pins the shared input props', async () => {
    const root = (await render()).root;
    const [input] = root.findAll(
      n => n.props.testID === 'group-search-input' && n.type === 'TextInput',
    );
    expect(input.props.placeholder).toBe('Search by name or description');
    expect(input.props.value).toBe('');
    await type(root, 'abc');
    expect(input.props.value).toBe('abc');
  });

  it('never sends the text query to the server', async () => {
    resetState({nearbyGroups: groups});
    const root = (await render()).root;
    await type(root, 'alpha');
    expect(dispatched().map(a => a.type)).not.toContain('groups/search');
  });
});
