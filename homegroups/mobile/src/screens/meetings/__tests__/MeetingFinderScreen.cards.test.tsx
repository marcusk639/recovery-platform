/**
 * MeetingFinderScreen list cards: what each card shows, its favourite star,
 * the detail navigation and the "Get it on Homegroups" link for meetings that
 * are not Homegroups groups.
 */
import {FlatList} from 'react-native';
import {
  byTestID,
  dispatched,
  icons,
  meeting,
  mockNavigate,
  mockOpenURL,
  mockState,
  press,
  render,
  setOS,
  setUp,
  textOf,
} from '../../../__tests__/meetingFinderHarness';
import type {Meeting} from '../../../types';

setUp();
beforeEach(() => setOS('ios'));

async function card(overrides: Partial<Meeting> = {}) {
  mockState.meetings = [meeting(overrides)];
  const root = await render();
  const m = mockState.meetings[0];
  const node = byTestID(root, `meeting-card-${m.id ?? m.name}`)[0];
  const lines = node.findAll(n => n.type === 'Text').map(textOf);
  return {root, node, lines};
}

describe('MeetingFinderScreen card content', () => {
  it('shows the type, name, day and time, and address', async () => {
    const {lines} = await card();
    expect(lines).toEqual(
      expect.arrayContaining([
        'AA',
        'Sunrise Group',
        'Monday at 7:00 PM',
        '1 Main St\nSpringfield, IL',
      ]),
    );
  });

  it('labels a meeting with no type as AA', async () => {
    const {lines} = await card({type: undefined});
    expect(lines[0]).toBe('AA');
  });

  it.each([
    ['07:30:00', 'Monday at 7:30 AM'],
    ['7:05 PM', 'Monday at 7:05 PM'],
    ['00:00', 'Monday at 12:00 AM'],
  ])('formats the time %s as %s', async (time, label) => {
    const {lines} = await card({time});
    expect(lines).toContain(label);
  });

  it('says Time TBD with no time', async () => {
    const {lines} = await card({time: undefined});
    expect(lines).toContain('Monday at Time TBD');
  });

  it('shows the time alone with no day', async () => {
    const {lines} = await card({day: undefined});
    expect(lines).toContain('7:00 PM');
  });

  it('shows Time TBD alone with neither day nor time', async () => {
    const {lines} = await card({day: undefined, time: ''});
    expect(lines).toContain('Time TBD');
  });

  it('shows the format when there is one', async () => {
    expect((await card({format: 'Open discussion'})).lines).toContain(
      'Open discussion',
    );
  });

  it('shows the listing date for a dated directory listing', async () => {
    const {lines} = await card({dataAsOf: '2025-03-14'});
    expect(lines).toContain('Listing data from Mar 2025');
  });

  it('shows no listing date for a malformed one', async () => {
    const {lines} = await card({dataAsOf: 'March 2025'});
    expect(lines.some(l => l.startsWith('Listing data'))).toBe(false);
  });

  it('says Online, with the laptop icon, for an online meeting', async () => {
    const {node, lines} = await card({online: true});
    expect(lines).toContain('Online');
    expect(lines).not.toContain('1 Main St\nSpringfield, IL');
    expect(icons(node).map(i => i.name)).toContain('laptop');
  });

  it('uses the map marker icon for an in-person meeting', async () => {
    const {node} = await card();
    const names = icons(node).map(i => i.name);
    expect(names).toContain('map-marker-outline');
    expect(names).not.toContain('laptop');
  });

  it('falls back to the street when there is no address', async () => {
    const {lines} = await card({address: '', street: '9 Elm Rd'});
    expect(lines).toContain('9 Elm Rd\nSpringfield, IL');
  });

  it('shows only the city line when there is no address or street', async () => {
    const {lines} = await card({address: '', street: '', state: ''});
    expect(lines).toContain('Springfield');
  });

  it('says Address TBD with nothing to show', async () => {
    const {lines} = await card({address: '', city: '', state: ''});
    expect(lines).toContain('Address TBD');
  });

  it('shows the distance from the device in miles to one decimal', async () => {
    const {lines} = await card({lat: 40.1, lng: -75});
    expect(lines).toContain('6.9 mi');
  });

  it('shows no distance without coordinates', async () => {
    const {lines} = await card({lat: undefined, lng: undefined});
    expect(lines.some(l => l.endsWith(' mi'))).toBe(false);
  });

  it('shows no distance for a latitude of 0', async () => {
    const {lines} = await card({lat: 0, lng: -75});
    expect(lines.some(l => l.endsWith(' mi'))).toBe(false);
  });
});

describe('MeetingFinderScreen card favourite star', () => {
  it('is an empty grey star when not a favourite', async () => {
    const {root} = await card();
    expect(icons(byTestID(root, 'favorite-btn-m1')[0])[0]).toMatchObject({
      name: 'star-outline',
      color: '#BDBDBD',
    });
  });

  it('is a filled amber star when a favourite', async () => {
    mockState.favoriteIds = ['m1'];
    const {root} = await card();
    expect(icons(byTestID(root, 'favorite-btn-m1')[0])[0]).toMatchObject({
      name: 'star',
      color: '#FFC107',
    });
  });

  it('toggles the favourite without opening the meeting', async () => {
    const {root} = await card();
    await press(root, 'favorite-btn-m1');
    expect(dispatched('meetings/toggleFavorite')).toEqual(['m1']);
  });

  it('toggles nothing for a meeting with no id', async () => {
    const {root} = await card({id: undefined});
    await press(root, 'favorite-btn-undefined');
    expect(dispatched('meetings/toggleFavorite')).toEqual([]);
  });
});

describe('MeetingFinderScreen card navigation', () => {
  it('opens a Homegroups meeting as a recoveryconnect source', async () => {
    const {root} = await card();
    await press(root, 'meeting-card-m1');
    expect(mockNavigate).toHaveBeenCalledWith('MeetingDetail', {
      meetingId: 'm1',
      groupId: 'g1',
      source: 'recoveryconnect',
    });
  });

  it('opens a directory meeting as an external source', async () => {
    const {root} = await card({groupId: undefined});
    await press(root, 'meeting-card-m1');
    expect(mockNavigate).toHaveBeenCalledWith('MeetingDetail', {
      meetingId: 'm1',
      groupId: undefined,
      source: 'external',
    });
  });

  it('keys a card with no id by its name and opens it with an empty id', async () => {
    const {root} = await card({id: undefined});
    await press(root, 'meeting-card-Sunrise Group');
    expect(mockNavigate).toHaveBeenCalledWith(
      'MeetingDetail',
      expect.objectContaining({meetingId: ''}),
    );
  });

  it('opens the meeting from the chevron too', async () => {
    const {node} = await card();
    const chevron = node.findAll(
      n => n.type === 'Icon' && n.props.name === 'chevron-right',
    )[0];
    let touchable = chevron.parent;
    while (touchable && !touchable.props.onPress) {
      touchable = touchable.parent;
    }
    touchable!.props.onPress();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate.mock.calls[0][1]).toMatchObject({meetingId: 'm1'});
  });
});

describe('MeetingFinderScreen external meeting link', () => {
  it('offers the get-listed link for a meeting with no group', async () => {
    const open = mockOpenURL();
    const {root, lines} = await card({groupId: undefined});
    expect(lines).toContain('Is this your group? Get it on Homegroups');
    await press(root, 'external-cta-m1');
    expect(open).toHaveBeenCalledWith('https://recoveryconnect.app/get-listed');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('offers no link for a Homegroups meeting', async () => {
    const {root, lines} = await card();
    expect(lines).not.toContain('Is this your group? Get it on Homegroups');
    expect(byTestID(root, 'external-cta-m1')).toHaveLength(0);
  });
});

describe('MeetingFinderScreen list', () => {
  it('renders a card per meeting in order', async () => {
    mockState.meetings = [meeting(), meeting({id: 'm2', name: 'Noon Group'})];
    const root = await render();
    const ids = root
      .findAll(
        n =>
          typeof n.props.testID === 'string' &&
          n.props.testID.startsWith('meeting-card-') &&
          !!n.props.onPress,
      )
      .map(n => n.props.testID);
    expect([...new Set(ids)]).toEqual(['meeting-card-m1', 'meeting-card-m2']);
  });

  it('keys rows by id and index, or by index alone with no id', async () => {
    mockState.meetings = [meeting()];
    const root = await render();
    const {keyExtractor} = root.findByType(FlatList).props;
    expect(keyExtractor({id: 'a'}, 0)).toBe('a-0');
    expect(keyExtractor({}, 3)).toBe('no-id-3');
  });
});
