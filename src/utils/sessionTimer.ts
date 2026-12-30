export interface SessionTimerFields {
  started_at?: string | null;
  paused_at?: string | null;
  paused_seconds?: number | null;
  duration_seconds?: number | null;
  status?: string | null;
  paused?: boolean;
}

function parseTimeMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function sessionElapsedSeconds(session: SessionTimerFields, now = Date.now()): number {
  const status = (session.status ?? '').toLowerCase();
  const pausedSeconds = Math.max(0, Number(session.paused_seconds ?? 0) || 0);
  const isPaused = session.paused === true || status === 'paused' || !!session.paused_at;

  if ((status === 'ended' || isPaused) && session.duration_seconds != null) {
    return Math.max(0, session.duration_seconds);
  }

  const start = parseTimeMs(session.started_at);
  if (start == null) return Math.max(0, session.duration_seconds ?? 0);

  if (isPaused) {
    const pausedAt = parseTimeMs(session.paused_at) ?? now;
    return Math.max(0, Math.floor((pausedAt - start) / 1000) - pausedSeconds);
  }

  return Math.max(0, Math.floor((now - start) / 1000) - pausedSeconds);
}
