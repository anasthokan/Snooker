import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  getPlayBooking,
  startPlayBooking,
  stopPlayBooking,
  type PlayBookingState,
} from '../../api/tablePlay';
import { CurrencyIcon } from '../../components/CurrencyIcon';
import './TablePlay.css';

function formatClock(totalSeconds: number) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
}

function formatBillTime(iso?: string | null) {
  if (!iso) return '–';
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Riyadh',
  });
}

function liveSeconds(state: PlayBookingState, now: number) {
  if (!state.started_at) return state.duration_seconds;
  if (state.status === 'completed' || state.session_status === 'ended') return state.duration_seconds;
  if (state.paused) return state.duration_seconds;
  return Math.max(0, Math.floor((now - new Date(state.started_at).getTime()) / 1000));
}

export default function TablePlaySession() {
  const { token } = useParams();
  const [state, setState] = useState<PlayBookingState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const res = await getPlayBooking(token);
      setState(res.data ?? null);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Booking not found');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
    const poll = setInterval(() => void load(), 4000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load]);

  const handleStart = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const res = await startPlayBooking(token);
      setState(res.data ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start');
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const res = await stopPlayBooking(token);
      setState(res.data ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not stop');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="play-page"><div className="play-shell"><p>Loading…</p></div></div>;
  }

  if (!state) {
    return (
      <div className="play-page">
        <div className="play-shell">
          <div className="toast-error">{error || 'Booking not found'}</div>
        </div>
      </div>
    );
  }

  const seconds = liveSeconds(state, now);
  const runningCharge = ((seconds / 3600) * state.hourly_rate).toFixed(2);
  const bill = state.bill;

  return (
    <div className="play-page">
      <div className="play-shell">
        {error && <div className="toast-error" style={{ marginBottom: '1rem' }}>{error}</div>}

        {state.status === 'completed' && bill ? (
          <div className="play-card">
            <div className="play-card-head play-card-head--green">
              <h2>{state.tenant_name}</h2>
              <p>{state.player_name} | {state.label}</p>
            </div>
            <div className="play-card-body">
              <div className="play-bill-total">
                <CurrencyIcon size={22} />
                {bill.total.toFixed(2)}
              </div>
              <div className="play-bill">
                <div className="play-bill-row"><span>Start</span><span>{formatBillTime(bill.start)}</span></div>
                <div className="play-bill-row"><span>Stop</span><span>{formatBillTime(bill.stop)}</span></div>
                <div className="play-bill-row"><span>Time</span><span>{formatClock(bill.duration_seconds)}</span></div>
                <div className="play-bill-row">
                  <span>Rate</span>
                  <span><CurrencyIcon />{bill.hourly_rate} / hour</span>
                </div>
                {bill.canteen_charge > 0 && (
                  <div className="play-bill-row">
                    <span>Canteen</span>
                    <span><CurrencyIcon />{bill.canteen_charge.toFixed(2)}</span>
                  </div>
                )}
              </div>
              <p style={{ textAlign: 'center', color: 'var(--text-secondary)', marginBottom: 0 }}>
                Pay at the counter. Table is free for the next player.
              </p>
            </div>
          </div>
        ) : state.status === 'started' ? (
          <div className="play-card">
            <div className="play-card-head play-card-head--red">
              <h2>{state.label}</h2>
              <p>{state.player_name} is playing</p>
            </div>
            <div className="play-card-body">
              <div className="play-timer">
                <strong>{formatClock(seconds)}</strong>
                <span><CurrencyIcon />{state.hourly_rate} / hour</span>
              </div>
              <p style={{ textAlign: 'center', marginTop: 0 }}>
                Running bill: <CurrencyIcon />{runningCharge}
              </p>
              <button type="button" className="play-stop-btn" disabled={busy} onClick={() => void handleStop()}>
                {busy ? 'Stopping…' : 'STOP'}
              </button>
            </div>
          </div>
        ) : (
          <div className="play-card">
            <div className="play-card-head play-card-head--green">
              <h2>{state.label}</h2>
              <p>{state.player_name} · {state.slot_label}</p>
            </div>
            <div className="play-card-body">
              <p style={{ marginTop: 0, color: 'var(--text-secondary)' }}>
                Press START when you begin. The timer and bill run from that moment.
              </p>
              <button
                type="button"
                className="play-start-btn"
                disabled={busy || !state.can_start}
                onClick={() => void handleStart()}
              >
                {busy ? 'Starting…' : 'START'}
              </button>
              {!state.can_start && (
                <p style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                  START opens 10 minutes before {state.slot_label}.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
