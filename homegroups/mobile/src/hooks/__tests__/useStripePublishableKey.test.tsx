import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';

const mockCallable = jest.fn();
const mockHttpsCallable = jest.fn((_name: string) => mockCallable);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: (name: string) => mockHttpsCallable(name),
    }),
  ),
);
const mockWarn = jest.fn();
jest.mock('../../utils/logger', () => ({
  logger: {warn: (...a: unknown[]) => mockWarn(...a)},
}));

import {useStripePublishableKey} from '../useStripePublishableKey';

let latest: string | undefined;
function Probe({enabled}: {enabled: boolean}) {
  latest = useStripePublishableKey(enabled);
  return null;
}

const flush = () => new Promise(resolve => setImmediate(resolve));

async function render(enabled: boolean) {
  let root: TestRenderer.ReactTestRenderer | undefined;
  await act(async () => {
    root = TestRenderer.create(<Probe enabled={enabled} />);
    await flush();
  });
  rendered.push(root!);
  return root!;
}

// Unmounting clears any retry timer a test left pending.
const rendered: TestRenderer.ReactTestRenderer[] = [];
afterEach(() => {
  act(() => rendered.splice(0).forEach(r => r.unmount()));
});

beforeEach(() => {
  jest.clearAllMocks();
  latest = undefined;
});

describe('useStripePublishableKey', () => {
  it('returns the key the server hands out', async () => {
    mockCallable.mockResolvedValue({data: {publishableKey: 'pk_live_abc'}});
    await render(true);
    expect(mockHttpsCallable).toHaveBeenCalledWith('getStripePublishableKey');
    expect(latest).toBe('pk_live_abc');
  });

  it('is empty until enabled, then fetches', async () => {
    mockCallable.mockResolvedValue({data: {publishableKey: 'pk_test_abc'}});
    const root = await render(false);
    expect(mockCallable).not.toHaveBeenCalled();
    expect(latest).toBe('');
    await act(async () => {
      root.update(<Probe enabled />);
      await flush();
    });
    expect(latest).toBe('pk_test_abc');
  });

  it('stays empty and warns on a failure, then retries when re-enabled', async () => {
    mockCallable.mockRejectedValueOnce(new Error('offline'));
    const root = await render(true);
    expect(latest).toBe('');
    expect(mockWarn).toHaveBeenCalledWith(
      'Loading the Stripe publishable key',
      expect.any(Error),
    );
    mockCallable.mockResolvedValue({data: {publishableKey: 'pk_live_abc'}});
    await act(async () => {
      root.update(<Probe enabled={false} />);
      await flush();
    });
    await act(async () => {
      root.update(<Probe enabled />);
      await flush();
    });
    expect(latest).toBe('pk_live_abc');
  });

  it('retries on its own after a failure while still enabled, backing off', async () => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    try {
      mockCallable
        .mockRejectedValueOnce(new Error('timeout'))
        .mockRejectedValueOnce(new Error('timeout'))
        .mockResolvedValue({data: {publishableKey: 'pk_live_abc'}});
      await render(true);
      expect(mockCallable).toHaveBeenCalledTimes(1);
      await act(async () => {
        jest.advanceTimersByTime(2_000);
        await flush();
      });
      expect(mockCallable).toHaveBeenCalledTimes(2);
      // The second retry waits longer than the first.
      await act(async () => {
        jest.advanceTimersByTime(2_000);
        await flush();
      });
      expect(mockCallable).toHaveBeenCalledTimes(2);
      await act(async () => {
        jest.advanceTimersByTime(60_000);
        await flush();
      });
      expect(mockCallable).toHaveBeenCalledTimes(3);
      expect(latest).toBe('pk_live_abc');
    } finally {
      jest.useRealTimers();
    }
  });

  it('stops retrying once unmounted', async () => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    try {
      mockCallable.mockRejectedValue(new Error('timeout'));
      const root = await render(true);
      act(() => root.unmount());
      rendered.splice(rendered.indexOf(root), 1);
      await act(async () => {
        jest.advanceTimersByTime(120_000);
        await flush();
      });
      expect(mockCallable).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('ignores a response that is not a publishable key', async () => {
    mockCallable.mockResolvedValue({data: {publishableKey: 'sk_live_oops'}});
    await render(true);
    expect(latest).toBe('');
    expect(mockWarn).toHaveBeenCalledWith(
      'Stripe publishable key has an unexpected shape',
    );
  });

  it('fetches once while it has a key', async () => {
    mockCallable.mockResolvedValue({data: {publishableKey: 'pk_live_abc'}});
    const root = await render(true);
    await act(async () => {
      root.update(<Probe enabled={false} />);
      await flush();
    });
    await act(async () => {
      root.update(<Probe enabled />);
      await flush();
    });
    expect(mockCallable).toHaveBeenCalledTimes(1);
  });
});
