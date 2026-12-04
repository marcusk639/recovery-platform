// Dispute evidence from the Payment Dashboard (disputes PR 3b): which files the
// app lets staff pick, where it stores them (kind and a random id, never the
// file's own name), and the two calls (upload, then attach).
const mockCall = jest.fn();
const mockHttpsCallable = jest.fn((_functions: unknown, _name: string) => mockCall);
jest.mock('@react-native-firebase/functions', () => ({
  httpsCallable: (functions: unknown, name: string) => mockHttpsCallable(functions, name),
}));

const mockPutFile = jest.fn((..._args: unknown[]) => Promise.resolve());
jest.mock('@react-native-firebase/storage', () => ({
  getStorage: () => 'storage',
  ref: (_storage: unknown, path: string) => ({ path }),
  putFile: (...args: unknown[]) => mockPutFile(...args),
}));

jest.mock('@react-native-firebase/firestore', () => ({
  collection: () => 'paymentDisputes',
  doc: () => ({ id: 'AUTO123' }),
}));

import {
  addDisputeEvidence,
  evidenceErrorMessage,
  evidenceFileProblem,
  evidenceStoragePath,
  listDisputeEvidence,
  EVIDENCE_FAILED_MESSAGE,
  MAX_EVIDENCE_BYTES,
} from '../disputeEvidence';

beforeEach(() => jest.clearAllMocks());

describe('evidenceFileProblem: what staff may pick', () => {
  it('accepts a PDF, JPEG or PNG within what is left', () => {
    for (const type of ['application/pdf', 'image/jpeg', 'image/png']) {
      expect(evidenceFileProblem({ type, size: 1000 }, MAX_EVIDENCE_BYTES)).toBeNull();
    }
  });

  it('refuses another type, or none (HEIC photos included)', () => {
    for (const type of ['image/heic', 'image/gif', 'application/msword', null, undefined]) {
      expect(evidenceFileProblem({ type, size: 10 }, MAX_EVIDENCE_BYTES)).toBe(
        'Choose a PDF, JPEG or PNG file.',
      );
    }
  });

  it('refuses a file over what is left of the 4.5 MB, and over 4.5 MB on its own', () => {
    expect(evidenceFileProblem({ type: 'application/pdf', size: 2_000_001 }, 2_000_000)).toMatch(
      /2\.0 MB is left/,
    );
    expect(evidenceFileProblem({ type: 'application/pdf', size: 2_000_000 }, 2_000_000)).toBeNull();
    expect(
      evidenceFileProblem({ type: 'application/pdf', size: MAX_EVIDENCE_BYTES + 1 }, 9e9),
    ).not.toBeNull();
  });

  it('leaves a file of unknown size to the server', () => {
    expect(evidenceFileProblem({ type: 'image/png', size: null }, 10)).toBeNull();
  });
});

describe('evidenceStoragePath', () => {
  it('names the file by its kind and a random id, in the dispute folder', () => {
    expect(evidenceStoragePath('h1', 'du_1', 'lease', 'application/pdf')).toBe(
      'houses/h1/dispute-evidence/du_1/lease-AUTO123.pdf',
    );
    expect(evidenceStoragePath('h1', 'du_1', 'other', 'image/jpeg')).toMatch(/other-AUTO123\.jpg$/);
    expect(evidenceStoragePath('h1', 'du_1', 'communication', 'image/png')).toMatch(/\.png$/);
  });
});

describe('the calls', () => {
  it('lists the house disputes awaiting evidence', async () => {
    mockCall.mockResolvedValue({ data: { disputes: [{ disputeId: 'du_1' }] } });
    await expect(listDisputeEvidence('h1')).resolves.toEqual([{ disputeId: 'du_1' }]);
    expect(mockHttpsCallable).toHaveBeenCalledWith(expect.anything(), 'listPaymentDisputeEvidence');
    expect(mockCall).toHaveBeenCalledWith({ houseId: 'h1' });
  });

  it('uploads with the file type, then attaches that path and kind', async () => {
    mockCall.mockResolvedValue({ data: { added: true, dispute: { disputeId: 'du_1' } } });
    const result = await addDisputeEvidence({
      houseId: 'h1',
      disputeId: 'du_1',
      kind: 'lease',
      localPath: 'file:///cache/lease-evidence',
      mimeType: 'application/pdf',
    });
    const path = 'houses/h1/dispute-evidence/du_1/lease-AUTO123.pdf';
    expect(mockPutFile).toHaveBeenCalledWith({ path }, 'file:///cache/lease-evidence', {
      contentType: 'application/pdf',
      cacheControl: 'private, max-age=0',
    });
    expect(mockHttpsCallable).toHaveBeenCalledWith(
      expect.anything(),
      'attachPaymentDisputeEvidence',
    );
    expect(mockCall).toHaveBeenCalledWith({ disputeId: 'du_1', storagePath: path, kind: 'lease' });
    expect(result).toEqual({ added: true, dispute: { disputeId: 'du_1' } });
  });

  it("doesn't attach when the upload fails", async () => {
    mockPutFile.mockRejectedValueOnce(
      Object.assign(new Error('no'), { code: 'storage/unauthorized' }),
    );
    await expect(
      addDisputeEvidence({
        houseId: 'h1',
        disputeId: 'du_1',
        kind: 'other',
        localPath: 'x',
        mimeType: 'image/png',
      }),
    ).rejects.toMatchObject({ code: 'storage/unauthorized' });
    expect(mockCall).not.toHaveBeenCalled();
  });
});

describe('evidenceErrorMessage', () => {
  it("passes the server's refusals on, without the SDK's prefix", () => {
    expect(
      evidenceErrorMessage({
        code: 'functions/failed-precondition',
        message: '[failed-precondition] A file of this kind is already attached.',
      }),
    ).toBe('A file of this kind is already attached.');
    expect(evidenceErrorMessage({ code: 'invalid-argument', message: 'Attach a PDF.' })).toBe(
      'Attach a PDF.',
    );
  });

  it('explains a Storage refusal, and keeps anything else generic', () => {
    expect(evidenceErrorMessage({ code: 'storage/unauthorized' })).toMatch(
      /already have been answered/,
    );
    expect(evidenceErrorMessage({ code: 'internal', message: 'stack trace' })).toBe(
      EVIDENCE_FAILED_MESSAGE,
    );
    expect(evidenceErrorMessage(new Error('network'))).toBe(EVIDENCE_FAILED_MESSAGE);
    expect(evidenceErrorMessage(null)).toBe(EVIDENCE_FAILED_MESSAGE);
  });
});
