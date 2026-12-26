import {Share} from 'react-native';
import {
  asAdmin,
  asMember,
  callsTo,
  doc,
  generatePDF,
  GROUP_NAME,
  inputValue,
  logger,
  pressID,
  pressText,
  recent,
  recordFor,
  render,
  respond,
  seedMilestones,
  setOS,
  setUp,
  shareCalls,
  texts,
} from '../../../__tests__/groupMilestonesHarness';

setUp();

const NAME = 'Test Member A';
const SOBRIETY = '2000-01-01';

/** Everything handed to the logger or the console, as one string. */
function everythingLogged(consoleSpies: jest.SpyInstance[]) {
  const loggerCalls = Object.values(logger).flatMap(
    fn => (fn as jest.Mock).mock.calls,
  );
  const consoleCalls = consoleSpies.flatMap(spy => spy.mock.calls);
  return JSON.stringify(
    [...loggerCalls, ...consoleCalls].map(args =>
      args.map((a: unknown) => (a instanceof Error ? a.message : a)),
    ),
  );
}
const spyConsole = () =>
  (['log', 'info', 'warn', 'error', 'debug'] as const).map(m =>
    jest.spyOn(console, m).mockImplementation(() => {}),
  );

describe('GroupMilestonesScreen — sobriety dates stay out of view', () => {
  it('never shows a member’s sobriety date in the lists', async () => {
    asMember();
    seedMilestones({upcoming: [doc()], recent: [recent()]});
    const root = await render();
    expect(texts(root).join('|')).not.toMatch(/2000/);
  });

  it('shows the date only inside an admin’s record form', async () => {
    asAdmin();
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    expect(texts(root).join('|')).not.toMatch(/2000/);
    await pressID(root, 'upcoming-milestone-g1_uA');
    expect(inputValue(root, 'sobriety-date-input')).toBe(SOBRIETY);
  });

  it('lists a member who hides their date without revealing one', async () => {
    asAdmin();
    seedMilestones({upcoming: [doc({sobrietyDate: ''})]});
    const root = await render();
    await pressID(root, 'upcoming-milestone-g1_uA');
    expect(inputValue(root, 'sobriety-date-input')).toBe('');
    await pressID(root, 'record-milestone-submit');
    expect(callsTo('recordMilestone')[0]).not.toHaveProperty(
      'sobrietyDate',
      expect.anything(),
    );
  });
});

describe('GroupMilestonesScreen — nothing personal is logged', () => {
  it('logs nothing on a full record and share', async () => {
    const consoleSpies = spyConsole();
    asAdmin();
    seedMilestones({upcoming: [doc()], recent: [recent()]});
    const root = await render();
    await recordFor(root, 'g1_uA');
    await pressID(root, 'share-card-button');
    expect(everythingLogged(consoleSpies)).toBe('[]');
  });

  it('logs only fixed contexts and the error on every failure path', async () => {
    const consoleSpies = spyConsole();
    asAdmin();
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    respond('recordMilestone', () => Promise.reject(new Error('denied')));
    await recordFor(root, 'g1_uA');
    respond('recordMilestone', () => Promise.resolve({data: {}}));
    respond('getMilestones', () => Promise.reject(new Error('offline')));
    await pressID(root, 'record-milestone-submit');
    (generatePDF as jest.Mock).mockRejectedValue(new Error('pdf'));
    await pressID(root, 'share-card-button');

    expect(
      (logger.error as jest.Mock).mock.calls.map(c => [c[0], c[1].message]),
    ).toEqual([
      ['Error recording milestone', 'denied'],
      ['Error loading milestones', 'offline'],
      ['Error sharing anniversary card', 'pdf'],
    ]);
    const logged = everythingLogged(consoleSpies);
    expect(logged).not.toContain(NAME);
    expect(logged).not.toContain(SOBRIETY);
  });
});

describe('GroupMilestonesScreen — anonymous sharing', () => {
  it.each(['ios', 'android'] as const)(
    'keeps the name out of the %s share sheet and file name',
    async os => {
      setOS(os);
      asAdmin();
      seedMilestones({upcoming: [doc()]});
      const root = await render();
      await recordFor(root, 'g1_uA');
      await pressText(root, 'Share anonymously');
      await pressID(root, 'share-card-button');
      expect(JSON.stringify(shareCalls())).not.toContain(NAME);
      expect(
        (generatePDF as jest.Mock).mock.calls[0][0].fileName,
      ).not.toContain('Member');
      expect(Share.share).toHaveBeenCalledTimes(1);
    },
  );

  it('names the group, never the member, on an anonymous preview', async () => {
    asAdmin();
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    await recordFor(root, 'g1_uA');
    await pressText(root, 'Share anonymously');
    const preview = root.find(
      n => n.props.testID === 'share-card-modal' && n.props.visible,
    );
    expect(texts(preview)).toContain(`A Member of ${GROUP_NAME}`);
    expect(texts(preview)).not.toContain(NAME);
  });
});
