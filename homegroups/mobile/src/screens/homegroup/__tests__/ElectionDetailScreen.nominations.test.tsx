/**
 * ElectionDetailScreen characterization: the nominations-open phase. Who is
 * listed, the self-nomination form and the nominateForElection callable.
 */
import {TextInput} from 'react-native';
import {act} from 'react-test-renderer';
import {
  alerts,
  baseElection,
  failNext,
  flush,
  getOpLog,
  holdLoads,
  nominee,
  READ,
  renderScreen,
  resetHarness,
  seedDoc,
} from '../../../__tests__/electionDetailHarness';
import {
  byTestID,
  flat,
  hasText,
  isDisabled,
  press,
  spinners,
  textNode,
  texts,
} from '../../../__tests__/electionDetailQueries';

beforeEach(() => resetHarness());
afterEach(() => jest.restoreAllMocks());

const NOMINATE = 'nominate-self-button';
const nominateCall = (data: Record<string, unknown>) => ({
  op: 'call',
  path: 'nominateForElection',
  data,
});

const typeStatement = async (
  tree: {root: import('react-test-renderer').ReactTestInstance},
  text: string,
) => {
  await act(async () => {
    tree.root.findByType(TextInput).props.onChangeText(text);
  });
};

describe('nominee list', () => {
  it('counts and lists the nominees who have not withdrawn', async () => {
    const tree = await renderScreen(
      baseElection({
        nominees: [
          nominee('n-a'),
          nominee('n-b', {withdrawn: true}),
          nominee('n-c', {withdrawn: false}),
        ],
      }),
    );

    expect(hasText(tree.root, 'Nominees (2)')).toBe(true);
    expect(hasText(tree.root, 'Nominee A')).toBe(true);
    expect(hasText(tree.root, 'Nominee B')).toBe(false);
    expect(hasText(tree.root, 'Nominee C')).toBe(true);
  });

  it.each([
    ['an empty list', []],
    ['only withdrawn nominees', [nominee('n-a', {withdrawn: true})]],
  ])('says "No nominees yet." for %s', async (_label, nominees) => {
    const tree = await renderScreen(baseElection({nominees}));

    expect(hasText(tree.root, 'Nominees (0)')).toBe(true);
    expect(hasText(tree.root, 'No nominees yet.')).toBe(true);
  });

  it('treats a missing nominees field as no nominees', async () => {
    const rest: Record<string, unknown> = baseElection();
    delete rest.nominees;
    const tree = await renderScreen(rest);

    expect(hasText(tree.root, 'Nominees (0)')).toBe(true);
    expect(hasText(tree.root, 'No nominees yet.')).toBe(true);
  });

  it('marks nominees put forward by someone else, without naming them', async () => {
    const tree = await renderScreen(
      baseElection({
        nominees: [nominee('n-a'), nominee('n-b', {nominatedBy: 'n-a'})],
      }),
    );

    expect(texts(tree.root).filter(t => t === 'Nominated by someone')).toEqual(
      ['Nominated by someone'],
    );
    // Climb from B's name to its info block: it holds B's marker line.
    let info = textNode(tree.root, 'Nominee B').parent!;
    while (info.findAll(n => n.type === 'Text').length < 2) {
      info = info.parent!;
    }
    expect(texts(info)).toEqual(['Nominee B', 'Nominated by someone']);
  });

  it('quotes a statement of candidacy and skips an empty one', async () => {
    const tree = await renderScreen(
      baseElection({
        nominees: [
          nominee('n-a', {nomineeStatement: 'Happy to serve'}),
          nominee('n-b', {nomineeStatement: ''}),
        ],
      }),
    );

    expect(hasText(tree.root, '"Happy to serve"')).toBe(true);
    expect(texts(tree.root).filter(t => t.startsWith('"'))).toHaveLength(1);
  });

  it('shows an account icon per nominee', async () => {
    const tree = await renderScreen();
    const icons = tree.root.findAll(n => n.type === 'Icon');

    expect(icons.map(i => [i.props.name, i.props.size, i.props.color])).toEqual(
      [
        ['account-circle', 32, '#757575'],
        ['account-circle', 32, '#757575'],
      ],
    );
  });
});

describe('who can nominate themselves', () => {
  it('offers the statement box and button to a member not yet nominated', async () => {
    const tree = await renderScreen();
    const input = tree.root.findByType(TextInput);

    expect(input.props.placeholder).toBe('Optional: statement of candidacy...');
    expect(input.props.placeholderTextColor).toBe('#9E9E9E');
    expect(input.props.multiline).toBe(true);
    expect(input.props.value).toBe('');
    expect(hasText(tree.root, 'Nominate Myself')).toBe(true);
    expect(byTestID(tree.root, NOMINATE)).toHaveLength(1);
  });

  it('hides the form once I am a (non-withdrawn) nominee', async () => {
    const tree = await renderScreen(
      baseElection({nominees: [nominee('n-a'), nominee('me')]}),
    );

    expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
    expect(byTestID(tree.root, NOMINATE)).toHaveLength(0);
  });

  it('offers the form again after I withdrew', async () => {
    const tree = await renderScreen(
      baseElection({nominees: [nominee('me', {withdrawn: true})]}),
    );

    expect(byTestID(tree.root, NOMINATE)).toHaveLength(1);
  });

  it('still shows the button when signed out, but pressing it does nothing', async () => {
    resetHarness({uid: null});
    const tree = await renderScreen();

    expect(byTestID(tree.root, NOMINATE)).toHaveLength(1);
    await press(tree.root, NOMINATE);
    expect(getOpLog()).toEqual([READ]);
    expect(alerts()).toEqual([]);
  });
});

describe('nominating', () => {
  it('calls nominateForElection with my uid and the trimmed statement', async () => {
    const tree = await renderScreen();
    await typeStatement(tree, '   I will serve  ');
    await press(tree.root, NOMINATE);

    expect(getOpLog()).toEqual([
      READ,
      nominateCall({
        electionId: 'e1',
        nomineeUserId: 'me',
        nomineeStatement: 'I will serve',
      }),
      READ,
    ]);
  });

  it.each([
    ['empty', ''],
    ['whitespace-only', '  \n '],
  ])('sends no statement when it is %s', async (_label, text) => {
    const tree = await renderScreen();
    await typeStatement(tree, text);
    await press(tree.root, NOMINATE);

    const call = getOpLog()[1];
    expect(call.path).toBe('nominateForElection');
    expect(call.data!.nomineeStatement).toBeUndefined();
    expect(call.data!.nomineeUserId).toBe('me');
  });

  it('confirms, reloads and clears the statement on success', async () => {
    const tree = await renderScreen();
    await typeStatement(tree, 'Statement');
    seedDoc(
      'group_elections/e1',
      baseElection({nominees: [nominee('n-a'), nominee('me')]}),
    );
    await press(tree.root, NOMINATE);

    expect(alerts()).toEqual([['Success', 'You have been nominated.']]);
    expect(hasText(tree.root, 'Nominees (2)')).toBe(true);
    expect(byTestID(tree.root, NOMINATE)).toHaveLength(0);
  });

  it('clears the statement box after a success that leaves the form visible', async () => {
    const tree = await renderScreen();
    await typeStatement(tree, 'Statement');
    await press(tree.root, NOMINATE);

    expect(tree.root.findByType(TextInput).props.value).toBe('');
  });

  it('alerts the server message, keeps the statement and does not reload', async () => {
    const tree = await renderScreen();
    await typeStatement(tree, 'Keep me');
    failNext('call', new Error('Nominations are closed'), 'nominateForElection');
    await press(tree.root, NOMINATE);

    expect(alerts()).toEqual([['Error', 'Nominations are closed']]);
    expect(getOpLog()).toHaveLength(2);
    expect(tree.root.findByType(TextInput).props.value).toBe('Keep me');
    expect(hasText(tree.root, 'Nominate Myself')).toBe(true);
  });

  it('falls back to "Failed to nominate." without a message', async () => {
    const tree = await renderScreen();
    failNext('call', {}, 'nominateForElection');
    await press(tree.root, NOMINATE);

    expect(alerts()).toEqual([['Error', 'Failed to nominate.']]);
  });

  it('spins and disables the button while the reload is in flight', async () => {
    const tree = await renderScreen();
    const gate = holdLoads();
    await act(async () => {
      byTestID(tree.root, NOMINATE)[0].props.onClick();
      await flush();
    });

    const button = byTestID(tree.root, NOMINATE)[0];
    expect(isDisabled(button)).toBe(true);
    const [spinner] = spinners(button);
    expect([spinner.props.size, spinner.props.color]).toEqual([
      'small',
      '#FFFFFF',
    ]);
    expect(hasText(tree.root, 'Nominate Myself')).toBe(false);

    await gate.release();
    const after = byTestID(tree.root, NOMINATE)[0];
    expect(isDisabled(after)).toBe(false);
    expect(hasText(tree.root, 'Nominate Myself')).toBe(true);
  });

  it('styles the statement box and the blue nominate button', async () => {
    const tree = await renderScreen();

    expect(flat(tree.root.findByType(TextInput))).toMatchObject({
      borderColor: '#E0E0E0',
      minHeight: 60,
      backgroundColor: '#FAFAFA',
    });
    expect(flat(byTestID(tree.root, NOMINATE)[0])).toMatchObject({
      backgroundColor: '#2196F3',
      borderRadius: 8,
    });
  });
});
