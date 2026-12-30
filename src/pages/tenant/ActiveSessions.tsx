import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { ActiveSession } from '../../types';
import { listSessions, listGameTypes, listGameUnits, pauseSession, resumeSession, ApiError } from '../../api';
import type { SessionItem, GameTypeItem, GameUnitItem, SessionTimerActionResult } from '../../api/types';
import { sessionElapsedSeconds } from '../../utils/sessionTimer';

function formatTime(totalSeconds: number) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
}

function toActiveSession(
  s: SessionItem,
  gameTypes: GameTypeItem[],
  gameUnits: GameUnitItem[]
): ActiveSession {
  const gameType = gameTypes.find((g) => g.id === s.game_type_id);
  const gameUnit = gameUnits.find((u) => u.id === s.game_unit_id);
  const startedAt = s.started_at ?? new Date().toISOString();
  const players = (s.players ?? []).map((p) => ({
    id: String(p.id),
    name: p.name,
    mobile: p.mobile ?? undefined,
    membershipId: p.membership_id ?? undefined,
    canteenItems: [],
  }));
  return {
    id: String(s.id),
    gameTypeId: String(s.game_type_id),
    gameTypeName: s.game_type_name ?? gameType?.name ?? '',
    unitId: String(s.game_unit_id),
    unitName: s.game_unit_name ?? gameUnit?.unit_name ?? '',
    players,
    startedAt,
    pausedAt: s.paused_at ?? undefined,
    pausedSeconds: s.paused_seconds ?? 0,
    durationSeconds: s.duration_seconds ?? undefined,
    isPaused: s.status === 'paused' || !!s.paused_at,
  };
}

function sessionTimerFields(session: ActiveSession) {
  return {
    started_at: session.startedAt,
    paused_at: session.pausedAt,
    paused_seconds: session.pausedSeconds,
    duration_seconds: session.durationSeconds,
    status: session.isPaused ? 'paused' : 'active',
  };
}

function SessionCard({
  session,
  onPauseResume,
}: {
  session: ActiveSession;
  onPauseResume: (action: 'pause' | 'resume') => Promise<SessionTimerActionResult | undefined>;
}) {
  const [timer, setTimer] = useState(session);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const pendingPaused = useRef<boolean | null>(null);
  const displaySeconds = sessionElapsedSeconds(sessionTimerFields(timer), now);

  useEffect(() => {
    if (loading) return;
    if (pendingPaused.current !== null) {
      if (session.isPaused === pendingPaused.current) {
        pendingPaused.current = null;
        setTimer(session);
      }
      return;
    }
    setTimer(session);
  }, [session, loading]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, []);

  const handleToggle = async () => {
    if (loading) return;
    setLoading(true);
    setActionError('');
    const elapsedNow = sessionElapsedSeconds(sessionTimerFields(timer), Date.now());
    const wasPaused = timer.isPaused;
    const previous = timer;
    try {
      if (!wasPaused) {
        setTimer((current) => ({
          ...current,
          isPaused: true,
          pausedAt: new Date().toISOString(),
          durationSeconds: elapsedNow,
        }));
      }
      const result = await onPauseResume(wasPaused ? 'resume' : 'pause');
      const serverSeconds =
        typeof result?.duration_seconds === 'number' ? Math.max(0, result.duration_seconds) : elapsedNow;
      pendingPaused.current = !wasPaused;
      if (wasPaused) {
        const startMs = new Date(timer.startedAt).getTime();
        const pausedSeconds =
          typeof result?.paused_seconds === 'number'
            ? Math.max(0, result.paused_seconds)
            : Math.max(0, Math.floor((Date.now() - startMs) / 1000) - serverSeconds);
        setTimer((current) => ({
          ...current,
          isPaused: false,
          pausedAt: undefined,
          pausedSeconds,
          durationSeconds: serverSeconds,
        }));
      } else {
        setTimer((current) => ({
          ...current,
          isPaused: true,
          pausedAt: result?.paused_at ?? current.pausedAt ?? new Date().toISOString(),
          pausedSeconds: result?.paused_seconds ?? current.pausedSeconds,
          durationSeconds: serverSeconds,
        }));
      }
    } catch (e) {
      pendingPaused.current = null;
      setTimer(previous);
      const msg =
        e instanceof ApiError && e.body != null && typeof e.body === 'object' && 'detail' in (e.body as object)
          ? String((e.body as { detail: unknown }).detail)
          : e instanceof Error
            ? e.message
            : 'Pause / Resume failed';
      setActionError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="kpi-card" style={{ padding: '1.5rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
      <div>
        <div style={{ fontSize: '2rem', fontVariantNumeric: 'tabular-nums', marginBottom: '0.5rem' }}>
          {formatTime(displaySeconds)}
        </div>
        <div style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>
          {session.gameTypeName} — {session.unitName}
        </div>
        {actionError && (
          <div className="toast-error" style={{ marginBottom: '0.75rem', fontSize: '0.9rem' }}>{actionError}</div>
        )}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={handleToggle} disabled={loading}>
            {timer.isPaused ? 'Resume' : 'Pause'}
          </button>
          <Link to={`/tenant/session/${session.id}/canteen`} className="btn btn-ghost">Add Canteen</Link>
          <Link to={`/tenant/session/${session.id}/end`} className="btn btn-primary">End Session</Link>
        </div>
      </div>
      <div>
        <div style={{ fontWeight: 600, marginBottom: '0.5rem' }}>Players</div>
        <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
          {session.players.map((p) => (
            <li key={p.id}>{p.name} {p.mobile ? `(${p.mobile})` : ''}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function ActiveSessions() {
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const [sessRes, typesRes, unitsRes] = await Promise.all([
        listSessions(),
        listGameTypes(),
        listGameUnits(),
      ]);
      const types = typesRes.data ?? [];
      const units = unitsRes.data ?? [];
      const list = (sessRes.data ?? [])
        .filter((s) => {
          const status = (s.status ?? '').toLowerCase();
          return status === 'active' || status === 'paused';
        })
        .map((s) => toActiveSession(s, types, units));
      setSessions(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load sessions');
      if (!background) setSessions([]);
    } finally {
      if (!background) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(() => load(true), 3000);
    return () => clearInterval(interval);
  }, [load]);

  const handlePauseResume = useCallback(async (sessionId: string, action: 'pause' | 'resume') => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;
    const id = Number(sessionId);
    if (!Number.isInteger(id) || id < 1) return;
    const res = action === 'resume'
      ? await resumeSession({ session_id: id })
      : await pauseSession({ session_id: id });
    const result = res.data;
    setSessions((current) =>
      current.map((item) => {
        if (item.id !== sessionId) return item;
        const paused = action === 'pause' || result?.status === 'paused';
        return {
          ...item,
          isPaused: paused,
          pausedAt: paused ? (result?.paused_at ?? new Date().toISOString()) : undefined,
          pausedSeconds: result?.paused_seconds ?? item.pausedSeconds,
          durationSeconds: result?.duration_seconds ?? item.durationSeconds,
        };
      })
    );
    return result;
  }, [sessions]);

  return (
    <div>
      <div className="page-header">
        <h2>Active Sessions</h2>
        <Link to="/tenant/start-game" className="btn btn-primary">Start New Game</Link>
      </div>
      {error && <div className="toast-error" style={{ marginBottom: '1rem' }}>{error}</div>}
      {loading ? (
        <div className="kpi-card" style={{ padding: '2rem', textAlign: 'center' }}>Loading sessions…</div>
      ) : sessions.length === 0 ? (
        <div className="kpi-card" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
          No active sessions. <Link to="/tenant/start-game">Start a game</Link>.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {sessions.map((session) => (
            <SessionCard
              key={session.id}
              session={session}
              onPauseResume={(action) => handlePauseResume(session.id, action)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
