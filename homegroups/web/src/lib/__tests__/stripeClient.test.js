const mockLoadStripe = jest.fn();
jest.mock('@stripe/stripe-js', () => ({
  loadStripe: (...args) => mockLoadStripe(...args),
}));
const mockCallable = jest.fn();
// A plain function: react-scripts resets jest.fn implementations per test.
const mockCallableNames = [];
jest.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: (_functions, name) => {
    mockCallableNames.push(name);
    return (...args) => mockCallable(...args);
  },
}));
jest.mock('../firebase', () => ({ app: {} }));
const mockWarn = jest.fn();
jest.mock('../logger', () => ({
  logger: { warn: (...args) => mockWarn(...args) },
}));

let getStripe;
beforeEach(() => {
  jest.clearAllMocks();
  mockCallableNames.length = 0;
  jest.isolateModules(() => {
    ({ getStripe } = require('../stripeClient'));
  });
});

describe('getStripe', () => {
  it('loads Stripe with the key the server hands out', async () => {
    const stripe = { id: 'stripe' };
    mockCallable.mockResolvedValue({ data: { publishableKey: 'pk_live_abc' } });
    mockLoadStripe.mockResolvedValue(stripe);
    await expect(getStripe()).resolves.toBe(stripe);
    expect(mockCallableNames).toEqual(['getStripePublishableKey']);
    expect(mockLoadStripe).toHaveBeenCalledWith('pk_live_abc');
  });

  it("returns the same promise on every call, so Elements' prop never changes", async () => {
    mockCallable.mockResolvedValue({ data: { publishableKey: 'pk_test_abc' } });
    mockLoadStripe.mockResolvedValue({});
    expect(getStripe()).toBe(getStripe());
    await getStripe();
    expect(mockCallable).toHaveBeenCalledTimes(1);
  });

  it("resolves null and warns when the key can't be loaded", async () => {
    mockCallable.mockRejectedValue(new Error('offline'));
    await expect(getStripe()).resolves.toBeNull();
    expect(mockLoadStripe).not.toHaveBeenCalled();
    expect(mockWarn).toHaveBeenCalledWith('Loading the Stripe publishable key', expect.any(Error));
  });

  it("refuses anything that isn't a publishable key", async () => {
    mockCallable.mockResolvedValue({ data: { publishableKey: 'sk_live_x' } });
    await expect(getStripe()).resolves.toBeNull();
    expect(mockLoadStripe).not.toHaveBeenCalled();
  });
});

const React = require('react');
const { act, renderHook, waitFor } = require('@testing-library/react');

describe('useStripeUnavailable', () => {
  // A fresh stripeClient (no cached promise) on the same React copy.
  const load = () => {
    let mod;
    jest.isolateModules(() => {
      jest.doMock('react', () => React);
      mod = require('../stripeClient');
    });
    return mod;
  };

  it('turns true when the key could not be loaded, so pages can say so', async () => {
    mockCallable.mockRejectedValue(new Error('offline'));
    const { useStripeUnavailable } = load();
    const { result } = renderHook(() => useStripeUnavailable());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('stays false when Stripe loads', async () => {
    mockCallable.mockResolvedValue({ data: { publishableKey: 'pk_live_abc' } });
    mockLoadStripe.mockResolvedValue({});
    const { useStripeUnavailable, getStripe: loaded } = load();
    const { result } = renderHook(() => useStripeUnavailable());
    await act(async () => {
      await loaded();
    });
    expect(result.current).toBe(false);
  });
});
