import {ReactTestInstance} from 'react-test-renderer';
import {
  act,
  alertCalls,
  asAdmin,
  byTestID,
  callsTo,
  chip,
  doc,
  flush,
  hasText,
  inputValue,
  isOpen,
  modal,
  pressChip,
  pressID,
  pressText,
  render,
  seedMilestones,
  setUp,
  texts,
  typeInto,
  useZone,
} from '../../../__tests__/groupMilestonesHarness';

setUp();

const LABELS = [
  '30 Days',
  '60 Days',
  '90 Days',
  '180 Days',
  '270 Days',
  '1 Year',
  '2 Years',
  '3 Years',
  '4 Years',
  '5 Years',
];
const selectedChips = (root: ReactTestInstance) =>
  LABELS.filter(label => chip(root, label).selected);

async function openFor(fields: Parameters<typeof doc>[0] = {}) {
  asAdmin();
  seedMilestones({upcoming: [doc(fields)]});
  const root = await render();
  await pressID(root, 'upcoming-milestone-g1_uA');
  return root;
}

describe('GroupMilestonesScreen — record modal from an upcoming row', () => {
  it('opens with the member, their sobriety date and next milestone', async () => {
    const root = await openFor({sobrietyDate: '2000-01-01T00:00:00.000Z'});
    expect(isOpen(root, 'record-milestone-modal')).toBe(true);
    expect(hasText(root, 'Record Milestone Chip')).toBe(true);
    expect(hasText(root, 'Test Member A')).toBe(true);
    expect(inputValue(root, 'sobriety-date-input')).toBe('2000-01-01');
    expect(inputValue(root, 'notes-input')).toBe('');
    expect(selectedChips(root)).toEqual(['1 Year']);
  });

  it.each([
    ['missing', undefined, '30 Days'],
    ['zero', 0, '30 Days'],
    ['90', 90, '90 Days'],
    ['730', 730, '2 Years'],
  ])('preselects from nextMilestoneDays %s', async (_l, days, label) => {
    const root = await openFor({nextMilestoneDays: days});
    expect(selectedChips(root)).toEqual([label]);
  });

  it('preselects nothing for a milestone that is not on the picker', async () => {
    const root = await openFor({nextMilestoneDays: 45});
    expect(selectedChips(root)).toEqual([]);
  });

  it('leaves the date empty for a member with no sobriety date', async () => {
    const root = await openFor({sobrietyDate: ''});
    expect(inputValue(root, 'sobriety-date-input')).toBe('');
  });

  it.each([
    ['a leap day', '2024-02-29T00:00:00.000Z', '2024-02-29'],
    ['a month end', '2023-04-30T23:59:59.000Z', '2023-04-30'],
    ['a date-only string', '2021-03-15', '2021-03-15'],
  ])('prefills %s as its UTC calendar date', async (_l, stored, shown) => {
    const root = await openFor({sobrietyDate: stored});
    expect(inputValue(root, 'sobriety-date-input')).toBe(shown);
  });

  it('prefills the UTC date, not the device date, east of UTC', async () => {
    useZone('Asia/Tokyo');
    const root = await openFor({sobrietyDate: '2025-03-19T16:00:00.000Z'});
    expect(inputValue(root, 'sobriety-date-input')).toBe('2025-03-19');
  });

  it('prefills the UTC date, not the device date, west of UTC', async () => {
    useZone('America/Los_Angeles');
    const root = await openFor({sobrietyDate: '2025-03-20T03:00:00.000Z'});
    expect(inputValue(root, 'sobriety-date-input')).toBe('2025-03-20');
  });

  it('throws on an unparseable stored date (pre-existing)', async () => {
    asAdmin();
    seedMilestones({upcoming: [doc({sobrietyDate: 'not a date'})]});
    const root = await render();
    const row = root.find(
      n =>
        n.props.testID === 'upcoming-milestone-g1_uA' &&
        typeof n.props.onPress === 'function',
    );
    expect(() => act(() => row.props.onPress())).toThrow(RangeError);
  });
});

describe('GroupMilestonesScreen — record modal from the add button', () => {
  it('opens blank: no member, no date, 30 days', async () => {
    asAdmin();
    const root = await render();
    await pressID(root, 'milestones-fab');
    expect(isOpen(root, 'record-milestone-modal')).toBe(true);
    expect(hasText(root, 'Test Member A')).toBe(false);
    expect(inputValue(root, 'sobriety-date-input')).toBe('');
    expect(selectedChips(root)).toEqual(['30 Days']);
  });

  it('clears what the last row left behind', async () => {
    const root = await openFor({nextMilestoneDays: 365});
    await typeInto(root, 'notes-input', 'Fake note');
    await pressText(root, 'Cancel');
    await pressID(root, 'milestones-fab');
    expect(texts(modal(root, 'record-milestone-modal'))).not.toContain(
      'Test Member A',
    );
    expect(inputValue(root, 'sobriety-date-input')).toBe('');
    expect(inputValue(root, 'notes-input')).toBe('');
    expect(selectedChips(root)).toEqual(['30 Days']);
  });

  it('asks for a member and date when both are missing', async () => {
    asAdmin();
    const root = await render();
    await pressID(root, 'milestones-fab');
    await pressID(root, 'record-milestone-submit');
    expect(alertCalls()).toEqual([
      ['Required', 'Please select a member and enter their sobriety date.'],
    ]);
    expect(callsTo('recordMilestone')).toEqual([]);
    expect(isOpen(root, 'record-milestone-modal')).toBe(true);
  });

  it('cannot find a member even with a date typed in', async () => {
    asAdmin();
    const root = await render();
    await pressID(root, 'milestones-fab');
    await typeInto(root, 'sobriety-date-input', '2001-02-03');
    await pressID(root, 'record-milestone-submit');
    expect(alertCalls()).toEqual([['Error', 'Could not determine member ID.']]);
    expect(callsTo('recordMilestone')).toEqual([]);
    expect(isOpen(root, 'record-milestone-modal')).toBe(true);
  });
});

describe('GroupMilestonesScreen — record modal controls', () => {
  it('lists the ten milestones in order', async () => {
    const root = await openFor();
    const chipTexts = modal(root, 'record-milestone-modal')
      .findAll(n => n.type === 'Text')
      .map(n => [n.props.children].flat().join(''))
      .filter(t => LABELS.includes(t));
    expect(chipTexts).toEqual(LABELS);
  });

  it('selects exactly the milestone pressed', async () => {
    const root = await openFor();
    await pressChip(root, '5 Years');
    expect(selectedChips(root)).toEqual(['5 Years']);
    await pressChip(root, '60 Days');
    expect(selectedChips(root)).toEqual(['60 Days']);
  });

  it('turns the selected chip label white', async () => {
    const root = await openFor();
    expect(chip(root, '1 Year').color).toBe('#FFFFFF');
    expect(chip(root, '30 Days').color).toBe('#8B6914');
  });

  it('shows the date format hint and placeholders', async () => {
    const root = await openFor();
    expect(hasText(root, '(YYYY-MM-DD)')).toBe(true);
    expect(hasText(root, 'Notes (optional)')).toBe(true);
    expect(byTestID(root, 'sobriety-date-input')[0].props.placeholder).toBe(
      'e.g. 2021-03-15',
    );
    expect(byTestID(root, 'notes-input')[0].props).toMatchObject({
      placeholder: 'Any notes about the chip ceremony...',
      multiline: true,
      numberOfLines: 3,
    });
  });

  it('closes on Cancel without recording', async () => {
    const root = await openFor();
    await pressText(root, 'Cancel');
    expect(isOpen(root, 'record-milestone-modal')).toBe(false);
    expect(callsTo('recordMilestone')).toEqual([]);
  });

  it('closes on the hardware back button', async () => {
    const root = await openFor();
    await act(async () => {
      modal(root, 'record-milestone-modal').props.onRequestClose();
      await flush();
    });
    expect(isOpen(root, 'record-milestone-modal')).toBe(false);
  });

  it('is a transparent sliding sheet', async () => {
    const root = await openFor();
    expect(modal(root, 'record-milestone-modal').props).toMatchObject({
      animationType: 'slide',
      transparent: true,
    });
  });
});
