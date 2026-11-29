import type { TournamentState } from '../utils/tournament';
import { api, ApiError } from './client';

const SHARE_KEY = 'gamehub_tournament_share_token';
const SYNC_AT_KEY = 'gamehub_tournament_synced_at';
const PENDING_KEY = 'gamehub_tournament_pending';

type PublishResponse = { data: { token: string; updated_at?: string } };
type PublicResponse = { data: { token: string; updated_at: string; board: TournamentState } };

export type SharedBoard = {
  token: string;
  updatedMs: number;
  board: TournamentState;
};

export function savedShareToken(): string | null {
  return localStorage.getItem(SHARE_KEY);
}

export function savedSyncAt(): number {
  const value = Number(localStorage.getItem(SYNC_AT_KEY) || 0);
  return Number.isFinite(value) ? value : 0;
}

export function markSynced(updatedMs: number) {
  if (!updatedMs) {
    localStorage.removeItem(SYNC_AT_KEY);
    return;
  }
  localStorage.setItem(SYNC_AT_KEY, String(updatedMs));
}

export function isPendingSync(): boolean {
  return localStorage.getItem(PENDING_KEY) === '1';
}

export function markPending(pending: boolean) {
  if (pending) localStorage.setItem(PENDING_KEY, '1');
  else localStorage.removeItem(PENDING_KEY);
}

/** True when the server copy is newer than the copy this PC last agreed on. */
export function serverIsNewer(remoteMs: number, knownMs: number): boolean {
  return remoteMs > knownMs + 1500;
}

function stamp(updatedAt?: string): number {
  const parsed = updatedAt ? Date.parse(updatedAt) : NaN;
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function isSavedTournament(board: unknown): board is TournamentState {
  if (!board || typeof board !== 'object') return false;
  const row = board as TournamentState;
  return typeof row.id === 'string' && row.id.length > 0 && (Array.isArray(row.rounds) || Array.isArray(row.groups));
}

export async function publishTournament(
  board: TournamentState,
  baseUpdatedMs = 0
): Promise<{ token: string; updatedMs: number }> {
  const body: { board: TournamentState; base_updated_at?: string } = { board };
  if (baseUpdatedMs > 0) body.base_updated_at = new Date(baseUpdatedMs).toISOString();
  const res = await api.post<PublishResponse>('/tournament-live', body);
  localStorage.setItem(SHARE_KEY, res.data.token);
  const updatedMs = stamp(res.data.updated_at);
  markSynced(updatedMs);
  markPending(false);
  return { token: res.data.token, updatedMs };
}

export async function fetchMyTournament(): Promise<SharedBoard | null> {
  try {
    const res = await api.get<PublicResponse>('/tournament-live');
    if (!isSavedTournament(res.data.board)) return null;
    if (res.data.token) localStorage.setItem(SHARE_KEY, res.data.token);
    return {
      token: res.data.token,
      updatedMs: stamp(res.data.updated_at),
      board: res.data.board,
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function clearPublishedTournament(baseUpdatedMs = 0): Promise<void> {
  const query =
    baseUpdatedMs > 0
      ? `?base_updated_at=${encodeURIComponent(new Date(baseUpdatedMs).toISOString())}`
      : '';
  try {
    await api.delete(`/tournament-live${query}`);
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  localStorage.removeItem(SHARE_KEY);
  markSynced(0);
  markPending(false);
}

export function publicScoreUrl(): string {
  return `${window.location.origin}/live`;
}

export function overlayScoreUrl(): string {
  return `${window.location.origin}/overlay`;
}

export async function fetchPublicTournament(token?: string): Promise<TournamentState> {
  const path = token
    ? `/public/tournament/${encodeURIComponent(token)}`
    : '/public/tournament';
  const res = await api.get<PublicResponse>(path, { skipAuth: true });
  return res.data.board;
}
