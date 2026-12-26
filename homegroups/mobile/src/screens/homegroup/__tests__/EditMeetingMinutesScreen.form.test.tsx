/**
 * EditMeetingMinutesScreen: what the loaded form shows. Section titles,
 * field labels, placeholders, keyboard types, multiline areas, switch
 * labels, testIDs (Maestro and the op-log suite select by them) and the
 * selected-pill styling.
 */
import {
  render,
  setUp,
} from '../../../__tests__/editMeetingMinutesHarness';
import {
  has,
  input,
  inputs,
  pressID,
  pressText,
  pressableOf,
  styleOf,
  switches,
  textNodes,
  texts,
  treasuryInput,
} from '../../../__tests__/editMeetingMinutesQueries';

setUp();

describe('sections and labels', () => {
  it('shows every section title, label and button in order', async () => {
    const tree = await render();
    expect(texts(tree.root)).toEqual([
      'Meeting Info',
      'Chair',
      'Secretary',
      'Attendance Count',
      'Quorum met',
      'Opened at',
      'Closed at',
      'Opening prayer',
      'Closing prayer',
      'Treasury Report',
      'Opening Balance',
      '7th Tradition',
      'Expenses',
      'Closing Balance',
      'Prudent Reserve',
      'Notes',
      'Agenda Items',
      'Add Agenda Item',
      'Decisions / Votes',
      'Add Decision',
      'Next Meeting',
      'Location',
      'Announcements',
      'Save Draft',
    ]);
  });

  it('keeps the testIDs on the screen and its buttons', async () => {
    const tree = await render();
    [
      'edit-meeting-minutes-screen',
      'add-agenda-item-button',
      'add-decision-button',
      'save-minutes-button',
    ].forEach(id => expect(has(tree.root, id)).toBe(true));
  });

  it('shows three switches before any decision', async () => {
    const tree = await render();
    expect(switches(tree.root)).toHaveLength(3);
  });
});

describe('inputs', () => {
  it('uses the expected placeholders in screen order', async () => {
    const tree = await render();
    expect(inputs(tree.root).map(n => n.props.placeholder)).toEqual([
      'Chair name',
      'Secretary name',
      '0',
      '7:32 PM',
      '8:15 PM',
      '0.00',
      '0.00',
      '0.00',
      '0.00',
      '0.00',
      'Optional notes...',
      'Location...',
      'Any announcements...',
    ]);
    inputs(tree.root).forEach(n =>
      expect(n.props.placeholderTextColor).toBe('#9E9E9E'),
    );
  });

  it('uses a number pad for attendance and decimal pads for amounts', async () => {
    const tree = await render();
    expect(input(tree.root, '0').props.keyboardType).toBe('number-pad');
    (['opening', 'collection', 'expenses', 'closing', 'reserve'] as const)
      .map(w => treasuryInput(tree.root, w).props.keyboardType)
      .forEach(k => expect(k).toBe('decimal-pad'));
    expect(input(tree.root, 'Chair name').props.keyboardType).toBeUndefined();
  });

  it('makes the notes and announcements multiline', async () => {
    const tree = await render();
    expect(
      inputs(tree.root)
        .filter(n => n.props.multiline)
        .map(n => n.props.placeholder),
    ).toEqual(['Optional notes...', 'Any announcements...']);
  });

  it('adds number pads for each vote count', async () => {
    const tree = await render();
    await pressID(tree.root, 'add-decision-button');
    const votes = inputs(tree.root).filter(
      n => n.props.keyboardType === 'number-pad' && !n.props.placeholder,
    );
    expect(votes).toHaveLength(3);
  });
});

describe('outcome pills', () => {
  it('styles the selected pill and its text', async () => {
    const tree = await render();
    await pressID(tree.root, 'add-agenda-item-button');
    await pressText(tree.root, 'tabled');
    const pill = pressableOf(textNodes(tree.root, 'tabled')[0]);
    const other = pressableOf(textNodes(tree.root, 'voted')[0]);
    expect(styleOf(pill)).toMatchObject({
      backgroundColor: '#2196F3',
      borderColor: '#2196F3',
    });
    expect(styleOf(other)).toMatchObject({
      backgroundColor: '#FFFFFF',
      borderColor: '#E0E0E0',
    });
    expect(styleOf(textNodes(tree.root, 'tabled')[0])).toMatchObject({
      color: '#FFFFFF',
      fontWeight: '600',
    });
    expect(styleOf(textNodes(tree.root, 'voted')[0])).toMatchObject({
      color: '#757575',
    });
  });
});

describe('buttons', () => {
  it('shows the add and save icons', async () => {
    const tree = await render();
    const icons = tree.root
      .findAll(n => n.type === 'Icon')
      .map(n => n.props.name);
    expect(icons).toEqual(['plus', 'plus', 'content-save']);
  });

  it('adds a close icon per agenda item and decision', async () => {
    const tree = await render();
    await pressID(tree.root, 'add-agenda-item-button');
    await pressID(tree.root, 'add-decision-button');
    const icons = tree.root
      .findAll(n => n.type === 'Icon')
      .map(n => n.props.name);
    expect(icons).toEqual(['close', 'plus', 'close', 'plus', 'content-save']);
  });
});
