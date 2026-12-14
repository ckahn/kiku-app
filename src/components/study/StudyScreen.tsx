'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useCallback } from 'react';
import { Check, Copy, Play, Repeat, Square } from 'lucide-react';
import type { Segment } from '@/db/schema';
import type { StudyGuideContent } from '@/lib/api/types';
import { loadStudyGuideContent } from '@/lib/offline/studyGuideLoader';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { saveEpisodeFocusState } from '@/components/player/studyNavigation';
import SegmentStatusControl from '@/components/SegmentStatusControl';
import { useAudioEngine } from '@/hooks/useAudioEngine';
import { audioEngine } from '@/lib/audio/audioEngine';
import { useMediaSession } from '@/hooks/useMediaSession';
import { segmentStartSec } from '@/components/player/segmentUtils';
import { useStudyKeyboardShortcuts } from '@/components/player/useStudyKeyboardShortcuts';
import { useSegmentStatus } from '@/hooks/useSegmentStatus';

// LLM sometimes echoes kana words as their own reading — skip when redundant
function hasDistinctReading(reading: string | undefined, text: string): boolean {
  return !!reading && reading !== text;
}

interface StudyScreenProps {
  readonly segment: Pick<
    Segment,
    'id' | 'segmentIndex' | 'textRaw' | 'textFurigana' | 'furiganaStatus' | 'furiganaWarning' | 'startMs' | 'endMs' | 'studyStatus'
  >;
  readonly totalSegments: number;
  readonly audioUrl: string;
  readonly studyGuideUrl: string;
  readonly backHref: string;
  readonly prevHref?: string;
  readonly nextHref?: string;
}

interface StudySectionProps {
  readonly title: string;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  readonly children: React.ReactNode;
}

function getClientErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return 'Unexpected error';
}

function StudySection({ title, isOpen, onToggle, children }: StudySectionProps) {
  return (
    <section className="rounded-lg border border-border bg-surface">
      <button
        type="button"
        className="flex min-h-11 w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-sm font-semibold text-ink"
        aria-label={title}
        aria-expanded={isOpen}
        onClick={onToggle}
      >
        <span>{title}</span>
        <span className="text-muted">{isOpen ? '−' : '+'}</span>
      </button>
      {isOpen && <div className="border-t border-border px-4 py-4">{children}</div>}
    </section>
  );
}

type PlaybackRate = 0.5 | 0.75 | 1;
const PLAYBACK_RATES: PlaybackRate[] = [1, 0.75, 0.5];
const SEGMENT_ACTION_BUTTON_CLASS = 'h-11 w-11 shrink-0 cursor-pointer inline-flex items-center justify-center transition-colors';

export default function StudyScreen({
  segment,
  totalSegments,
  audioUrl,
  studyGuideUrl,
  backHref,
  prevHref,
  nextHref,
}: StudyScreenProps) {
  const router = useRouter();
  const engine = useAudioEngine(audioUrl);
  const isOnline = useOnlineStatus();
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  const [openSections, setOpenSections] = useState({
    vocabulary: true,
    grammar: false,
    breakdown: false,
    translation: false,
  });
  const [studyGuide, setStudyGuide] = useState<StudyGuideContent | null>(null);
  // True when we're online but the guide came from the local store (transient
  // network failure) — it may be stale, so the user gets a subtle hint.
  // Offline cache reads are expected behavior and set this false.
  const [showingSavedCopy, setShowingSavedCopy] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const segmentStatus = useSegmentStatus(segment.id, segment.studyStatus);

  useEffect(() => {
    saveEpisodeFocusState({ episodeHref: backHref, segmentId: segment.id });
  }, [backHref, segment.id]);

  // Reset playback rate to 1x when leaving the study screen — the rate is
  // stored on the singleton engine and should not bleed into the episode page.
  useEffect(() => {
    return () => { audioEngine.setPlaybackRate(1); };
  }, []);

  useEffect(() => {
    let isCancelled = false;

    async function fetchStudyGuide() {
      try {
        setIsLoading(true);
        setErrorMessage(null);
        const { content, source } = await loadStudyGuideContent(segment.id, studyGuideUrl, {
          isOnline,
        });

        if (!isCancelled) {
          setStudyGuide(content);
          // A cache read while online means the network failed and this copy
          // may be stale; a cache read while offline is just how offline works.
          setShowingSavedCopy(source === 'cache' && isOnline);
        }
      } catch (error: unknown) {
        if (!isCancelled) {
          setErrorMessage(getClientErrorMessage(error));
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    void fetchStudyGuide();

    return () => {
      isCancelled = true;
    };
  }, [segment.id, studyGuideUrl, isOnline]);

  // Sync a new engine error to the error message. Done during render (React's
  // "storing information from previous renders" pattern) instead of from an
  // effect. Starts from null so an error already present at mount is shown.
  const [prevEngineError, setPrevEngineError] = useState<string | null>(null);
  if (engine.error !== prevEngineError) {
    setPrevEngineError(engine.error);
    if (engine.error) {
      setErrorMessage(engine.error);
    }
  }

  // Sync engine isPlaying to local state (handles external stops, e.g. file end)
  if (!engine.isPlaying && isPlaying) {
    setIsPlaying(false);
  }

  // Enforce the segment boundary on the audio rendering thread rather than
  // from a currentTime effect: a hidden page (locked phone screen) stops being
  // serviced requestAnimationFrame, so such an effect never fires while the
  // audio graph plays on into the rest of the episode. The engine wraps a loop
  // natively and schedules its own stop when looping is off.
  useEffect(() => {
    const endSec = segment.endMs / 1000;
    audioEngine.setBoundary(
      isLooping
        ? { kind: 'loop', startSec: segmentStartSec(segment), endSec }
        : { kind: 'stop', endSec },
    );
  }, [isLooping, segment]);

  const stopPlayback = useCallback(() => {
    audioEngine.seek(segmentStartSec(segment));
    audioEngine.pause();
    setIsPlaying(false);
  }, [segment]);

  const playFromSegmentStart = useCallback(() => {
    setErrorMessage(null);
    setIsPlaying(true);
    audioEngine.play(segmentStartSec(segment));
  }, [segment]);

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      stopPlayback();
    } else {
      playFromSegmentStart();
    }
  }, [isPlaying, stopPlayback, playFromSegmentStart]);

  // OS media controls. Play must restart the segment: after a stop boundary
  // the engine rewinds to the file start, so the element's default play
  // action would play the episode from 0:00 up to this segment's end.
  useMediaSession({ play: playFromSegmentStart, pause: stopPlayback });

  const toggleLoop = useCallback(() => setIsLooping((prev) => !prev), []);
  const navigate = useCallback((href: string) => router.push(href), [router]);

  useStudyKeyboardShortcuts({
    togglePlay,
    toggleLoop,
    prevHref,
    nextHref,
    navigate,
    setStatus: segmentStatus.changeStatus,
  });

  function cyclePlaybackRate() {
    const next = PLAYBACK_RATES[(PLAYBACK_RATES.indexOf(playbackRate) + 1) % PLAYBACK_RATES.length];
    audioEngine.setPlaybackRate(next);
    setPlaybackRate(next);
  }

  function toggleSection(section: keyof typeof openSections) {
    setOpenSections((current) => ({
      ...current,
      [section]: !current[section],
    }));
  }

  function handleBack() {
    saveEpisodeFocusState({ episodeHref: backHref, segmentId: segment.id });
    router.push(backHref);
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1 text-sm text-muted transition-colors hover:text-ink"
        >
          ← Full episode
        </button>
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted">Segment {segment.segmentIndex + 1} of {totalSegments}</p>
          <div className="flex items-center gap-3">
            {prevHref ? (
              <Link href={prevHref} className="inline-flex min-h-11 min-w-11 cursor-pointer items-center text-sm text-muted transition-colors hover:text-ink">
                ← Previous
              </Link>
            ) : (
              <span className="text-sm text-muted/40 select-none">← Previous</span>
            )}
            {nextHref ? (
              <Link href={nextHref} className="inline-flex min-h-11 min-w-11 cursor-pointer items-center text-sm text-muted transition-colors hover:text-ink">
                Next →
              </Link>
            ) : (
              <span className="text-sm text-muted/40 select-none">Next →</span>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-ink">Study</h1>
          <SegmentStatusControl segmentId={segment.id} {...segmentStatus} />
        </div>
      </header>

      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm">
        <div className="space-y-3">
          <div
            className="text-xl text-ink font-jp leading-loose"
            dangerouslySetInnerHTML={{ __html: segment.textFurigana }}
          />

          {segment.furiganaStatus === 'suspect' && (
            <p
              role="alert"
              className="rounded-md bg-warning-subtle px-3 py-2 text-xs text-warning-on-subtle"
            >
              {segment.furiganaWarning ?? 'This furigana may contain mistakes.'}
            </p>
          )}

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={isPlaying ? stopPlayback : playFromSegmentStart}
                aria-label={isPlaying ? 'Stop audio' : 'Play audio'}
                className={`${SEGMENT_ACTION_BUTTON_CLASS} rounded-full bg-primary text-white hover:bg-primary-hover`}
              >
                {isPlaying ? <Square size={18} /> : <Play size={18} />}
              </button>
              <button
                type="button"
                onClick={() => setIsLooping((prev) => !prev)}
                aria-label="Toggle loop"
                aria-pressed={isLooping}
                className={`${SEGMENT_ACTION_BUTTON_CLASS} rounded-md ${isLooping ? 'bg-primary-subtle text-primary' : 'text-muted hover:text-ink hover:bg-muted/20'}`}
              >
                <Repeat size={16} />
              </button>
              <button
                type="button"
                onClick={cyclePlaybackRate}
                aria-label={`Playback speed: ${playbackRate}×`}
                className={`${SEGMENT_ACTION_BUTTON_CLASS} rounded-md text-xs font-medium tabular-nums ${playbackRate !== 1 ? 'bg-primary-subtle text-primary' : 'text-muted hover:text-ink hover:bg-muted/20'}`}
              >
                {playbackRate}×
              </button>
            </div>
            <button
              type="button"
              aria-label={copied ? 'Copied!' : 'Copy segment text'}
              onClick={() => {
                void navigator.clipboard.writeText(segment.textRaw).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                });
              }}
              className={`${SEGMENT_ACTION_BUTTON_CLASS} rounded-md hover:bg-muted/20 ${copied ? 'text-ink' : 'text-muted hover:text-ink'}`}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
            </button>
          </div>
        </div>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-error-subtle bg-error-subtle px-4 py-3 text-sm text-error-on-subtle"
        >
          {errorMessage}
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-12" aria-label="Loading study guide">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-primary" />
        </div>
      ) : (
        <div className="space-y-3">
          {showingSavedCopy && (
            <p className="text-xs text-muted">
              Showing a saved copy — check your connection.
            </p>
          )}
          <StudySection
            title="Vocabulary"
            isOpen={openSections.vocabulary}
            onToggle={() => toggleSection('vocabulary')}
          >
            {!studyGuide ? (
              <p className="text-sm text-muted">Vocabulary will appear here.</p>
            ) : (
              <ul className="space-y-3">
                {studyGuide.vocabulary.map((item) => (
                  <li key={item.id} className="space-y-1">
                    <p className="text-base font-semibold text-ink font-jp">{item.japanese}</p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
                      {hasDistinctReading(item.reading ?? undefined, item.japanese) && (
                        <span>{item.reading}</span>
                      )}
                      {item.partOfSpeech && <span>{item.partOfSpeech}</span>}
                    </div>
                    {item.dictionaryForm !== item.japanese && (
                      <p className="text-sm text-muted font-jp">{item.dictionaryForm}</p>
                    )}
                    <p className="text-sm text-ink">{item.meaning}</p>
                  </li>
                ))}
              </ul>
            )}
          </StudySection>

          <StudySection
            title="Grammar"
            isOpen={openSections.grammar}
            onToggle={() => toggleSection('grammar')}
          >
            {!studyGuide ? (
              <p className="text-sm text-muted">Grammar notes will appear here.</p>
            ) : (
              <ul className="space-y-3">
                {studyGuide.structures.map((item) => (
                  <li key={item.id} className="space-y-1">
                    <p className="text-base font-semibold text-ink font-jp">{item.pattern}</p>
                    {hasDistinctReading(item.reading ?? undefined, item.pattern) && (
                      <p className="text-sm text-muted">{item.reading}</p>
                    )}
                    <p className="text-sm text-ink">{item.meaning}</p>
                    {item.note && <p className="text-sm text-muted">{item.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </StudySection>

          <StudySection
            title="Breakdown"
            isOpen={openSections.breakdown}
            onToggle={() => toggleSection('breakdown')}
          >
            {!studyGuide ? (
              <p className="text-sm text-muted">Breakdown notes will appear here.</p>
            ) : (
              <ol className="space-y-3">
                {studyGuide.breakdown
                  .slice()
                  .sort((left, right) => left.order - right.order)
                  .map((item) => (
                    <li key={item.id} className="space-y-1">
                      <p className="text-base font-semibold text-ink font-jp">{item.japanese}</p>
                      <p className="text-sm text-ink">{item.cue}</p>
                    </li>
                  ))}
              </ol>
            )}
          </StudySection>
          <StudySection
            title="English translation"
            isOpen={openSections.translation}
            onToggle={() => toggleSection('translation')}
          >
            {!studyGuide ? (
              <p className="text-sm text-muted">Translation will appear here.</p>
            ) : (
              <p className="text-sm leading-6 text-ink">{studyGuide.translation.fullEnglish}</p>
            )}
          </StudySection>
        </div>
      )}

    </div>
  );
}
