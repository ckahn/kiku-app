'use client';

import { useEffect } from 'react';
import { STUDY_STATUS_VALUES, type StudyStatus } from '@/lib/episodeStudyStatus';
import { isTypingTarget, hasModifier } from './keyboardUtils';

const HANDLED_KEYS = new Set(['Space', 'KeyM', 'KeyJ', 'KeyK', 'KeyL', 'ArrowLeft', 'ArrowRight']);

// 1/2/3 (top row or numpad) pick the status in dropdown order: new, studying, learned.
const STATUS_KEYS: Readonly<Record<string, StudyStatus>> = Object.fromEntries(
  STUDY_STATUS_VALUES.flatMap((status, index) => [
    [`Digit${index + 1}`, status],
    [`Numpad${index + 1}`, status],
  ]),
);

interface UseStudyKeyboardShortcutsOptions {
  readonly togglePlay: () => void;
  readonly toggleLoop: () => void;
  readonly prevHref?: string;
  readonly nextHref?: string;
  readonly navigate: (href: string) => void;
  readonly setStatus: (status: StudyStatus) => void;
}

export function useStudyKeyboardShortcuts({
  togglePlay,
  toggleLoop,
  prevHref,
  nextHref,
  navigate,
  setStatus,
}: UseStudyKeyboardShortcutsOptions): void {
  useEffect(() => {
    const keyMap: Record<string, (() => void) | undefined> = {
      Space: togglePlay,
      KeyM: togglePlay,
      KeyL: toggleLoop,
      ArrowLeft: prevHref ? () => navigate(prevHref) : undefined,
      KeyJ: prevHref ? () => navigate(prevHref) : undefined,
      ArrowRight: nextHref ? () => navigate(nextHref) : undefined,
      KeyK: nextHref ? () => navigate(nextHref) : undefined,
    };

    function resolveAction(code: string): (() => void) | undefined {
      const status = STATUS_KEYS[code];
      if (status) return () => setStatus(status);
      return HANDLED_KEYS.has(code) ? keyMap[code] : undefined;
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (hasModifier(e)) return;
      if (isTypingTarget(e.target)) return;

      const action = resolveAction(e.code);
      if (!action) return;

      e.preventDefault();
      action();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay, toggleLoop, prevHref, nextHref, navigate, setStatus]);
}
