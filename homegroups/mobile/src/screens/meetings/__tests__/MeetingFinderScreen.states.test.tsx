/**
 * MeetingFinderScreen content states: the first-load spinner, the empty list
 * and its three messages, and the List | Map toggle with the map's region and
 * markers.
 */
import {
  AUSTIN,
  byTestID,
  flatStyle,
  has,
  meeting,
  mockGetCurrentPosition,
  mockNavigate,
  mockState,
  noFix,
  pickPlace,
  press,
  render,
  rerender,
  setOS,
  setUp,
  texts,
} from '../../../__tests__/meetingFinderHarness';
import type {ReactTestInstance} from 'react-test-renderer';

setUp();
beforeEach(() => setOS('ios'));

const region = (root: ReactTestInstance) =>
  root.find(n => n.type === 'MapView').props.region;
const markers = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Marker').map(n => n.props);

describe('MeetingFinderScreen loading', () => {
  it('shows the spinner, not the list, on the first load', async () => {
    mockState.status = 'loading';
    const root = await render();
    expect(has(root, 'meeting-finder-loader')).toBe(true);
    expect(texts(root)).toContain('Finding meetings...');
    expect(has(root, 'meeting-finder-list')).toBe(false);
  });

  it('keeps the list while reloading with meetings listed', async () => {
    mockState.status = 'loading';
    mockState.meetings = [meeting()];
    const root = await render();
    expect(has(root, 'meeting-finder-loader')).toBe(false);
    expect(has(root, 'meeting-card-m1')).toBe(true);
  });

  it('shows the spinner over the map too on the first load', async () => {
    const root = await render();
    await press(root, 'toggle-map');
    rerender({status: 'loading'});
    expect(has(root, 'meeting-finder-loader')).toBe(true);
    expect(root.findAll(n => n.type === 'MapView')).toHaveLength(0);
  });

  it.each(['idle', 'failed'] as const)(
    'shows the list, not the spinner, when %s',
    async status => {
      mockState.status = status;
      const root = await render();
      expect(has(root, 'meeting-finder-loader')).toBe(false);
      expect(has(root, 'meeting-finder-list')).toBe(true);
    },
  );
});

describe('MeetingFinderScreen empty list', () => {
  it('suggests adjusting filters when searching near a location', async () => {
    const root = await render();
    expect(texts(root)).toContain('No Meetings Found');
    expect(texts(root)).toContain('Try adjusting your filters or location.');
    expect(has(root, 'meeting-finder-choose-location')).toBe(false);
  });

  it('offers to choose a place when there is no location', async () => {
    mockGetCurrentPosition.mockImplementation(noFix);
    const root = await render();
    expect(texts(root)).toContain('Choose a place to find meetings near it.');
    expect(texts(root)).toContain('Choose a location');
    expect(has(root, 'meeting-finder-choose-location')).toBe(true);
  });

  it('reports a load error over the location hint', async () => {
    mockState.error = 'boom';
    mockGetCurrentPosition.mockImplementation(noFix);
    const root = await render();
    expect(texts(root)).toContain('Error loading meetings.');
    expect(texts(root)).not.toContain(
      'Choose a place to find meetings near it.',
    );
    // The choose button depends on the location only.
    expect(has(root, 'meeting-finder-choose-location')).toBe(true);
  });

  it('drops the choose button once a place is picked', async () => {
    mockGetCurrentPosition.mockImplementation(noFix);
    const root = await render();
    await press(root, 'meeting-finder-choose-location');
    await pickPlace();
    expect(has(root, 'meeting-finder-choose-location')).toBe(false);
    expect(texts(root)).toContain('Try adjusting your filters or location.');
  });

  it('does not render the raw error text', async () => {
    mockState.error = 'internal: secret detail';
    const root = await render();
    expect(texts(root)).not.toContain('internal: secret detail');
  });
});

describe('MeetingFinderScreen list | map toggle', () => {
  it('starts on the list with List highlighted', async () => {
    const root = await render();
    expect(has(root, 'meeting-finder-list')).toBe(true);
    expect(flatStyle(root, 'toggle-list')).toMatchObject({
      backgroundColor: '#2196F3',
    });
    expect(flatStyle(root, 'toggle-map')).toMatchObject({
      backgroundColor: '#FFFFFF',
    });
  });

  it('switches to the map and back', async () => {
    const root = await render();
    await press(root, 'toggle-map');
    expect(has(root, 'meeting-finder-list')).toBe(false);
    expect(has(root, 'meeting-finder-map')).toBe(true);
    expect(flatStyle(root, 'toggle-map')).toMatchObject({
      backgroundColor: '#2196F3',
    });
    await press(root, 'toggle-list');
    expect(has(root, 'meeting-finder-map')).toBe(false);
    expect(has(root, 'meeting-finder-list')).toBe(true);
  });

  it('colours the toggle icons by the active mode', async () => {
    const root = await render();
    const iconOf = (id: string) =>
      byTestID(root, id)[0].findAll(n => n.type === 'Icon')[0].props;
    expect(iconOf('toggle-list')).toMatchObject({
      name: 'format-list-bulleted',
      color: '#FFFFFF',
    });
    expect(iconOf('toggle-map')).toMatchObject({
      name: 'map-outline',
      color: '#757575',
    });
  });

  it('waits for a location before drawing the map', async () => {
    mockGetCurrentPosition.mockImplementation(() => {});
    const root = await render();
    await press(root, 'toggle-map');
    expect(texts(root)).toContain('Getting your location...');
    expect(root.findAll(n => n.type === 'MapView')).toHaveLength(0);
  });

  it('centres the map on the device location', async () => {
    const root = await render();
    await press(root, 'toggle-map');
    expect(region(root)).toEqual({
      latitude: 40,
      longitude: -75,
      latitudeDelta: 0.1,
      longitudeDelta: 0.1,
    });
    const map = root.find(n => n.type === 'MapView').props;
    expect(map.showsUserLocation).toBe(true);
    expect(map.showsMyLocationButton).toBe(true);
  });

  it('centres the map on a stored location', async () => {
    mockState.reduxLocation = {lat: 5, lng: 6};
    const root = await render();
    await press(root, 'toggle-map');
    expect(region(root)).toMatchObject({latitude: 5, longitude: 6});
  });

  it('re-centres the open map on a picked place', async () => {
    const root = await render();
    await press(root, 'toggle-map');
    await press(root, 'meeting-finder-location-chip');
    await pickPlace();
    expect(region(root)).toMatchObject({
      latitude: AUSTIN.latitude,
      longitude: AUSTIN.longitude,
    });
  });

  it('draws a marker for each meeting with coordinates', async () => {
    mockState.meetings = [
      meeting({lat: 40.1, lng: -75.1}),
      meeting({id: 'm2', lat: undefined, lng: undefined}),
      meeting({id: 'm3', name: 'Noon', day: undefined, lat: 41, lng: -74}),
    ];
    const root = await render();
    await press(root, 'toggle-map');
    const all = markers(root);
    expect(all.map(m => m.coordinate)).toEqual([
      {latitude: 40.1, longitude: -75.1},
      {latitude: 41, longitude: -74},
    ]);
    expect(all.map(m => [m.title, m.description])).toEqual([
      ['Sunrise Group', 'Monday at 7:00 PM'],
      ['Noon', '7:00 PM'],
    ]);
  });

  it('draws no marker for a meeting missing either coordinate', async () => {
    mockState.meetings = [
      meeting({lat: 40.1, lng: undefined}),
      meeting({id: 'm2', lat: undefined, lng: -75.1}),
    ];
    const root = await render();
    await press(root, 'toggle-map');
    expect(markers(root)).toEqual([]);
  });

  it('opens the meeting from a marker callout', async () => {
    mockState.meetings = [meeting({lat: 40.1, lng: -75.1})];
    const root = await render();
    await press(root, 'toggle-map');
    markers(root)[0].onCalloutPress();
    expect(mockNavigate).toHaveBeenCalledWith('MeetingDetail', {
      meetingId: 'm1',
      groupId: 'g1',
      source: 'recoveryconnect',
    });
  });
});
