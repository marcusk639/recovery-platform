/**
 * RegisterScreen step 3 (terms): the privacy copy, both checkboxes and their
 * links, and the agreement required before anything is sent.
 */
import {
  atStep3,
  button,
  buttonById,
  checkboxFor,
  flat,
  has,
  mockRegisterWithEmail,
  openURLSpy,
  press,
  setup,
  stepTitle,
  teardown,
  textNode,
  texts,
  touchable,
} from '../../../__tests__/registerScreenHarness';
import type {ReactTestInstance} from 'react-test-renderer';

beforeEach(setup);
afterEach(teardown);

const TERMS_ERROR = 'You must agree to the Terms of Service and Privacy Policy';
const create = (root: ReactTestInstance) =>
  press(buttonById(root, 'register-create-account-button'));
const terms = (root: ReactTestInstance) =>
  touchable(root, 'register-terms-checkbox');
const privacy = (root: ReactTestInstance) =>
  checkboxFor(root, 'Privacy Policy');
const box = (row: ReactTestInstance) => row.findAll(n => n.type === 'View')[1];
const checked = (row: ReactTestInstance) => ({
  mark: texts(row).includes('✓'),
  background: flat(box(row)).backgroundColor,
  border: flat(box(row)).borderColor,
});
const errorText = (root: ReactTestInstance) =>
  has(root, 'register-error-text')
    ? texts(root).filter(t => t === TERMS_ERROR)
    : [];

describe('step 3 content', () => {
  it('renders the privacy commitment copy', async () => {
    const root = await atStep3();
    expect(stepTitle(root)).toEqual(['Terms of Service & Privacy']);
    const all = texts(root);
    expect(all).toEqual(
      expect.arrayContaining([
        'Please review and accept our terms to complete registration.',
        'Our Commitment to Privacy',
        'Homegroups is designed with your privacy and anonymity in mind. We adhere to the traditions of 12-step programs in how we handle your personal information.',
        'What We Do:',
        "What We Don't Do:",
      ]),
    );
    expect(all).toContain(
      '• Store only the information you explicitly provide\n• Use first names or initials only by default\n• Provide granular privacy controls\n• Secure your communications with TLS encryption\n• Allow you to control who sees your recovery date',
    );
    expect(all).toContain(
      '• Sell your data to third parties\n• Integrate with social media\n• Track your location when not using the app\n• Reveal your identity to others without permission',
    );
  });

  it('starts with both boxes unticked and no error', async () => {
    const root = await atStep3();
    const blank = {mark: false, background: undefined, border: '#BDBDBD'};
    expect(checked(terms(root))).toEqual(blank);
    expect(checked(privacy(root))).toEqual(blank);
    expect(errorText(root)).toEqual([]);
  });

  it('shows enabled Back and Create Account buttons', async () => {
    const root = await atStep3();
    expect(button(root, 'Back').props.disabled).toBe(false);
    const createBtn = buttonById(root, 'register-create-account-button').props;
    expect(createBtn.title).toBe('Create Account');
    expect([createBtn.disabled, createBtn.loading]).toEqual([false, false]);
  });

  it('goes back to the profile step', async () => {
    const root = await atStep3();
    await press(button(root, 'Back'));
    expect(stepTitle(root)).toEqual(['Your Profile']);
  });
});

describe('checkboxes', () => {
  it('ticks and unticks each box on its own', async () => {
    const root = await atStep3();
    const on = {mark: true, background: '#2196F3', border: '#2196F3'};
    await press(terms(root));
    expect(checked(terms(root))).toEqual(on);
    expect(checked(privacy(root)).mark).toBe(false);
    await press(privacy(root));
    expect(checked(privacy(root))).toEqual(on);
    await press(terms(root));
    expect(checked(terms(root)).mark).toBe(false);
    expect(checked(privacy(root)).mark).toBe(true);
  });

  it('opens the terms page from its link without ticking', async () => {
    const root = await atStep3();
    await press(textNode(root, 'Terms of Service'));
    expect(openURLSpy.mock.calls).toEqual([
      ['https://recovery-connect-cad4b.web.app/terms'],
    ]);
    expect(checked(terms(root)).mark).toBe(false);
  });

  it('opens the privacy page from its link without ticking', async () => {
    const root = await atStep3();
    await press(textNode(root, 'Privacy Policy'));
    expect(openURLSpy.mock.calls).toEqual([
      ['https://recovery-connect-cad4b.web.app/privacy'],
    ]);
    expect(checked(privacy(root)).mark).toBe(false);
  });
});

describe('agreement gate', () => {
  it.each([
    ['neither', false, false],
    ['only the terms', true, false],
    ['only the privacy policy', false, true],
  ])('blocks with %s ticked', async (_label, t, p) => {
    const root = await atStep3();
    if (t) {
      await press(terms(root));
    }
    if (p) {
      await press(privacy(root));
    }
    await create(root);
    expect(errorText(root)).toEqual([TERMS_ERROR]);
    expect(flat(textNode(root, TERMS_ERROR)).color).toBe('#F44336');
    expect(mockRegisterWithEmail).not.toHaveBeenCalled();
  });

  it('clears the error once both are ticked', async () => {
    const root = await atStep3();
    await create(root);
    expect(errorText(root)).toEqual([TERMS_ERROR]);
    await press(terms(root));
    await press(privacy(root));
    expect(errorText(root)).toEqual([TERMS_ERROR]);
    await create(root);
    expect(errorText(root)).toEqual([]);
    expect(mockRegisterWithEmail).toHaveBeenCalledTimes(1);
  });

  it('keeps both ticks across a trip back to step 2', async () => {
    const root = await atStep3();
    await press(terms(root));
    await press(privacy(root));
    await press(button(root, 'Back'));
    await press(buttonById(root, 'register-continue-button'));
    expect(checked(terms(root)).mark).toBe(true);
    expect(checked(privacy(root)).mark).toBe(true);
  });

  it('keeps the terms error through step 2 validation', async () => {
    const root = await atStep3();
    await create(root);
    await press(button(root, 'Back'));
    await press(buttonById(root, 'register-continue-button'));
    expect(stepTitle(root)).toEqual(['Terms of Service & Privacy']);
    expect(errorText(root)).toEqual([TERMS_ERROR]);
  });
});
