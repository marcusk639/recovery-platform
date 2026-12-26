/**
 * EditMeetingMinutesScreen: the header title (the meeting date in the
 * device's zone) and the header Save button, including which edits the
 * header Save sees. The header is registered by an effect that re-runs only
 * when `saving`, chair, secretary or attendance change, so the header Save
 * keeps the handler from that moment; these specs pin that as it is.
 */
import {
  GROUP_ID,
  MEETING_ID,
  act,
  holdCalls,
  lastOptions,
  mockRouteParams,
  mockSetOptions,
  render,
  renderHeaderRight,
  renderPending,
  savedPayloads,
  setUp,
  settle,
} from '../../../__tests__/editMeetingMinutesHarness';
import {
  byID,
  has,
  input,
  isSpinning,
  pressAndLeave,
  pressID,
  switches,
  texts,
  toggle,
  treasuryInput,
  type,
  useZone,
} from '../../../__tests__/editMeetingMinutesQueries';

setUp();

describe('title', () => {
  it.each([
    ['UTC', 'Record Minutes — Nov 2, 2026'],
    ['Asia/Tokyo', 'Record Minutes — Nov 2, 2026'],
    ['America/Chicago', 'Record Minutes — Nov 1, 2026'],
  ])('formats the meeting date in the device zone (%s)', async (zone, title) => {
    useZone(zone);
    await render();
    expect(lastOptions().title).toBe(title);
  });

  it('rolls back across a year boundary west of UTC', async () => {
    useZone('America/Chicago');
    mockRouteParams.meetingDate = Date.UTC(2027, 0, 1, 2, 0);
    await render();
    expect(lastOptions().title).toBe('Record Minutes — Dec 31, 2026');
  });

  it('rolls forward east of UTC', async () => {
    useZone('Asia/Tokyo');
    mockRouteParams.meetingDate = Date.UTC(2026, 11, 31, 16, 0);
    await render();
    expect(lastOptions().title).toBe('Record Minutes — Jan 1, 2027');
  });

  it('sets the title while the minutes are still loading', async () => {
    useZone('UTC');
    renderPending();
    expect(mockSetOptions).toHaveBeenCalled();
    expect(lastOptions().title).toBe('Record Minutes — Nov 2, 2026');
    await settle();
  });
});

describe('header Save button', () => {
  it('shows Save and saves with the current fields', async () => {
    const tree = await render();
    await type(input(tree.root, 'Chair name'), 'Test Chair A');
    const header = renderHeaderRight();
    const button = header.findAll(
      n => n.props.testID === 'save-minutes-header-button',
    )[0];
    expect(texts(header)).toEqual(['Save']);
    expect(button.props.disabled).toBe(false);

    await pressID(header, 'save-minutes-header-button');
    expect(savedPayloads()).toHaveLength(1);
    expect(savedPayloads()[0]).toMatchObject({
      businessMeetingId: MEETING_ID,
      groupId: GROUP_ID,
      minutes: {chair: 'Test Chair A'},
    });
  });

  it('shows a spinner and disables itself while saving', async () => {
    const tree = await render();
    const release = holdCalls();
    await pressAndLeave(byID(tree.root, 'save-minutes-button'));

    const header = renderHeaderRight();
    const button = header.findAll(
      n => n.props.testID === 'save-minutes-header-button',
    )[0];
    expect(button.props.disabled).toBe(true);
    expect(isSpinning(header)).toBe(true);
    expect(texts(header)).not.toContain('Save');

    await release();
    const after = renderHeaderRight();
    expect(isSpinning(after)).toBe(false);
    expect(texts(after)).toEqual(['Save']);
  });

  it('re-registers the header when chair, secretary or attendance change', async () => {
    const tree = await render();
    const before = mockSetOptions.mock.calls.length;
    await type(input(tree.root, 'Chair name'), 'A');
    expect(mockSetOptions.mock.calls.length).toBe(before + 1);
    await type(input(tree.root, 'Secretary name'), 'B');
    expect(mockSetOptions.mock.calls.length).toBe(before + 2);
    await type(input(tree.root, '0'), '7');
    expect(mockSetOptions.mock.calls.length).toBe(before + 3);
  });

  it('does not re-register the header for the other fields', async () => {
    const tree = await render();
    const before = mockSetOptions.mock.calls.length;
    await type(input(tree.root, '7:32 PM'), '7:00 PM');
    await type(treasuryInput(tree.root, 'opening'), '10');
    await toggle(switches(tree.root)[0], true);
    await type(input(tree.root, 'Location...'), 'Test Room');
    await pressID(tree.root, 'add-agenda-item-button');
    await pressID(tree.root, 'add-decision-button');
    expect(mockSetOptions.mock.calls.length).toBe(before);
  });

  it('saves the other fields as they were at the last header registration', async () => {
    const tree = await render();
    await type(input(tree.root, 'Chair name'), 'Test Chair A');
    await type(input(tree.root, '7:32 PM'), '7:00 PM');
    await type(treasuryInput(tree.root, 'opening'), '10');
    await toggle(switches(tree.root)[0], true);
    await type(input(tree.root, 'Any announcements...'), 'Test note');

    await pressID(renderHeaderRight(), 'save-minutes-header-button');
    const {minutes} = savedPayloads()[0];
    expect(minutes.chair).toBe('Test Chair A');
    expect(minutes.openedAt).toBeUndefined();
    expect(minutes.treasuryReport).toBeUndefined();
    expect(minutes.memberQuorum).toBe(false);
    expect(minutes.announcements).toBeUndefined();
  });

  it('picks up the other fields once a tracked field changes again', async () => {
    const tree = await render();
    await type(input(tree.root, '7:32 PM'), '7:00 PM');
    await type(input(tree.root, 'Chair name'), 'Test Chair A');

    await pressID(renderHeaderRight(), 'save-minutes-header-button');
    expect(savedPayloads()[0].minutes.openedAt).toBe('7:00 PM');
  });

  it('matches the bottom Save Draft button when nothing untracked changed', async () => {
    const tree = await render();
    await type(input(tree.root, 'Secretary name'), 'Test Secretary B');
    await pressID(renderHeaderRight(), 'save-minutes-header-button');
    await act(async () => {});
    await pressID(tree.root, 'save-minutes-button');
    const [fromHeader, fromBottom] = savedPayloads();
    expect(fromHeader).toEqual(fromBottom);
    expect(has(tree.root, 'save-minutes-button')).toBe(true);
  });
});
