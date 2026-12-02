// RefundPaymentModal: amount entry (all or part), a confirm step that says
// what comes out of the house's balance (the server's figure), error handling,
// and one request id per confirm step, reused on a retry so a retry never
// refunds twice (refundRentPayment callable).
jest.mock('../../../components/rats-text/rats-text', () => {
  const { Text } = require('react-native');
  return ({ text, children, testID }: any) => <Text testID={testID}>{text ?? children ?? ''}</Text>;
});
jest.mock('../../../components/rats-button/rats-button', () => {
  const { TouchableOpacity, Text } = require('react-native');
  return ({ title, onPress, disabled, testID }: any) => (
    <TouchableOpacity testID={testID} onPress={onPress} disabled={disabled}>
      <Text>{title}</Text>
    </TouchableOpacity>
  );
});
jest.mock('../../../util/logging', () => ({ logException: jest.fn() }));
// Distinct auto-ids for the request ids (the default mock gives one fixed id).
jest.mock('../../../../firebase-setup', () =>
  require('../../../../__mocks__/firebase-modular/setup'),
);
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);

const mockPreview = jest.fn();
const mockRefund = jest.fn();
jest.mock('../../../services/rentRefunds', () => ({
  ...jest.requireActual('../../../services/rentRefunds'),
  previewRentRefund: (...args: unknown[]) => mockPreview(...args),
  refundRentPayment: (...args: unknown[]) => mockRefund(...args),
}));

import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RefundPaymentModal, { refundOutcome } from '../RefundPaymentModal';
import { settleRefundRequest } from '../../../services/rentRefunds';

const payment = {
  id: 'pi_1',
  guestId: 'g1',
  houseId: 'house1',
  amount: 100000,
  status: 'succeeded' as const,
  createdAt: '2026-11-03T00:00:00Z',
  stripePaymentIntentId: 'pi_1',
};

const onClose = jest.fn();
let qc: QueryClient;
const renderModal = () => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(qc, 'invalidateQueries');
  return render(
    <QueryClientProvider client={qc}>
      <RefundPaymentModal
        payment={payment}
        residentName="Alice Smith"
        houseId="house1"
        onClose={onClose}
      />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  for (const cents of [100000, 25000]) settleRefundRequest('pi_1', cents);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockPreview.mockImplementation(async (_id: string, cents?: number) => ({
    refundableCents: 100000,
    amountCents: cents ?? 100000,
    houseCostCents: cents === undefined ? 99250 : Math.round(cents * 0.9925),
  }));
  mockRefund.mockImplementation(async (p: { amountCents: number }) => ({
    refundId: 're_1',
    refundStatus: 'succeeded',
    amountCents: p.amountCents,
    houseCostCents: 99250,
    replayed: false,
  }));
});

describe('RefundPaymentModal', () => {
  it("refunds the whole payment after saying what the house's balance loses", async () => {
    const { findByTestId, getByTestId } = renderModal();
    fireEvent.press(await findByTestId('refund-continue'));
    expect(getByTestId('refund-confirm-text').props.children).toBe(
      "Refund $1000.00 to Alice Smith? $992.50 comes out of the house's balance: the refund, " +
        "less Regroup's fee, plus Stripe's processing cost, which Stripe doesn't return. " +
        "$1000.00 goes back on Alice Smith's rent balance.",
    );
    fireEvent.press(getByTestId('refund-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockRefund).toHaveBeenCalledWith({
      paymentId: 'pi_1',
      amountCents: 100000,
      requestId: expect.any(String),
      reason: 'requested_by_customer',
    });
    expect(Alert.alert).toHaveBeenCalledWith(
      'Refund sent',
      '$1000.00 is on its way back to Alice Smith.',
    );
    expect(qc.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['payments', 'house', 'house1'],
    });
  });

  it('refunds part of it, priced by the server before the confirm', async () => {
    const { findByTestId, getByTestId } = renderModal();
    fireEvent.press(await findByTestId('refund-partial-pill'));
    fireEvent.changeText(getByTestId('refund-amount-input'), '250');
    fireEvent.press(getByTestId('refund-continue'));
    await findByTestId('refund-confirm-text');
    expect(mockPreview).toHaveBeenLastCalledWith('pi_1', 25000);
    expect(getByTestId('refund-confirm-text').props.children).toMatch(
      /^Refund \$250\.00 to Alice Smith\? \$248\.13 comes out/,
    );
    fireEvent.press(getByTestId('refund-confirm'));
    await waitFor(() =>
      expect(mockRefund).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 25000 })),
    );
  });

  it("refuses an amount it can't read, zero, or more than is left, without calling the server", async () => {
    const { findByTestId, getByTestId } = renderModal();
    fireEvent.press(await findByTestId('refund-partial-pill'));
    for (const [text, error] of [
      ['abc', 'Enter the amount in dollars, like 150 or 1,500.00.'],
      ['0', 'Enter the amount in dollars, like 150 or 1,500.00.'],
      ['1000.01', 'At most $1000.00 can be refunded.'],
    ]) {
      fireEvent.changeText(getByTestId('refund-amount-input'), text);
      fireEvent.press(getByTestId('refund-continue'));
      expect(await findByTestId('refund-amount-error')).toHaveTextContent(error);
    }
    expect(mockPreview).toHaveBeenCalledTimes(1); // only the opening preview
    expect(mockRefund).not.toHaveBeenCalled();
  });

  it('after an unanswered attempt, retries with the same request id, even after Back', async () => {
    mockRefund.mockRejectedValueOnce({
      code: 'unavailable',
      message: "Couldn't reach Stripe. Tap Refund again: the same refund is never made twice.",
    });
    const { findByTestId, getByTestId, getByText } = renderModal();
    fireEvent.press(await findByTestId('refund-continue'));
    fireEvent.press(getByTestId('refund-confirm'));
    expect(await findByTestId('refund-error')).toHaveTextContent(
      "Couldn't reach Stripe. Tap Refund again: the same refund is never made twice.",
    );
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.press(getByText('Back'));
    fireEvent.press(await findByTestId('refund-continue'));
    fireEvent.press(getByTestId('refund-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [first, second] = mockRefund.mock.calls.map((c) => c[0].requestId);
    expect(second).toBe(first);
  });

  it('keeps that id when the modal is closed and opened again', async () => {
    mockRefund.mockRejectedValueOnce(new Error('Network request failed'));
    const first = renderModal();
    fireEvent.press(await first.findByTestId('refund-continue'));
    fireEvent.press(first.getByTestId('refund-confirm'));
    await first.findByTestId('refund-error');
    first.unmount();
    const second = renderModal();
    fireEvent.press(await second.findByTestId('refund-continue'));
    fireEvent.press(second.getByTestId('refund-confirm'));
    await waitFor(() => expect(mockRefund).toHaveBeenCalledTimes(2));
    expect(mockRefund.mock.calls[1][0].requestId).toBe(mockRefund.mock.calls[0][0].requestId);
  });

  it('a definite refusal, or a refund made, frees the next attempt to be a new refund', async () => {
    mockRefund.mockRejectedValueOnce({
      code: 'failed-precondition',
      message: "Stripe didn't accept this refund.",
    });
    const { findByTestId, getByTestId } = renderModal();
    fireEvent.press(await findByTestId('refund-continue'));
    fireEvent.press(getByTestId('refund-confirm'));
    await findByTestId('refund-error');
    fireEvent.press(getByTestId('refund-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [a, b] = mockRefund.mock.calls.map((c) => c[0].requestId);
    expect(b).not.toBe(a);
  });

  it('says so when the server answers a refund made earlier, or one Stripe failed', async () => {
    mockRefund.mockResolvedValueOnce({
      refundId: 're_1',
      refundStatus: 'succeeded',
      amountCents: 100000,
      houseCostCents: 99250,
      replayed: true,
    });
    const { findByTestId, getByTestId } = renderModal();
    fireEvent.press(await findByTestId('refund-continue'));
    fireEvent.press(getByTestId('refund-confirm'));
    await waitFor(() =>
      expect(Alert.alert).toHaveBeenCalledWith(
        'Already refunded',
        'This $1000.00 refund to Alice Smith was already made.',
      ),
    );
    expect(
      refundOutcome(
        {
          refundId: 're_2',
          refundStatus: 'failed',
          amountCents: 500,
          houseCostCents: 0,
          replayed: false,
        },
        'Alice Smith',
      ),
    ).toEqual(['Refund not made', "Stripe couldn't refund this $5.00. Contact Regroup support."]);
  });

  it("says why when the payment can't be refunded at all", async () => {
    mockPreview.mockRejectedValue({
      code: 'failed-precondition',
      message: 'This payment has already been refunded in full.',
    });
    const { findByTestId, queryByTestId } = renderModal();
    expect(await findByTestId('refund-error')).toHaveTextContent(
      'This payment has already been refunded in full.',
    );
    expect(queryByTestId('refund-continue')).toBeNull();
  });

  it('sends the operator to support when the payment is disputed', async () => {
    mockPreview.mockRejectedValue({
      code: 'failed-precondition',
      message: 'disputed',
      details: { reason: 'disputed', supportEmail: 'admin@regroup-app.com' },
    });
    const { findByTestId, queryByTestId } = renderModal();
    expect(await findByTestId('refund-error')).toHaveTextContent(
      /disputed with the resident's bank.*Contact Regroup support at admin@regroup-app\.com\.$/,
    );
    expect(queryByTestId('refund-continue')).toBeNull();
  });
});
