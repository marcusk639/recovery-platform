/**
 * GroupConscienceScreen: an open vote's card. Results stay hidden; the
 * signed-in member's own choice (votes[uid]) is marked and named.
 */
import {
  mockState,
  openVote,
  render,
  setUp,
} from '../../../__tests__/groupConscienceHarness';
import {
  bareStrings,
  has,
  one,
  styleOf,
  textsIn,
} from '../../../__tests__/groupConscienceQueries';

setUp();

const card = async (fields: Record<string, unknown> = {}) => {
  mockState.votes = [openVote(fields)];
  const tree = await render();
  return {tree, card: one(tree.root, 'vote-v1')};
};

const radioInners = (node: ReturnType<typeof one>) =>
  node.findAll(
    n =>
      n.type === 'View' &&
      styleOf(n).width === 10 &&
      styleOf(n).backgroundColor === '#2196F3',
  );

describe('card content', () => {
  it('shows badge, title, prompt, options and the hidden-results note', async () => {
    const {card: c} = await card({description: 'Fixture description'});
    const t = textsIn(c, 'vote-v1');
    expect(t[0]).toBe('OPEN');
    expect(t).toContain('Fixture proposal A');
    expect(t).toContain('Fixture description');
    expect(t).toContain('Cast your vote:');
    expect(t).toContain('Results hidden until vote is closed');
    expect(has(c, 'option-v1-Yes')).toBe(true);
    expect(has(c, 'option-v1-No')).toBe(true);
    expect(has(c, 'option-v1-Abstain')).toBe(true);
    expect(t.some(t2 => /\d+ \(\d+%\)/.test(t2))).toBe(false);
  });

  it('renders the options in their stored order', async () => {
    const {card: c} = await card({options: ['Later', 'Now']});
    expect(
      c
        .findAll(
          n => typeof n.type === 'string' && /^option-/.test(n.props.testID),
        )
        .map(n => n.props.testID),
    ).toEqual(['option-v1-Later', 'option-v1-Now']);
    expect(textsIn(c, 'option-v1-Later')).toEqual(['Later']);
  });

  it('omits an empty description', async () => {
    const {card: c} = await card({description: ''});
    expect(textsIn(c, 'vote-v1')).toEqual([
      'OPEN',
      expect.any(String),
      'Fixture proposal A',
      'Cast your vote:',
      'Yes',
      'No',
      'Abstain',
      'Results hidden until vote is closed',
    ]);
  });
});

describe('quorum line', () => {
  it('shows the required quorum', async () => {
    const {card: c} = await card({quorumRequired: 4});
    expect(textsIn(c, 'vote-v1')).toContain('Quorum required: 4 votes');
  });

  it('says "1 votes" for a quorum of one', async () => {
    const {card: c} = await card({quorumRequired: 1});
    expect(textsIn(c, 'vote-v1')).toContain('Quorum required: 1 votes');
  });

  it.each([0, undefined, null])(
    'hides the line for quorumRequired %p, rendering no bare value',
    async quorumRequired => {
      const {tree, card: c} = await card({quorumRequired});
      expect(
        textsIn(c, 'vote-v1').some(t => t.startsWith('Quorum required')),
      ).toBe(false);
      expect(bareStrings(tree.root)).toEqual([]);
    },
  );
});

describe('my vote', () => {
  it('marks nothing before the member votes', async () => {
    const {card: c} = await card({votes: {'user-other': 'Yes'}});
    expect(radioInners(c)).toHaveLength(0);
    expect(textsIn(c, 'vote-v1').some(t => t.startsWith('Your vote'))).toBe(
      false,
    );
    expect(styleOf(one(c, 'option-v1-Yes')).borderColor).toBe('#E0E0E0');
  });

  it("marks and names the member's own choice only", async () => {
    const {card: c} = await card({
      votes: {'user-1': 'No', 'user-other': 'Yes'},
    });
    const no = one(c, 'option-v1-No');
    expect(styleOf(no)).toMatchObject({
      borderColor: '#2196F3',
      backgroundColor: '#E3F2FD',
    });
    expect(styleOf(one(c, 'option-v1-Yes')).backgroundColor).toBe('#FFFFFF');
    expect(radioInners(no)).toHaveLength(1);
    expect(radioInners(c)).toHaveLength(1);
    const label = no.findAll(n => n.type === 'Text')[0];
    expect(styleOf(label)).toMatchObject({
      color: '#1565C0',
      fontWeight: '600',
    });
    expect(textsIn(c, 'vote-v1')).toContain(
      'Your vote: No (tap another option to change)',
    );
  });

  it('marks nothing when signed out', async () => {
    mockState.currentUser = null;
    const {card: c} = await card({votes: {'user-1': 'No'}});
    expect(radioInners(c)).toHaveLength(0);
    expect(textsIn(c, 'vote-v1').some(t => t.startsWith('Your vote'))).toBe(
      false,
    );
  });

  it('copes with a vote document that has no votes map', async () => {
    const {card: c} = await card({votes: undefined});
    expect(radioInners(c)).toHaveLength(0);
    expect(has(c, 'option-v1-Yes')).toBe(true);
  });

  it('names a stored choice even if it is no longer an option', async () => {
    const {card: c} = await card({votes: {'user-1': 'Retired option'}});
    expect(radioInners(c)).toHaveLength(0);
    expect(textsIn(c, 'vote-v1')).toContain(
      'Your vote: Retired option (tap another option to change)',
    );
  });

  it('shows no "Your vote" line for an empty-string choice', async () => {
    const {tree, card: c} = await card({votes: {'user-1': ''}});
    expect(textsIn(c, 'vote-v1').some(t => t.startsWith('Your vote'))).toBe(
      false,
    );
    expect(bareStrings(tree.root)).toEqual([]);
  });
});

describe('controls at rest', () => {
  it('enables every option and shows no spinner', async () => {
    const {card: c} = await card({votes: {'user-1': 'Yes'}});
    for (const id of ['option-v1-Yes', 'option-v1-No', 'option-v1-Abstain']) {
      const pressable = c.findAll(
        n => n.props.testID === id && n.props.onPress,
      )[0];
      expect(pressable.props.disabled).toBe(false);
    }
    expect(c.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(0);
  });
});
