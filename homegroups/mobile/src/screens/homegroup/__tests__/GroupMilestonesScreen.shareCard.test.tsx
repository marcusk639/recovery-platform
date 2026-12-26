import {ReactTestInstance} from 'react-test-renderer';
import {
  act,
  alertCalls,
  asAdmin,
  doc,
  flush,
  generateAnniversaryCardHTML,
  generatePDF,
  GROUP_NAME,
  isOpen,
  logger,
  modal,
  pressChip,
  pressID,
  pressText,
  recordFor,
  render,
  seedMilestones,
  setNow,
  setOS,
  setUp,
  shareCalls,
  texts,
} from '../../../__tests__/groupMilestonesHarness';
import {Share} from 'react-native';

setUp();

const NOW = '2026-06-15T12:00:00.000Z';

async function recorded() {
  setNow(NOW);
  asAdmin();
  seedMilestones({upcoming: [doc()]});
  const root = await render();
  await recordFor(root, 'g1_uA');
  return root;
}
const card = (root: ReactTestInstance) =>
  texts(modal(root, 'share-card-modal'));
const checkbox = (root: ReactTestInstance) =>
  modal(root, 'share-card-modal').find(
    n => n.type === 'Icon' && /^checkbox-/.test(n.props.name),
  ).props.name;
const toggleAnonymous = (root: ReactTestInstance) =>
  pressText(root, 'Share anonymously');

describe('GroupMilestonesScreen — anniversary card preview', () => {
  it('previews the group, milestone and member', async () => {
    const root = await recorded();
    expect(card(root)).toEqual([
      'Share Anniversary Card',
      GROUP_NAME,
      'CELEBRATING',
      '1 Year',
      'OF RECOVERY',
      'Test Member A',
      'Share anonymously',
      'Skip',
      'Share Card',
    ]);
    expect(checkbox(root)).toBe('checkbox-blank-outline');
  });

  it('previews the milestone that was recorded', async () => {
    setNow(NOW);
    asAdmin();
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    await pressID(root, 'upcoming-milestone-g1_uA');
    await pressChip(root, '90 Days');
    await pressID(root, 'record-milestone-submit');
    expect(card(root)).toContain('90 Days');
  });

  it('hides the name when shared anonymously, and back', async () => {
    const root = await recorded();
    await toggleAnonymous(root);
    expect(checkbox(root)).toBe('checkbox-marked');
    expect(card(root)).toContain(`A Member of ${GROUP_NAME}`);
    expect(card(root)).not.toContain('Test Member A');
    await toggleAnonymous(root);
    expect(checkbox(root)).toBe('checkbox-blank-outline');
    expect(card(root)).toContain('Test Member A');
  });

  it('remembers the anonymous choice for the next chip', async () => {
    const root = await recorded();
    await toggleAnonymous(root);
    await pressText(root, 'Skip');
    await recordFor(root, 'g1_uA');
    expect(checkbox(root)).toBe('checkbox-marked');
  });

  it('closes on Skip without sharing', async () => {
    const root = await recorded();
    await pressText(root, 'Skip');
    expect(isOpen(root, 'share-card-modal')).toBe(false);
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('closes on the hardware back button', async () => {
    const root = await recorded();
    await act(async () => {
      modal(root, 'share-card-modal').props.onRequestClose();
      await flush();
    });
    expect(isOpen(root, 'share-card-modal')).toBe(false);
  });

  it('is a transparent fading dialog', async () => {
    const root = await recorded();
    expect(modal(root, 'share-card-modal').props).toMatchObject({
      animationType: 'fade',
      transparent: true,
    });
  });
});

describe('GroupMilestonesScreen — sharing the card', () => {
  it('builds the card from the recorded chip', async () => {
    const root = await recorded();
    await pressID(root, 'share-card-button');
    expect(generateAnniversaryCardHTML).toHaveBeenCalledTimes(1);
    expect(generateAnniversaryCardHTML).toHaveBeenCalledWith(
      GROUP_NAME,
      'Test Member A',
      365,
      new Date(NOW),
      false,
    );
  });

  it('builds an anonymous card when asked', async () => {
    const root = await recorded();
    await toggleAnonymous(root);
    await pressID(root, 'share-card-button');
    expect((generateAnniversaryCardHTML as jest.Mock).mock.calls[0][4]).toBe(
      true,
    );
  });

  it('renders the PDF to Documents and shares a file URL on iOS', async () => {
    setOS('ios');
    const root = await recorded();
    await pressID(root, 'share-card-button');
    expect(generatePDF).toHaveBeenCalledWith({
      html: '<html>card</html>',
      fileName: 'Test_Group__1_365day_anniversary',
      directory: 'Documents',
    });
    expect(shareCalls()).toStrictEqual([
      {
        title: '1 Year of Recovery',
        url: 'file:///docs/card.pdf',
        message: undefined,
      },
    ]);
    expect(isOpen(root, 'share-card-modal')).toBe(true);
  });

  it('renders to Downloads and shares the path with a message on Android', async () => {
    setOS('android');
    const root = await recorded();
    await pressID(root, 'share-card-button');
    expect((generatePDF as jest.Mock).mock.calls[0][0].directory).toBe(
      'Downloads',
    );
    expect(shareCalls()).toStrictEqual([
      {
        title: '1 Year of Recovery',
        url: '/docs/card.pdf',
        message: 'Celebrating 1 Year of Recovery!',
      },
    ]);
  });

  it('names the file after the milestone picked', async () => {
    setNow(NOW);
    asAdmin();
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    await pressID(root, 'upcoming-milestone-g1_uA');
    await pressChip(root, '30 Days');
    await pressID(root, 'record-milestone-submit');
    await pressID(root, 'share-card-button');
    expect((generatePDF as jest.Mock).mock.calls[0][0].fileName).toBe(
      'Test_Group__1_30day_anniversary',
    );
    expect(shareCalls()[0].title).toBe('30 Days of Recovery');
  });

  it.each([
    ['no file path', {filePath: ''}],
    ['no result', null],
  ])('shares nothing, silently, when the PDF has %s', async (_l, result) => {
    (generatePDF as jest.Mock).mockResolvedValue(result);
    const root = await recorded();
    await pressID(root, 'share-card-button');
    expect(shareCalls()).toEqual([]);
    expect(alertCalls()).toEqual([['Success', '1 Year milestone recorded!']]);
  });

  it('alerts and logs when the PDF cannot be made', async () => {
    const failure = new Error('pdf');
    (generatePDF as jest.Mock).mockRejectedValue(failure);
    const root = await recorded();
    await pressID(root, 'share-card-button');
    expect(alertCalls()).toContainEqual([
      'Error',
      'Failed to generate anniversary card.',
    ]);
    expect(logger.error).toHaveBeenCalledWith(
      'Error sharing anniversary card',
      failure,
    );
    expect(shareCalls()).toEqual([]);
  });

  it('alerts and logs when the share sheet fails', async () => {
    const failure = new Error('share');
    (Share.share as jest.Mock).mockRejectedValue(failure);
    const root = await recorded();
    await pressID(root, 'share-card-button');
    expect(alertCalls()).toContainEqual([
      'Error',
      'Failed to generate anniversary card.',
    ]);
    expect(logger.error).toHaveBeenCalledWith(
      'Error sharing anniversary card',
      failure,
    );
  });

  it('can share the same card twice', async () => {
    const root = await recorded();
    await pressID(root, 'share-card-button');
    await pressID(root, 'share-card-button');
    expect(shareCalls()).toHaveLength(2);
  });
});
