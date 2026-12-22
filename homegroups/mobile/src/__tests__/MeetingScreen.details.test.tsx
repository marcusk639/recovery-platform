import {Linking} from 'react-native';
import type {ReactTestInstance} from 'react-test-renderer';
import {
  DEVICE,
  act,
  byTestID,
  captureLogs,
  dispatched,
  flush,
  has,
  meeting,
  mockChildProps,
  mockDispatch,
  mockNavigate,
  ok,
  press,
  pressText,
  render,
  resetState,
  setUp,
  texts,
  visible,
} from './meetingScreenHarness';
import type {Meeting} from '../types';

// Characterization tests: pin the meeting-details modal (contents, join link,
// directions, group lookup and create-group navigation) before the split.
setUp();

let openURL: jest.SpyInstance;
beforeEach(() => {
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});

async function openDetails(
  m: Partial<Meeting>,
  extra: Parameters<typeof resetState>[0] = {},
) {
  resetState({meetings: [m], reduxLocation: DEVICE, ...extra});
  const root = await render();
  mockDispatch.mockClear();
  await act(async () => {
    byTestID(root, `meeting-card-${m.id || m.name}`)[0].props.onPress();
    await flush();
  });
  return root;
}

const details = (root: ReactTestInstance, id: string) =>
  texts(byTestID(root, `meeting-details-modal-${id}`)[1]);

describe('MeetingScreen — details modal', () => {
  it('is closed with no meeting until a card is pressed', async () => {
    resetState({meetings: [meeting()]});
    const root = await render();
    expect(visible(root, 'meeting-details-modal-undefined')).toBe(false);
  });

  it('shows an in-person meeting with distance, directions and Create Group', async () => {
    const m = meeting({lat: 40, lng: -74, location: 'Church Hall'});
    const root = await openDetails(m);
    expect(visible(root, 'meeting-details-modal-m1')).toBe(true);
    expect(details(root, 'm1')).toEqual([
      'Meeting Details',
      '✕',
      'Sunrise Group',
      'Time:',
      'Monday at 7:00 PM',
      'Location:',
      'Church Hall',
      '1 Main St\nSpringfield, IL, 62701',
      'Type:',
      'AA',
      'Distance:',
      '52.9 mi from your location',
      'Create Group',
      'Get Directions',
    ]);
    expect(has(root, 'meeting-details-join-link-button')).toBe(false);
    expect(dispatched('groups/fetchById')).toEqual([]);
  });

  it('opens Apple Maps at the meeting for directions', async () => {
    const root = await openDetails(meeting({lat: 40, lng: -74}));
    pressText(root, 'Get Directions');
    expect(openURL).toHaveBeenCalledWith('maps:0,0?q=Sunrise Group@40,-74');
  });

  it('falls back to the name, then a placeholder, for the location name', async () => {
    const named = await openDetails(meeting());
    expect(details(named, 'm1')[6]).toBe('Sunrise Group');
    const unnamed = await openDetails(meeting({id: 'u', name: ''}));
    expect(details(unnamed, 'u')).toContain('Location name not specified');
  });

  it('shows an online meeting with its join link and notes', async () => {
    const m = meeting({
      online: true,
      link: 'https://zoom.example/j/1',
      onlineNotes: 'Password 1234',
      lat: 40,
      lng: -74,
      dataAsOf: '2024-03-15',
    });
    const root = await openDetails(m);
    expect(details(root, 'm1')).toEqual([
      'Meeting Details',
      '✕',
      'Sunrise Group',
      'Time:',
      'Monday at 7:00 PM',
      'Location:',
      'Online Meeting',
      'Join Meeting',
      'Password 1234',
      'Type:',
      'AA',
      'Listing data from Mar 2024',
      'Distance:',
      '52.9 mi from your location',
      'Create Group',
    ]);
    press(root, 'meeting-details-join-link-button');
    expect(openURL).toHaveBeenCalledWith('https://zoom.example/j/1');
  });

  // React Native throws "Text strings must be rendered within a <Text>"
  // for a bare string or number outside <Text>; the test renderer doesn't.
  const bareTextOutsideText = (root: ReactTestInstance) =>
    root
      .findAll(n => typeof n.type === 'string' && n.type !== 'Text')
      .flatMap(n => n.children.filter(c => typeof c !== 'object'))
      .map(String);

  it.each([
    ['latitude', {lat: 0, lng: -74}],
    ['longitude', {lat: 51.5, lng: 0}],
  ])('opens a meeting at %s 0 without a bare 0 outside <Text>', async (_, at) => {
    const m = meeting({id: 'zero', ...at});
    const root = await openDetails(m);
    expect(bareTextOutsideText(byTestID(root, 'meeting-details-modal-zero')[1])).toEqual([]);
    expect(details(root, 'zero')).not.toContain('Get Directions');
    expect(details(root, 'zero')).not.toContain('Distance:');
  });

  it('hides the join button for an online meeting without a link', async () => {
    const root = await openDetails(meeting({online: true, link: null}));
    expect(has(root, 'meeting-details-join-link-button')).toBe(false);
  });

  it('measures distance from the device even after choosing another place', async () => {
    const root = await openDetails(meeting({lat: 40, lng: -74}));
    press(root, 'meeting-details-close-button');
    press(root, 'meetings-location-button');
    act(() =>
      mockChildProps.LocationPicker.onLocationSelect({
        address: 'Far away',
        latitude: 10,
        longitude: 10,
      }),
    );
    expect(texts(byTestID(root, 'meeting-card-m1')[0])).toContain('52.9 mi');
  });

  it('Create Group goes to CreateGroup under Home with the meeting, then closes', async () => {
    const m = meeting();
    const root = await openDetails(m);
    press(root, 'meeting-details-create-group-button');
    expect(mockNavigate).toHaveBeenCalledWith('Home', {
      screen: 'CreateGroup',
      params: {meeting: m},
    });
    expect(visible(root, 'meeting-details-modal-m1')).toBe(false);
  });

  it('close and back both hide it', async () => {
    const root = await openDetails(meeting());
    press(root, 'meeting-details-close-button');
    expect(visible(root, 'meeting-details-modal-m1')).toBe(false);
    press(root, 'meeting-card-m1');
    act(() =>
      byTestID(root, 'meeting-details-modal-m1')[0].props.onRequestClose(),
    );
    expect(visible(root, 'meeting-details-modal-m1')).toBe(false);
  });
});

describe('MeetingScreen — details for a meeting with a group', () => {
  const grouped = meeting({groupId: 'g1'});

  it('fetches the group on open and shows its name, without Create Group', async () => {
    const root = await openDetails(grouped, {
      groups: {g1: {id: 'g1', name: 'Tuesday Homegroup'}},
    });
    expect(dispatched('groups/fetchById')).toEqual(['g1']);
    expect(details(root, 'm1').slice(2, 5)).toEqual([
      'Sunrise Group',
      'Group:',
      'Tuesday Homegroup',
    ]);
    expect(has(root, 'meeting-details-create-group-button')).toBe(false);
  });

  it('shows no group line while the group is not in the store', async () => {
    const root = await openDetails(grouped);
    expect(details(root, 'm1')).not.toContain('Group:');
  });

  it('fetches again each time the modal reopens', async () => {
    const root = await openDetails(grouped);
    press(root, 'meeting-details-close-button');
    await act(async () => {
      byTestID(root, 'meeting-card-m1')[0].props.onPress();
      await flush();
    });
    expect(dispatched('groups/fetchById')).toEqual(['g1', 'g1']);
  });

  it('logs a failed group fetch and keeps the modal open', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('offline');
    mockDispatch.mockImplementation(action =>
      action.type === 'groups/fetchById'
        ? {unwrap: () => Promise.reject(failure)}
        : ok,
    );
    const root = await openDetails(grouped);
    expect(log).toHaveBeenCalledWith(expect.any(String), failure);
    expect(visible(root, 'meeting-details-modal-m1')).toBe(true);
  });

  it('does not report a skipped (already fresh) group fetch as an error', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const skipped = Object.assign(new Error('skipped'), {
      name: 'ConditionError',
    });
    mockDispatch.mockImplementation(action =>
      action.type === 'groups/fetchById'
        ? {unwrap: () => Promise.reject(skipped)}
        : ok,
    );
    await openDetails(grouped);
    expect(dispatched('groups/fetchById')).toEqual(['g1']);
    expect(log).not.toHaveBeenCalled();
  });

  it('logs the thunk rejection string and keeps the modal open', async () => {
    const {logged} = captureLogs();
    mockDispatch.mockImplementation(action =>
      action.type === 'groups/fetchById'
        ? {unwrap: () => Promise.reject('Group not found')}
        : ok,
    );
    const root = await openDetails(grouped);
    expect(dispatched('groups/fetchById')).toEqual(['g1']);
    expect(logged('Group not found')).toBe(true);
    expect(visible(root, 'meeting-details-modal-m1')).toBe(true);
  });
});
