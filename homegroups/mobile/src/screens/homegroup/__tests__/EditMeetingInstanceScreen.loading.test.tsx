/**
 * EditMeetingInstanceScreen: the loading state, fetching a missing instance,
 * the header title, and filling the form from the stored instance.
 */
import {
  dispatchedTypes,
  fetchUpcomingMeetingInstances,
  hasInput,
  hasText,
  makeInstance,
  mockDispatch,
  mockInstances,
  mockNavigation,
  mockRouteParams,
  render,
  rerender,
  saveButton,
  setInstance,
  setUp,
  switchFor,
  texts,
  typeInto,
  valueOf,
} from '../../../__tests__/editMeetingInstanceHarness';

setUp();

describe('before the instance is in the store', () => {
  beforeEach(() => setInstance(undefined));

  it('shows only the spinner and the loading text', async () => {
    const tree = await render();

    expect(texts(tree.root)).toEqual(['Loading meeting instance...']);
    const spinner = tree.root.findAll(n => n.type === 'ActivityIndicator');
    expect(spinner.length).toBe(1);
    expect(spinner[0].props).toMatchObject({size: 'large', color: '#2196F3'});
    expect(saveButton(tree.root) === undefined).toBe(true);
  });

  it("fetches the route group's upcoming instances once", async () => {
    await render();

    expect(fetchUpcomingMeetingInstances).toHaveBeenCalledTimes(1);
    expect(fetchUpcomingMeetingInstances).toHaveBeenCalledWith('g1');
    expect(dispatchedTypes()).toEqual(['meetings/fetchUpcomingInstances']);
  });

  it('uses the groupId from the route', async () => {
    mockRouteParams.groupId = 'g-other';
    await render();

    expect(fetchUpcomingMeetingInstances).toHaveBeenCalledWith('g-other');
  });

  it('titles the header with the fallback', async () => {
    await render();

    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      title: 'Edit Meeting Instance',
    });
  });

  it('selects the instance by the route instanceId', async () => {
    mockInstances.other = makeInstance({id: 'other'});
    const tree = await render();

    expect(hasText(tree.root, 'Loading meeting instance...')).toBe(true);
  });

  it('fills the form once the instance arrives', async () => {
    const tree = await render();
    setInstance(makeInstance({locationName: 'Late Hall'}));
    await rerender(tree);

    expect(valueOf(tree.root, 'Building name, room number, etc.')).toBe(
      'Late Hall',
    );
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      title: 'Test Meeting',
    });
    expect(fetchUpcomingMeetingInstances).toHaveBeenCalledTimes(1);
  });
});

describe('with the instance in the store', () => {
  it('does not fetch', async () => {
    await render();

    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it("titles the header with the instance's name", async () => {
    await render();

    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      title: 'Test Meeting',
    });
  });

  it('falls back to the default title for an empty name', async () => {
    setInstance(makeInstance({name: ''}));
    await render();

    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      title: 'Edit Meeting Instance',
    });
  });

  it('renders the sections and labels in order', async () => {
    const tree = await render();

    expect(texts(tree.root)).toEqual([
      'Date & Time',
      'Jan 20, 2027',
      '1:00 PM',
      'Location',
      'Online Meeting',
      'Location Name',
      'Address',
      'City',
      'State',
      'ZIP Code',
      'Status',
      'Cancel This Meeting',
      'Make This Meeting Public',
      'Visible to users outside your group',
      'Special Notice',
      'Save Changes',
    ]);
  });

  it('fills the in-person fields from the instance', async () => {
    const tree = await render();

    expect(valueOf(tree.root, 'Building name, room number, etc.')).toBe(
      'Test Hall',
    );
    expect(valueOf(tree.root, 'Street address')).toBe('1 Example Way');
    expect(valueOf(tree.root, 'City')).toBe('Sampleton');
    expect(valueOf(tree.root, 'State')).toBe('ZZ');
    expect(valueOf(tree.root, 'ZIP')).toBe('00000');
    expect(
      valueOf(tree.root, 'Any special notes for this meeting instance'),
    ).toBe('notice-fake');
    expect(hasInput(tree.root, 'https://...')).toBe(false);
  });

  it('sets the switches from the instance', async () => {
    setInstance(makeInstance({isCancelled: true, isPublic: true}));
    const tree = await render();

    expect(switchFor(tree.root, 'Online Meeting').props.value).toBe(false);
    expect(switchFor(tree.root, 'Cancel This Meeting').props.value).toBe(true);
    expect(switchFor(tree.root, 'Make This Meeting Public').props.value).toBe(
      true,
    );
  });

  it('fills the online fields for an online instance', async () => {
    setInstance(makeInstance({isOnline: true}));
    const tree = await render();

    expect(switchFor(tree.root, 'Online Meeting').props.value).toBe(true);
    expect(valueOf(tree.root, 'https://...')).toBe('https://example.invalid/m');
    expect(
      valueOf(tree.root, 'Additional information for online meeting'),
    ).toBe('online-notes-fake');
    expect(hasInput(tree.root, 'Street address')).toBe(false);
  });

  it('shows missing and null fields as empty and off', async () => {
    setInstance({
      id: 'i1',
      scheduledAt: new Date('2027-01-20T19:00:00.000Z'),
      link: null,
      onlineNotes: null,
      instanceNotice: null,
      isPublic: null,
    });
    const tree = await render();

    for (const p of [
      'Building name, room number, etc.',
      'Street address',
      'City',
      'State',
      'ZIP',
      'Any special notes for this meeting instance',
    ]) {
      expect(valueOf(tree.root, p)).toBe('');
    }
    for (const label of [
      'Online Meeting',
      'Cancel This Meeting',
      'Make This Meeting Public',
    ]) {
      expect(switchFor(tree.root, label).props.value).toBe(false);
    }
  });

  it('resets unsaved edits when the store hands a new instance object', async () => {
    const tree = await render();
    await typeInto(tree.root, 'City', 'Edited');
    setInstance(makeInstance({city: 'Fresh'}));
    await rerender(tree);

    expect(valueOf(tree.root, 'City')).toBe('Fresh');
  });

  it('keeps unsaved edits across a re-render with the same instance', async () => {
    const tree = await render();
    await typeInto(tree.root, 'City', 'Edited');
    await rerender(tree);

    expect(valueOf(tree.root, 'City')).toBe('Edited');
  });

  it('renders the whole form for any signed-in user (no role check)', async () => {
    const tree = await render();

    expect(saveButton(tree.root).props.disabled).toBe(false);
    expect(hasInput(tree.root, 'Street address')).toBe(true);
  });
});
