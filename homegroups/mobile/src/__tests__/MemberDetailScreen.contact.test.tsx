import {Linking} from 'react-native';
import {
  alertSpy,
  fakeMember,
  logger,
  pressText,
  render,
  resetState,
  setPlatform,
  setUp,
  texts,
} from './memberDetailHarness';

// Characterization tests: pin the phone section (shown only with consent),
// its formatting, and the Call / Text deep links and their failure alerts.
// Numbers are 555-01xx fictional numbers.
setUp();

const canOpen = () => Linking.canOpenURL as jest.Mock;
const openURL = () => Linking.openURL as jest.Mock;

async function renderWithPhone(
  phoneNumber: unknown,
  showPhoneNumber: unknown = true,
) {
  resetState({member: fakeMember({phoneNumber, showPhoneNumber})});
  return (await render()).root;
}

describe('MemberDetailScreen — phone section visibility', () => {
  it('shows the label, number and both actions when shared', async () => {
    const t = texts(await renderWithPhone('5555550100'));
    const i = t.indexOf('Phone Number');
    expect(t.slice(i, i + 4)).toEqual([
      'Phone Number',
      '(555) 555-0100',
      'Call',
      'Text',
    ]);
  });

  it.each([false, null, 0, ''])(
    'hides the section when showPhoneNumber is %p',
    async show => {
      const t = texts(await renderWithPhone('5555550100', show));
      expect(t).not.toContain('Phone Number');
      expect(t).not.toContain('Call');
    },
  );

  it.each([undefined, ''])(
    'hides the section without a number (%p)',
    async n => {
      const t = texts(await renderWithPhone(n));
      expect(t).not.toContain('Phone Number');
    },
  );
});

describe('MemberDetailScreen — phone formatting', () => {
  it.each([
    ['5555550100', '(555) 555-0100'],
    ['555-555-0100', '(555) 555-0100'],
    ['(555) 555.0100', '(555) 555-0100'],
    ['+1 555 555 0100', '+1 555 555 0100'],
    ['555-0100', '555-0100'],
    ['ext only', 'ext only'],
  ])('shows %p as %p', async (raw, shown) => {
    const t = texts(await renderWithPhone(raw));
    expect(t[t.indexOf('Phone Number') + 1]).toBe(shown);
  });
});

describe('MemberDetailScreen — Call', () => {
  it('opens a tel: link with the digits only', async () => {
    await pressText(await renderWithPhone('+1 (555) 555-0100'), 'Call');
    expect(canOpen().mock.calls).toEqual([['tel:15555550100']]);
    expect(openURL().mock.calls).toEqual([['tel:15555550100']]);
    expect(alertSpy()).not.toHaveBeenCalled();
  });

  it('alerts when calls are not supported', async () => {
    canOpen().mockResolvedValue(false);
    await pressText(await renderWithPhone('5555550100'), 'Call');
    expect(openURL()).not.toHaveBeenCalled();
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Phone calls are not supported on this device'],
    ]);
  });

  it('logs and alerts when the support check fails', async () => {
    const err = new Error('no');
    canOpen().mockRejectedValue(err);
    await pressText(await renderWithPhone('5555550100'), 'Call');
    expect((logger.error as jest.Mock).mock.calls).toEqual([
      ['Error initiating phone call', err],
    ]);
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Could not initiate phone call'],
    ]);
  });

  it('logs and alerts when opening the link fails', async () => {
    const err = new Error('open');
    openURL().mockRejectedValue(err);
    await pressText(await renderWithPhone('5555550100'), 'Call');
    expect((logger.error as jest.Mock).mock.calls).toEqual([
      ['Error initiating phone call', err],
    ]);
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Could not initiate phone call'],
    ]);
  });
});

describe('MemberDetailScreen — Text', () => {
  it('opens sms:<digits> on iOS', async () => {
    setPlatform('ios');
    await pressText(await renderWithPhone('555-555-0100'), 'Text');
    expect(canOpen().mock.calls).toEqual([['sms:5555550100']]);
    expect(openURL().mock.calls).toEqual([['sms:5555550100']]);
  });

  it('opens sms:<digits>?body= on Android', async () => {
    setPlatform('android');
    await pressText(await renderWithPhone('555-555-0100'), 'Text');
    expect(canOpen().mock.calls).toEqual([['sms:5555550100?body=']]);
    expect(openURL().mock.calls).toEqual([['sms:5555550100?body=']]);
  });

  it('alerts when SMS is not supported', async () => {
    canOpen().mockResolvedValue(false);
    await pressText(await renderWithPhone('5555550100'), 'Text');
    expect(openURL()).not.toHaveBeenCalled();
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'SMS is not supported on this device'],
    ]);
  });

  it('logs and alerts when the support check fails', async () => {
    const err = new Error('no');
    canOpen().mockRejectedValue(err);
    await pressText(await renderWithPhone('5555550100'), 'Text');
    expect((logger.error as jest.Mock).mock.calls).toEqual([
      ['Error opening SMS app', err],
    ]);
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Could not open messaging app'],
    ]);
  });

  it('logs and alerts when opening the link fails', async () => {
    const err = new Error('open');
    openURL().mockRejectedValue(err);
    await pressText(await renderWithPhone('5555550100'), 'Text');
    expect((logger.error as jest.Mock).mock.calls).toEqual([
      ['Error opening SMS app', err],
    ]);
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Could not open messaging app'],
    ]);
  });
});
