// PaymentDashboard: the "Add evidence" action on a disputed rent payment
// (disputes PR 3b). Owners and managers only, and only on a payment whose
// dispute still awaits Regroup's answer (listPaymentDisputeEvidence).

// ─── useSelectedHouse mock ────────────────────────────────────────────────────
const mockUseSelectedHouse = jest.fn();

jest.mock('../../../hooks/useSelectedHouse', () => ({
  useSelectedHouse: () => mockUseSelectedHouse(),
}));

// Stub useFocusEffect so the screen can run outside a NavigationContainer.
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
}));

import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Standard mocks for this project
jest.mock('../../../context', () => ({
  useTheme: () => ({
    theme: {
      primaryColor: 'rgb(99,139,250)',
      secondaryColor: '#d2d8ef',
      tertiaryColor: '#969696',
      backgroundColor: '#FAFAFA',
      textColor: 'black',
      primaryFontFamily: 'Quicksand-Medium',
      secondaryFontFamily: 'Quicksand-Medium',
      logoTintColor: '#ffffff',
    },
  }),
  useTranslation: () => ({ t: (k: string) => k }),
}));

jest.mock('../../../components/screen-header', () => {
  const { View, Text } = require('react-native');
  return ({ header }: any) => (
    <View>
      <Text>{header}</Text>
    </View>
  );
});

jest.mock('../../../components/rats-text/rats-text', () => {
  const { Text } = require('react-native');
  return ({ text, children }: any) => <Text>{text ?? children ?? ''}</Text>;
});

jest.mock('../../../components/rats-button/rats-button', () => {
  const { TouchableOpacity, Text } = require('react-native');
  return ({ title, onPress, disabled }: any) => (
    <TouchableOpacity onPress={onPress} disabled={disabled}>
      <Text>{title}</Text>
    </TouchableOpacity>
  );
});

jest.mock('victory-native', () => ({
  VictoryBar: () => null,
  VictoryChart: ({ children }: any) => <>{children}</>,
  VictoryAxis: () => null,
  VictoryTheme: { material: {} },
}));

// The dashboard reads the Firestore payment records (#191); the Stripe
// callable now only feeds the failed-payment banner.
const mockListHousePayments = jest.fn((..._args: any[]) => Promise.resolve([]));
const mockGetHousePaymentRecords = jest.fn((..._args: any[]): any => Promise.resolve([]));
const mockRecordManualPayment = jest.fn();
jest.mock('../../../services/payments', () => ({
  listHousePayments: (...args: any[]) => mockListHousePayments(...args),
  getHousePaymentRecords: (...args: any[]) => mockGetHousePaymentRecords(...args),
  recordManualPayment: (...args: any[]) => mockRecordManualPayment(...args),
  createPaymentId: () => `pay-${++mockPaymentIds}`,
  MAX_PAYMENT_CENTS: 10000000,
}));
let mockPaymentIds = 0;

// Only a manager or above records payments (owner decision 2026-11-10).
// The tests that record one run as a manager.
const mockMayEditRentMoney = jest.fn();
jest.mock('../../../state/queries/houseTierQueries', () => ({
  useMayEditRentMoney: (houseId: string) => mockMayEditRentMoney(houseId),
}));

const mockUseAppSelector = jest.fn();
jest.mock('../../../state/store', () => ({
  useAppSelector: (selector: any) => mockUseAppSelector(selector),
}));

// The refund modal has its own tests (RefundPaymentModal.test.tsx); here, only what it's given.
jest.mock('../RefundPaymentModal', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: (p: { payment: { id: string }; residentName: string; houseId: string }) =>
      React.createElement(
        Text,
        { testID: 'refund-modal-props' },
        `${p.payment.id}|${p.residentName}|${p.houseId}`,
      ),
  };
});

// The ROI card has its own tests (RentRoiCard.test.tsx); here, only what it's given.
jest.mock('../RentRoiCard', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: (p: { houseId: string; startAt?: string }) =>
      React.createElement(
        Text,
        { testID: 'rent-roi-card-props' },
        `${p.houseId}|${p.startAt ?? 'all'}`,
      ),
  };
});

// The house's disputes awaiting an answer (the callable is tested in functions).
const mockListDisputeEvidence = jest.fn((..._args: any[]): any => Promise.resolve([]));
jest.mock('../../../services/disputeEvidence', () => ({
  listDisputeEvidence: (...args: any[]) => mockListDisputeEvidence(...args),
}));

// The evidence modal has its own tests (DisputeEvidenceModal.test.tsx); here, only what it's given.
jest.mock('../DisputeEvidenceModal', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: (p: { dispute: { disputeId: string }; houseId: string }) =>
      React.createElement(
        Text,
        { testID: 'evidence-modal-props' },
        `${p.dispute.disputeId}|${p.houseId}`,
      ),
  };
});

import PaymentDashboard from '../PaymentDashboard';

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() } as any;

const PAYMENT_TEST_HOUSE = { id: 'house1', name: 'Test House' };

// After A2 migration, PaymentDashboard reads guests via useGuests(houseId)
// instead of state.guests.guests. Stash the fixture so makeWrapper can seed
// the React Query cache. See .full-review [A2].
let currentTestGuests: Record<string, any> = {};

const setupStore = (guests: Record<string, any> = {}) => {
  currentTestGuests = guests;
  mockUseSelectedHouse.mockReturnValue({
    house: PAYMENT_TEST_HOUSE,
    houseId: PAYMENT_TEST_HOUSE.id,
    isLoading: false,
  });
  mockUseAppSelector.mockImplementation((selector: any) =>
    selector({
      houses: { selectedHouse: PAYMENT_TEST_HOUSE },
      guests: { guests },
    }),
  );
};

const makeWrapper = (cachedDisputes?: unknown[]) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['guests', 'list', PAYMENT_TEST_HOUSE.id], currentTestGuests);
  if (cachedDisputes) {
    qc.setQueryData(['disputeEvidence', 'house', PAYMENT_TEST_HOUSE.id], cachedDisputes);
  }
  return ({ children }: any) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};

const renderDashboard = (cachedDisputes?: unknown[]) =>
  render(<PaymentDashboard navigation={mockNavigation} />, {
    wrapper: makeWrapper(cachedDisputes),
  });

const ALICE = { g1: { id: 'g1', userId: 'u1', firstName: 'Alice', lastName: 'Smith' } };
const record = (id: string, extra: object = {}) => ({
  id,
  amount: 100000,
  currency: 'usd',
  status: 'succeeded',
  stripePaymentIntentId: id,
  createdAt: new Date().toISOString(),
  guestId: 'g1',
  houseId: 'house1',
  ...extra,
});

const OPEN = {
  disputeId: 'du_1',
  paymentId: 'pi_disputed',
  amountCents: 100000,
  dueByMs: null,
  answerAtMs: null,
  attached: [],
  openKinds: ['lease', 'communication', 'other'],
  remainingBytes: 4500000,
};

describe('PaymentDashboard dispute evidence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMayEditRentMoney.mockReturnValue(true);
    mockListDisputeEvidence.mockResolvedValue([OPEN]);
  });

  it('offers Add evidence on a disputed payment whose dispute awaits an answer, and opens it', async () => {
    setupStore(ALICE);
    mockGetHousePaymentRecords.mockResolvedValue([record('pi_disputed', { disputed: true })]);
    const { findByTestId, getByTestId } = renderDashboard();
    fireEvent.press(await findByTestId('dispute-evidence-button-pi_disputed'));
    expect(getByTestId('evidence-modal-props')).toHaveTextContent('du_1|house1');
    expect(mockListDisputeEvidence).toHaveBeenCalledWith('house1');
  });

  // OD-3: a lapsed owner or manager may still answer payment disputes.
  it('still offers Add evidence in the lapsed mode', async () => {
    setupStore(ALICE);
    mockGetHousePaymentRecords.mockResolvedValue([record('pi_disputed', { disputed: true })]);
    const { findByTestId, getByTestId } = render(
      <PaymentDashboard navigation={mockNavigation} route={{ params: { lapsed: true } }} />,
      { wrapper: makeWrapper() },
    );
    fireEvent.press(await findByTestId('dispute-evidence-button-pi_disputed'));
    expect(getByTestId('evidence-modal-props')).toHaveTextContent('du_1|house1');
  });

  it('not on a disputed payment whose dispute was already answered, nor on other payments', async () => {
    setupStore(ALICE);
    mockListDisputeEvidence.mockResolvedValue([{ ...OPEN, paymentId: 'pi_elsewhere' }]);
    mockGetHousePaymentRecords.mockResolvedValue([
      record('pi_disputed', { disputed: true }),
      record('pi_1'),
    ]);
    const { findByTestId, queryByTestId } = renderDashboard();
    await findByTestId('payment-row-pi_disputed');
    await new Promise((r) => setTimeout(r, 0));
    expect(queryByTestId('dispute-evidence-button-pi_disputed')).toBeNull();
    expect(queryByTestId('dispute-evidence-button-pi_1')).toBeNull();
  });

  it("doesn't look disputes up when no payment is disputed", async () => {
    setupStore(ALICE);
    mockGetHousePaymentRecords.mockResolvedValue([record('pi_1')]);
    const { findByTestId } = renderDashboard();
    await findByTestId('payment-row-pi_1');
    expect(mockListDisputeEvidence).not.toHaveBeenCalled();
  });

  it('never for anyone below manager (a peer leader), who never looks disputes up', async () => {
    setupStore(ALICE);
    mockMayEditRentMoney.mockReturnValue(false);
    mockGetHousePaymentRecords.mockResolvedValue([record('pi_disputed', { disputed: true })]);
    const { findByTestId, queryByTestId } = renderDashboard();
    await findByTestId('payment-row-pi_disputed');
    expect(queryByTestId('dispute-evidence-button-pi_disputed')).toBeNull();
    expect(mockListDisputeEvidence).not.toHaveBeenCalled();
  });

  it('not even from disputes cached while the account was a manager', async () => {
    setupStore(ALICE);
    mockMayEditRentMoney.mockReturnValue(false);
    mockGetHousePaymentRecords.mockResolvedValue([record('pi_disputed', { disputed: true })]);
    const { findByTestId, queryByTestId } = renderDashboard([OPEN]);
    await findByTestId('payment-row-pi_disputed');
    expect(queryByTestId('dispute-evidence-button-pi_disputed')).toBeNull();
  });
});
