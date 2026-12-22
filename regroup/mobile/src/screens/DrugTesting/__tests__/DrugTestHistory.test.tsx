// The history screen scopes its queries to the house (#197).
import React from 'react';
import { render } from '@testing-library/react-native';
import DrugTestHistory from '../DrugTestHistory';

const mockUseGuestDrugTests = jest.fn((..._args: any[]): any => ({ data: [], isLoading: false }));
const mockUsePositiveTestCount = jest.fn((..._args: any[]): any => ({ data: 0, isLoading: false }));
jest.mock('../../../state/queries/drugTestQueries', () => ({
  useGuestDrugTests: (...args: any[]) => mockUseGuestDrugTests(...args),
  usePositiveTestCount: (...args: any[]) => mockUsePositiveTestCount(...args),
}));

const mockUseGuest = jest.fn((..._args: any[]): any => ({ data: undefined }));
jest.mock('../../../state/queries/guestQueries', () => ({
  useGuest: (...args: any[]) => mockUseGuest(...args),
}));

jest.mock('../../../components/rats-text/rats-text', () => {
  const { Text } = require('react-native');
  return ({ text, testID }: any) => <Text testID={testID}>{String(text ?? '')}</Text>;
});
jest.mock('../../../components/rats-loading-indicator/rats-loading-indicator', () => {
  const { View } = require('react-native');
  return () => <View testID="rats-loading-indicator" />;
});
jest.mock('../../../components/screen-header', () => {
  const { Text } = require('react-native');
  // ScreenHeader's title prop is `header`; `title` was dropped (#183 item 12).
  return ({ header }: any) => <Text testID="screen-header">{String(header)}</Text>;
});
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: { guestId: 'g1', houseId: 'h1' } }),
}));

describe('DrugTestHistory', () => {
  it("queries the resident's tests within the house (#197)", () => {
    render(<DrugTestHistory />);
    expect(mockUseGuestDrugTests).toHaveBeenCalledWith('h1', 'g1');
    expect(mockUsePositiveTestCount).toHaveBeenCalledWith('h1', 'g1');
  });

  it('titles its header "Test History"', () => {
    const { getByTestId } = render(<DrugTestHistory />);
    expect(getByTestId('screen-header').props.children).toBe('Test History');
  });

  // M5: the history says whose it is (staff only, behind the staff guard).
  it("names the resident whose history it is", () => {
    mockUseGuest.mockReturnValue({ data: { id: 'g1', firstName: 'Rae', lastName: 'Resident' } });
    const { getByTestId } = render(<DrugTestHistory />);
    expect(getByTestId('drug-test-history-resident').props.children).toBe('Rae Resident');
    expect(mockUseGuest).toHaveBeenCalledWith('g1');
  });

  it('shows no name line until the resident has loaded', () => {
    mockUseGuest.mockReturnValue({ data: undefined });
    const { queryByTestId } = render(<DrugTestHistory />);
    expect(queryByTestId('drug-test-history-resident')).toBeNull();
  });
});
