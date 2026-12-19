// DisputeEvidenceModal (disputes PR 3b): the deadline, when Regroup answers,
// what is attached, and adding a file of each kind still open: pick, check
// the type and size, copy, upload and attach, then refresh the list.
jest.mock('../../../components/rats-text', () => {
  const { Text } = require('react-native');
  return { RatsText: ({ text }: any) => <Text>{text}</Text> };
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

const mockAdd = jest.fn();
jest.mock('../../../services/disputeEvidence', () => ({
  ...jest.requireActual('../../../services/disputeEvidence'),
  addDisputeEvidence: (...args: unknown[]) => mockAdd(...args),
}));

import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { errorCodes, keepLocalCopy, pick } from '@react-native-documents/picker';
import { unlink } from '@dr.pogodin/react-native-fs';
import DisputeEvidenceModal, { disputeTimeline } from '../DisputeEvidenceModal';
import type { DisputeEvidence } from '../../../services/disputeEvidence';

const DAY = 24 * 3600 * 1000;
const NOW = Date.UTC(2026, 11, 3, 12);
const DISPUTE: DisputeEvidence = {
  disputeId: 'du_1',
  paymentId: 'pi_1',
  amountCents: 100000,
  dueByMs: NOW + 10 * DAY,
  answerAtMs: NOW + 5 * DAY,
  attached: [{ kind: 'lease', status: 'uploaded' }],
  openKinds: ['communication', 'other'],
  remainingBytes: 1_000_000,
};

const pickMock = pick as jest.Mock;
const copyMock = keepLocalCopy as jest.Mock;
let qc: QueryClient;

const show = (dispute: DisputeEvidence = DISPUTE, onClose = jest.fn()) => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(qc, 'invalidateQueries');
  return render(
    <QueryClientProvider client={qc}>
      <DisputeEvidenceModal dispute={dispute} houseId="h1" onClose={onClose} />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockAdd.mockResolvedValue({ added: true, dispute: DISPUTE });
});

describe('disputeTimeline', () => {
  it('gives the amount, the deadline and when Regroup answers', () => {
    const lines = disputeTimeline(DISPUTE, NOW);
    expect(lines[0]).toContain('$1000.00');
    expect(lines[1]).toMatch(/^Deadline: Dec 13, 2026\.$/);
    expect(lines[2]).toMatch(/around Dec 8, 2026\. Files added after that aren't sent\./);
  });

  it('warns once Regroup is answering, and leaves out unknown dates', () => {
    expect(disputeTimeline(DISPUTE, NOW + 6 * DAY)[2]).toMatch(
      /sending its answer now, so files can't be added/,
    );
    expect(disputeTimeline({ ...DISPUTE, dueByMs: null, answerAtMs: null }, NOW)).toHaveLength(1);
  });
});

describe('DisputeEvidenceModal', () => {
  it('lists what is attached and offers only the kinds still open', () => {
    const { getByText, getByTestId, queryByTestId } = show();
    expect(getByTestId('evidence-attached-lease')).toBeTruthy();
    expect(getByText('Sent to Stripe')).toBeTruthy();
    expect(getByTestId('evidence-add-communication')).toBeTruthy();
    expect(getByTestId('evidence-add-other')).toBeTruthy();
    expect(queryByTestId('evidence-add-lease')).toBeNull();
  });

  it('offers nothing to add once every kind is attached', () => {
    const { queryByTestId } = show({ ...DISPUTE, openKinds: [] });
    expect(queryByTestId('evidence-add-other')).toBeNull();
  });

  it('uploads a picked PDF under its kind, then refreshes the list', async () => {
    pickMock.mockResolvedValueOnce([
      { uri: 'content://x', name: 'Smith lease.pdf', type: 'application/pdf', size: 1000 },
    ]);
    const { getByTestId } = show();
    fireEvent.press(getByTestId('evidence-add-communication'));
    await waitFor(() => expect(mockAdd).toHaveBeenCalled());
    // The copy is named by the kind, never the picked file's name.
    expect(copyMock.mock.calls[0][0].files[0].fileName).toBe('communication-evidence');
    expect(mockAdd.mock.calls[0][0]).toEqual({
      houseId: 'h1',
      disputeId: 'du_1',
      kind: 'communication',
      localPath: 'file:///mock/caches/communication-evidence',
      mimeType: 'application/pdf',
    });
    await waitFor(() =>
      expect(qc.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ['disputeEvidence', 'house', 'h1'],
      }),
    );
    expect(Alert.alert).toHaveBeenCalledWith('Evidence added', expect.any(String));
  });

  // M6: the local copy is deleted once the upload is done, or has failed.
  it('deletes the local copy after the upload, and after a refusal', async () => {
    pickMock.mockResolvedValue([
      { uri: 'content://x', name: 'Smith lease.pdf', type: 'application/pdf', size: 1000 },
    ]);
    const { getByTestId } = show();
    fireEvent.press(getByTestId('evidence-add-communication'));
    await waitFor(() =>
      expect(unlink).toHaveBeenCalledWith('/mock/caches/communication-evidence'),
    );

    (unlink as jest.Mock).mockClear();
    mockAdd.mockRejectedValueOnce(new Error('refused'));
    fireEvent.press(getByTestId('evidence-add-communication'));
    await waitFor(() =>
      expect(unlink).toHaveBeenCalledWith('/mock/caches/communication-evidence'),
    );
  });

  it('refuses a HEIC photo or a file too big before uploading anything', async () => {
    pickMock.mockResolvedValueOnce([{ uri: 'u', name: 'a.heic', type: 'image/heic', size: 10 }]);
    const { getByTestId, findByText } = show();
    fireEvent.press(getByTestId('evidence-add-other'));
    await findByText('Choose a PDF, JPEG or PNG file.');
    pickMock.mockResolvedValueOnce([
      { uri: 'u', name: 'a.pdf', type: 'application/pdf', size: 1_000_001 },
    ]);
    fireEvent.press(getByTestId('evidence-add-other'));
    await findByText(/1\.0 MB is left/);
    expect(copyMock).not.toHaveBeenCalled();
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it("shows the server's refusal", async () => {
    pickMock.mockResolvedValueOnce([{ uri: 'u', name: 'a.png', type: 'image/png', size: 10 }]);
    mockAdd.mockRejectedValueOnce({
      code: 'failed-precondition',
      message: "This dispute isn't waiting for evidence any more.",
    });
    const { getByTestId, findByText } = show();
    fireEvent.press(getByTestId('evidence-add-other'));
    await findByText("This dispute isn't waiting for evidence any more.");
    expect(qc.invalidateQueries).not.toHaveBeenCalled();
  });

  it('says nothing when the picker is cancelled', async () => {
    pickMock.mockRejectedValueOnce(
      Object.assign(new Error('cancelled'), { code: errorCodes.OPERATION_CANCELED }),
    );
    const { getByTestId, queryByTestId } = show();
    fireEvent.press(getByTestId('evidence-add-other'));
    await waitFor(() => expect(pickMock).toHaveBeenCalled());
    expect(queryByTestId('evidence-error')).toBeNull();
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('closes', () => {
    const onClose = jest.fn();
    const { getByTestId } = show(DISPUTE, onClose);
    fireEvent.press(getByTestId('evidence-close'));
    expect(onClose).toHaveBeenCalled();
  });
});
