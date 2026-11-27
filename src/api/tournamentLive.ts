import type { BracketMatch, TournamentState } from '../utils/tournament';
import { api, ApiError } from './client';

const SHARE_KEY = 'gamehub_tournament_share_token';
const SYNC_AT_KEY = 'gamehub_tournament_synced_at';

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

function stamp(updatedAt?: string): number {
  const parsed = updatedAt ? Date.parse(updatedAt) : NaN;
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function isSavedTournament(board: unknown): board is TournamentState {
  if (!board || typeof board !== 'object') return false;
  const row = board as TournamentState;
  return typeof row.id === 'string' && row.id.length > 0 && (Array.isArray(row.rounds) || Array.isArray(row.groups));
}

function countRounds(rounds: BracketMatch[][] | undefined): number {
  let score = 0;
  for (const round of rounds ?? []) {
    for (const match of round) {
      if (match.slotA || match.slotB) score += 1;
      if (match.winnerId) score += 5;
      score += match.frames?.length ?? 0;
    }
  }
  return score;
}

/** How far a board has progressed, so the fuller copy wins on the first sync. */
export function tournamentActivity(board: TournamentState): number {
  const groups = (board.groups ?? []).reduce((sum, group) => sum + countRounds(group.rounds), 0);
  return countRounds(board.rounds) + groups + countRounds(board.finalFour);
}

export async function publishTournament(board: TournamentState): Promise<{ token: string; updatedMs: number }> {
  const res = await api.post<PublishResponse>('/tournament-live', { board });
  localStorage.setItem(SHARE_KEY, res.data.token);
  const updatedMs = stamp(res.data.updated_at);
  markSynced(updatedMs);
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

export async function clearPublishedTournament(): Promise<void> {
  try {
    await api.delete('/tournament-live');
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  localStorage.removeItem(SHARE_KEY);
  markSynced(0);
}

export function publicScoreUrl(): string {
  return `${window.location.origin}/live`;
}

export async function fetchPublicTournament(token?: string): Promise<TournamentState> {
  const path = token
    ? `/public/tournament/${encodeURIComponent(token)}`
    : '/public/tournament';
  const res = await api.get<PublicResponse>(path, { skipAuth: true });
  return res.data.board;
}
