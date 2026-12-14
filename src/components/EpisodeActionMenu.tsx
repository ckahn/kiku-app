'use client';

import type { FormEvent } from 'react';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, BookOpenCheck, Pencil } from 'lucide-react';
import ActionMenu from '@/components/ActionMenu';
import { DeleteMenuItem } from '@/components/DeleteActionMenu';
import EpisodeDownloadMenuItem from '@/components/EpisodeDownloadMenuItem';
import { Button, Input, Modal } from '@/components/ui';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { mutateWithOutbox } from '@/lib/offline/mutateWithOutbox';
import { getErrorMessage } from '@/lib/utils';

const OFFLINE_HINT = 'Unavailable offline';
const WILL_SYNC_ALERT = 'Saved — will sync when online.';

interface EpisodeActionMenuProps {
  episodeId: number;
  episodeTitle: string;
  episodeNumber: number;
  studyStatus?: 'new' | 'studying' | 'learned';
  redirectTo?: string;
  podcastSlug?: string;
  redirectToEditedEpisode?: boolean;
}

interface EpisodeUpdateResponse {
  data?: {
    episodeNumber: number;
  };
  error?: string;
}

export default function EpisodeActionMenu({
  episodeId,
  episodeTitle,
  episodeNumber,
  studyStatus,
  redirectTo,
  podcastSlug,
  redirectToEditedEpisode = false,
}: EpisodeActionMenuProps) {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const [editOpen, setEditOpen] = useState(false);
  const [title, setTitle] = useState(episodeTitle);
  const [number, setNumber] = useState(String(episodeNumber));
  const [saving, setSaving] = useState(false);
  const [studyToggling, setStudyToggling] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [numberError, setNumberError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Optimistic mirror of the server-derived studyStatus prop (same pattern
  // as SegmentStatusControl's local `status`). On a queued offline change
  // there is no router.refresh() to re-derive the prop, so without this the
  // toggle's label and direction would go stale -- a second offline tap
  // would re-send the SAME status instead of reversing it. A changed prop
  // re-seeds the mirror during render (React's "storing information from
  // previous renders" pattern) instead of from an effect.
  const [status, setStatus] = useState(studyStatus);
  const [prevStudyStatus, setPrevStudyStatus] = useState(studyStatus);
  if (studyStatus !== prevStudyStatus) {
    setPrevStudyStatus(studyStatus);
    setStatus(studyStatus);
  }

  async function handleStudyToggle(closeMenu: () => void): Promise<void> {
    if (!status || status === 'learned') return;
    const nextStatus = status === 'studying' ? 'new' : 'studying';
    const confirmMessage =
      nextStatus === 'studying'
        ? 'Mark the entire episode as Studying? This overwrites every segment’s status — including any segments you’ve marked Learned.'
        : 'Reset the entire episode to New? This overwrites every segment’s status — including any Studying or Learned progress.';
    if (!window.confirm(confirmMessage)) {
      closeMenu();
      return;
    }
    closeMenu();
    setStudyToggling(true);
    try {
      const result = await mutateWithOutbox({
        kind: 'episode-status',
        targetId: episodeId,
        status: nextStatus,
        isOnline,
      });
      setStatus(nextStatus);
      if (result.outcome === 'synced') {
        router.refresh();
      } else {
        // Queued: there's no server to re-derive from (and on the offline
        // shell there's no RSC to refresh anyway) -- the optimistic local
        // status carries the flip; give brief feedback, matching this
        // component's existing alert-based pattern.
        alert(WILL_SYNC_ALERT);
      }
    } catch (error: unknown) {
      alert(getErrorMessage(error));
    } finally {
      setStudyToggling(false);
    }
  }

  function openEdit(closeMenu: () => void): void {
    setTitle(episodeTitle);
    setNumber(String(episodeNumber));
    setTitleError(null);
    setNumberError(null);
    setFormError(null);
    closeMenu();
    setEditOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setTitleError(null);
    setNumberError(null);
    setFormError(null);

    const trimmedTitle = title.trim();
    const parsedNumber = Number(number);
    if (!trimmedTitle) {
      setTitleError('Title is required.');
      return;
    }

    if (!Number.isInteger(parsedNumber) || parsedNumber < 1) {
      setNumberError('Episode number must be a positive integer.');
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(`/api/episodes/${episodeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmedTitle, episodeNumber: parsedNumber }),
      });
      const data: EpisodeUpdateResponse = await response
        .json()
        .catch(() => ({} as EpisodeUpdateResponse));

      if (!response.ok) {
        throw new Error(data.error ?? `Save failed (${response.status})`);
      }

      setEditOpen(false);
      if (
        redirectToEditedEpisode &&
        podcastSlug &&
        data.data &&
        data.data.episodeNumber !== episodeNumber
      ) {
        router.push(`/podcasts/${podcastSlug}/episodes/${data.data.episodeNumber}`);
        return;
      }

      router.refresh();
    } catch (error: unknown) {
      setFormError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <ActionMenu ariaLabel={`Actions for ${episodeTitle}`}>
        {({ closeMenu }) => (
          <>
            {status !== 'learned' && status !== undefined && (
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleStudyToggle(closeMenu)}
                disabled={studyToggling}
                className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-canvas-subtle disabled:cursor-not-allowed disabled:opacity-50"
              >
                {status === 'studying' ? (
                  <BookOpenCheck size={16} aria-hidden="true" />
                ) : (
                  <BookOpen size={16} aria-hidden="true" />
                )}
                <span>{status === 'studying' ? 'Stop studying' : 'Start studying'}</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => openEdit(closeMenu)}
              disabled={!isOnline}
              title={!isOnline ? OFFLINE_HINT : undefined}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-canvas-subtle disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Pencil size={16} aria-hidden="true" />
              <span>Edit episode</span>
            </button>
            {podcastSlug && (
              <EpisodeDownloadMenuItem
                episodeId={episodeId}
                episodeTitle={episodeTitle}
                episodeNumber={episodeNumber}
                podcastSlug={podcastSlug}
                closeMenu={closeMenu}
              />
            )}
            <DeleteMenuItem
              deleteUrl={`/api/episodes/${episodeId}`}
              confirmMessage={`Delete episode "${episodeTitle}" permanently? This will delete its audio, transcript, and study data.`}
              menuLabel="Delete episode"
              loadingLabel="Deleting..."
              redirectTo={redirectTo}
              closeMenu={closeMenu}
              disabled={!isOnline}
              disabledHint={OFFLINE_HINT}
            />
          </>
        )}
      </ActionMenu>
      <Modal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit episode"
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          <Input
            label="Title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            error={titleError ?? undefined}
            required
          />
          <Input
            type="number"
            label="Episode number"
            value={number}
            onChange={(event) => setNumber(event.target.value)}
            error={numberError ?? undefined}
            required
          />
          {formError && (
            <p className="text-xs text-error-on-subtle">{formError}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditOpen(false)}
              disabled={saving}
              className="min-h-11"
            >
              Cancel
            </Button>
            <Button type="submit" loading={saving} className="min-h-11">
              {saving ? 'Saving...' : 'Save changes'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
