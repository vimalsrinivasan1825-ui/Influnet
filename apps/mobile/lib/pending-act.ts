/**
 * A decision on a project waits five seconds before it is sent, so a wrong one can
 * be taken back while nobody else has heard of it. The screen shows the result at
 * once (`view`, from previewAct); the server and the other person hear only when the
 * time is up.
 *
 * It lives outside the screens: leaving the project does not lose it, and leaving
 * the app sends it straight away, because a paused app may never wake to do so.
 * components/undo-host.tsx draws the card and the bar.
 */
import { Alert, AppState } from 'react-native';
import { create } from 'zustand';
import type { MomentArt } from '@influnet/core';
import type { ProjectRow } from '@/lib/project-view';

export const UNDO_MS = 5000;

export interface Ask { title: string; body: string; yes: string; no: string; art?: MomentArt; onYes: () => void }

export interface PendingAct {
  key: number;
  projectId: string;
  /** "Draft approved". */
  words: string;
  /** The project as it will look. */
  view: ProjectRow;
  /** Null when it went through, else what to tell the person. */
  commit: () => Promise<string | null>;
  onUndo?: () => void;
  onFailed?: (message: string) => void;
}

interface State {
  ask: Ask | null;
  /** `sent` keeps the new look until the project itself has been read again. */
  now: (PendingAct & { phase: 'waiting' | 'sending' | 'sent' }) | null;
}

export const usePendingAct = create<State>(() => ({ ask: null, now: null }));

let timer: ReturnType<typeof setTimeout> | null = null;
let count = 0;
const stop = () => { if (timer) clearTimeout(timer); timer = null; };

export const askFirst = (ask: Ask) => usePendingAct.setState({ ask });
export const closeAsk = () => usePendingAct.setState({ ask: null });

/** Only one waits at a time: a second decision sends the first. */
export function startPending(act: Omit<PendingAct, 'key'>) {
  void sendNow();
  const key = ++count;
  usePendingAct.setState({ now: { ...act, key, phase: 'waiting' } });
  timer = setTimeout(() => void sendNow(), UNDO_MS);
}

export function undoPending() {
  const { now } = usePendingAct.getState();
  if (now?.phase !== 'waiting') return;
  stop();
  usePendingAct.setState({ now: null });
  now.onUndo?.();
}

export async function sendNow() {
  const { now } = usePendingAct.getState();
  if (now?.phase !== 'waiting') return;
  stop();
  /** A newer decision may have taken the place by the time the server answers. */
  const put = (next: State['now']) => { if (usePendingAct.getState().now?.key === now.key) usePendingAct.setState({ now: next }); };
  put({ ...now, phase: 'sending' });
  const message = await now.commit().catch((e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.'));
  if (message) {
    put(null);
    Alert.alert('That did not go through', message);
    now.onFailed?.(message);
    return;
  }
  put({ ...now, phase: 'sent' });
  // The screen lets go as soon as it has read the project again. This is for when it was closed.
  setTimeout(() => put(null), 6000);
}

/** The project has been read again after the send, so its own data can take over. */
export function settlePending(projectId: string) {
  const { now } = usePendingAct.getState();
  if (now?.projectId === projectId && now.phase === 'sent') usePendingAct.setState({ now: null });
}

AppState.addEventListener('change', (s) => { if (s === 'background') void sendNow(); });
