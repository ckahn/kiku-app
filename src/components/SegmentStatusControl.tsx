'use client';

import {
  STUDY_STATUS_VALUES,
  STUDY_STATUS_LABELS,
  type StudyStatus,
} from '@/lib/episodeStudyStatus';
import SegmentStatusIcon from '@/components/SegmentStatusIcon';
import type { SegmentStatusState } from '@/hooks/useSegmentStatus';

const WILL_SYNC_HINT = 'Saved — will sync when online';

interface SegmentStatusControlProps extends SegmentStatusState {
  readonly segmentId: number;
}

/**
 * Dropdown for a single segment's study status. It only displays the
 * status: the state and the save logic live in `useSegmentStatus`, which the
 * study page shares with its 1/2/3 hotkeys.
 */
export default function SegmentStatusControl({
  segmentId,
  status,
  saving,
  error,
  pendingSync,
  changeStatus,
}: SegmentStatusControlProps) {
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
          <SegmentStatusIcon status={status} />
        </span>
        <label htmlFor={`segment-status-${segmentId}`} className="sr-only">
          Study status
        </label>
        <select
          id={`segment-status-${segmentId}`}
          value={status}
          disabled={saving}
          aria-keyshortcuts="1 2 3"
          onChange={(event) => changeStatus(event.target.value as StudyStatus)}
          className="min-h-11 cursor-pointer rounded-md border border-border bg-surface px-2 py-1 text-sm text-ink transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {STUDY_STATUS_VALUES.map((value) => (
            <option key={value} value={value}>
              {STUDY_STATUS_LABELS[value]}
            </option>
          ))}
        </select>
      </div>
      {pendingSync && !error && (
        <span className="text-xs text-muted">{WILL_SYNC_HINT}</span>
      )}
      {error && (
        <span role="alert" className="text-xs text-error-on-subtle">
          {error}
        </span>
      )}
    </div>
  );
}
