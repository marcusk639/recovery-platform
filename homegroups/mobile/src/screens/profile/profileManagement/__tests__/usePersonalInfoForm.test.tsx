import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {PersonalInfoForm, usePersonalInfoForm} from '../usePersonalInfoForm';

// Covers what the screen suites cannot reach: the screen disables Save Name
// for a blank draft, so the hook's own empty-name guard never runs there.
const mockDispatch = jest.fn();
jest.mock('../../../../store', () => ({
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../../../../store/slices/authSlice', () => ({
  updateDisplayName: jest.fn(),
  updateSobrietyDate: jest.fn(),
  updateUserPhoneNumber: jest.fn(),
}));

let form!: PersonalInfoForm;
function Probe() {
  form = usePersonalInfoForm();
  return null;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  act(() => {
    renderer.create(<Probe />);
  });
});

afterEach(() => jest.restoreAllMocks());

it('refuses a blank name without dispatching', async () => {
  act(() => form.name.setValue('   '));
  await act(() => form.name.save());
  expect(Alert.alert).toHaveBeenCalledWith(
    'Error',
    'Display name cannot be empty',
  );
  expect(mockDispatch).not.toHaveBeenCalled();
});

it('syncs drafts from the document, keeping initial-only on', () => {
  act(() => form.syncFrom({displayName: 'S.', phoneNumber: null}, '+1555'));
  expect(form.name.value).toBe('S.');
  expect(form.name.useInitialOnly).toBe(true);
  expect(form.phone.value).toBe('+1555');
  act(() => form.syncFrom({displayName: 'Sam'}));
  expect(form.name.value).toBe('Sam');
  expect(form.name.useInitialOnly).toBe(true);
  expect(form.phone.value).toBe('');
});
