'use client';

import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { StudyStatus } from '@/lib/episodeStudyStatus';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { mutateWithOutbox } from '@/lib/offline/mutateWithOutbox';
import { getErrorMessage } from '@/lib/utils';

export interface SegmentStatusState {
  readonly status: StudyStatus;
  readonly saving: boolean;
  readonly error: string | null;
  readonly pendingSync: boolean;
  readonly changeStatus: (next: StudyStatus) => void;
}

/**
 * A single segment's study status, with optimistic updates. Rolls back if
 * the request fails. Offline (or on a transient failure), the change is
 * written to the local IndexedDB snapshot and queued for sync through
 * `mutateWithOutbox` instead of being blocked. See the M4 section of the
 * `offline-support` skill.
 *
 * Shared by the status dropdown and the study page's 1/2/3 hotkeys. A
 * change asked for while one is still saving is ignored, the same way the
 * dropdown is disabled. Otherwise a failed first change would roll back to
 * a stale value.
 */
export function useSegmentStatus(
  segmentId: number,
  initialStatus: StudyStatus,
): SegmentStatusState {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const [status, setStatus] = useState<StudyStatus>(initialStatus);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingSync, setPendingSync] = useState(false);
  // Refs, not state, so that two key presses in the same tick both see the
  // first one's update.
  const statusRef = useRef(status);
  const savingRef = useRef(false);

  const changeStatus = useCallback((next: StudyStatus) => {
    if (savingRef.current || next === statusRef.current) return;

    const previous = statusRef.current;
    statusRef.current = next;
    savingRef.current = true;
    setStatus(next);
    setSaving(true);
    setError(null);
    setPendingSync(false);

    mutateWithOutbox({ kind: 'segment-status', targetId: segmentId, status: next, isOnline })
      .then((result) => {
        if (result.outcome === 'synced') {
          // Refresh server components so the derived episode status stays in sync.
          router.refresh();
        } else {
          // Queued: there is no server to re-derive from, and the offline
          // shell has no RSC to refresh, so keep the optimistic value.
          setPendingSync(true);
        }
      })
      .catch((caught: unknown) => {
        statusRef.current = previous;
        setStatus(previous);
        setError(getErrorMessage(caught));
      })
      .finally(() => {
        savingRef.current = false;
        setSaving(false);
      });
  }, [segmentId, isOnline, router]);

  return { status, saving, error, pendingSync, changeStatus };
}
