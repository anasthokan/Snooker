import type { TournamentState } from '../utils/tournament';
import { api } from './client';

const SHARE_KEY = 'gamehub_tournament_share_token';

type PublishResponse = { data: { token: string } };
type PublicResponse = { data: { token: string; updated_at: string; board: TournamentState } };

export function savedShareToken(): string | null {
  return localStorage.getItem(SHARE_KEY);
}

export async function publishTournament(board: TournamentState): Promise<string> {
  const res = await api.post<PublishResponse>('/tournament-live', { board });
  localStorage.setItem(SHARE_KEY, res.data.token);
  return res.data.token;
}

export function publicScoreUrl(token: string): string {
  return `${window.location.origin}/live/${token}`;
}

export async function fetchPublicTournament(token: string): Promise<TournamentState> {
  const res = await api.get<PublicResponse>(`/public/tournament/${encodeURIComponent(token)}`, {
    skipAuth: true,
  });
  return res.data.board;
}
