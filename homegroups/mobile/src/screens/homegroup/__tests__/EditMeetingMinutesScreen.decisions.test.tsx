/**
 * EditMeetingMinutesScreen: the Decisions / Votes section. Adding decisions,
 * the topic and motion inputs, vote counts (parsed as integers, blank or
 * junk as 0), the Passed switch, removing, and what each sends on save.
 */
import {
  RECORD,
  fullRecord,
  render,
  savedPayloads,
  seedDoc,
  setUp,
} from '../../../__tests__/editMeetingMinutesHarness';
import {
  input,
  inputs,
  press,
  pressID,
  removeButtons,
  switches,
  texts,
  toggle,
  type,
  voteInputs,
} from '../../../__tests__/editMeetingMinutesQueries';

setUp();

const add = (root: Parameters<typeof pressID>[0]) =>
  pressID(root, 'add-decision-button');
const save = (root: Parameters<typeof pressID>[0]) =>
  pressID(root, 'save-minutes-button');
const topics = (root: Parameters<typeof inputs>[0]) =>
  inputs(root)
    .filter(n => n.props.placeholder === 'Topic')
    .map(n => n.props.value);
const MOTION = 'It was moved by... and seconded by... that...';
const BLANK = {
  topic: '',
  motionText: '',
  movedBy: '',
  secondedBy: '',
  voteFor: 0,
  voteAgainst: 0,
  voteAbstain: 0,
  passed: true,
};

describe('adding', () => {
  it('shows the section and add button with no decisions', async () => {
    const tree = await render();
    expect(texts(tree.root)).toEqual(
      expect.arrayContaining(['Decisions / Votes', 'Add Decision']),
    );
    expect(voteInputs(tree.root)).toHaveLength(0);
  });

  it('adds a blank decision that passes by default', async () => {
    const tree = await render();
    await add(tree.root);
    expect(texts(tree.root)).toEqual(
      expect.arrayContaining(['Decision 1', 'For', 'Against', 'Abstain']),
    );
    expect(texts(tree.root)).toContain('Passed');
    expect(input(tree.root, 'Topic').props.value).toBe('');
    expect(input(tree.root, MOTION).props.multiline).toBe(true);
    expect(voteInputs(tree.root).map(n => n.props.value)).toEqual([
      '0',
      '0',
      '0',
    ]);
    expect(switches(tree.root)[3].props.value).toBe(true);

    await save(tree.root);
    expect(savedPayloads()[0].minutes.decisions).toEqual([BLANK]);
  });

  it('numbers decisions and appends after loaded ones', async () => {
    seedDoc(RECORD, fullRecord());
    const tree = await render();
    await add(tree.root);
    expect(texts(tree.root)).toEqual(
      expect.arrayContaining(['Decision 1', 'Decision 2']),
    );
    expect(topics(tree.root)).toEqual(['Test Topic 1', '']);
  });
});

describe('editing', () => {
  it('sends the topic, motion, votes and passed flag', async () => {
    const tree = await render();
    await add(tree.root);
    await type(input(tree.root, 'Topic'), 'Test Topic 2');
    await type(input(tree.root, MOTION), 'Test motion 2');
    const [voteFor, voteAgainst, voteAbstain] = voteInputs(tree.root);
    await type(voteFor, '7');
    await type(voteAgainst, '2');
    await type(voteAbstain, '1');
    await toggle(switches(tree.root)[3], false);
    expect(voteInputs(tree.root).map(n => n.props.value)).toEqual([
      '7',
      '2',
      '1',
    ]);
    expect(switches(tree.root)[3].props.value).toBe(false);

    await save(tree.root);
    expect(savedPayloads()[0].minutes.decisions).toEqual([
      {
        ...BLANK,
        topic: 'Test Topic 2',
        motionText: 'Test motion 2',
        voteFor: 7,
        voteAgainst: 2,
        voteAbstain: 1,
        passed: false,
      },
    ]);
  });

  it.each([
    ['', 0, '0'],
    ['abc', 0, '0'],
    ['4x', 4, '4'],
    ['2.9', 2, '2'],
    ['-3', -3, '-3'],
  ])('parses a vote count %p as %p (shown as %p)', async (typed, sent, shown) => {
    const tree = await render();
    await add(tree.root);
    await type(voteInputs(tree.root)[1], typed);
    expect(voteInputs(tree.root)[1].props.value).toBe(shown);
    await save(tree.root);
    expect(savedPayloads()[0].minutes.decisions[0].voteAgainst).toBe(sent);
  });

  it('edits only the decision whose input changed', async () => {
    const tree = await render();
    await add(tree.root);
    await add(tree.root);
    await type(input(tree.root, 'Topic', 1), 'Second');
    await type(voteInputs(tree.root)[3], '9');
    await toggle(switches(tree.root)[4], false);
    await save(tree.root);
    const [first, second] = savedPayloads()[0].minutes.decisions;
    expect(first).toEqual(BLANK);
    expect(second).toEqual({
      ...BLANK,
      topic: 'Second',
      voteFor: 9,
      passed: false,
    });
  });

  it('keeps stored movers and seconders it has no inputs for', async () => {
    seedDoc(RECORD, fullRecord());
    const tree = await render();
    await type(input(tree.root, 'Topic'), 'Renamed');
    await save(tree.root);
    expect(savedPayloads()[0].minutes.decisions[0]).toMatchObject({
      topic: 'Renamed',
      movedBy: 'Test Mover',
      secondedBy: 'Test Seconder',
    });
  });
});

describe('removing', () => {
  it('removes the pressed decision and renumbers the rest', async () => {
    const tree = await render();
    await add(tree.root);
    await add(tree.root);
    await add(tree.root);
    await type(input(tree.root, 'Topic', 0), 'A');
    await type(input(tree.root, 'Topic', 1), 'B');
    await type(input(tree.root, 'Topic', 2), 'C');

    await press(removeButtons(tree.root)[1]);
    expect(topics(tree.root)).toEqual(['A', 'C']);
    expect(texts(tree.root)).not.toContain('Decision 3');

    await save(tree.root);
    expect(
      savedPayloads()[0].minutes.decisions.map((d: {topic: string}) => d.topic),
    ).toEqual(['A', 'C']);
  });

  it('removes decisions independently of agenda items', async () => {
    const tree = await render();
    await pressID(tree.root, 'add-agenda-item-button');
    await add(tree.root);
    // Remove buttons run agenda first, then decisions.
    await press(removeButtons(tree.root)[1]);
    await save(tree.root);
    expect(savedPayloads()[0].minutes.decisions).toEqual([]);
    expect(savedPayloads()[0].minutes.agendaItems).toHaveLength(1);
  });
});
