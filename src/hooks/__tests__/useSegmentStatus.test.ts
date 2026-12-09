// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSegmentStatus } from '../useSegmentStatus';

const mockRefresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

const mockMutateWithOutbox = vi.fn();
vi.mock('@/lib/offline/mutateWithOutbox', () => ({
  mutateWithOutbox: (...args: unknown[]) => mockMutateWithOutbox(...args),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

describe('useSegmentStatus', () => {
  beforeEach(() => {
    mockRefresh.mockReset();
    mockMutateWithOutbox.mockReset();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  it('updates the status optimistically before the request settles', () => {
    mockMutateWithOutbox.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useSegmentStatus(7, 'new'));

    act(() => { result.current.changeStatus('learned'); });

    expect(result.current.status).toBe('learned');
    expect(result.current.saving).toBe(true);
  });

  it('does nothing when the requested status is already current', () => {
    const { result } = renderHook(() => useSegmentStatus(7, 'studying'));

    act(() => { result.current.changeStatus('studying'); });

    expect(mockMutateWithOutbox).not.toHaveBeenCalled();
  });

  it('ignores a change requested while a previous one is still saving', async () => {
    const first = deferred<{ outcome: 'synced' }>();
    mockMutateWithOutbox.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useSegmentStatus(7, 'new'));

    act(() => { result.current.changeStatus('studying'); });
    act(() => { result.current.changeStatus('learned'); });

    expect(mockMutateWithOutbox).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('studying');

    await act(async () => { first.resolve({ outcome: 'synced' }); });
    await waitFor(() => expect(result.current.saving).toBe(false));
    expect(result.current.status).toBe('studying');
  });

  it('rolls back and exposes the error when the mutation throws', async () => {
    mockMutateWithOutbox.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useSegmentStatus(7, 'new'));

    act(() => { result.current.changeStatus('learned'); });

    await waitFor(() => expect(result.current.error).toBe('boom'));
    expect(result.current.status).toBe('new');
  });
});
