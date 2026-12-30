import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  addPlayCanteenOrder,
  getPlayBooking,
  getPlayCanteen,
  splitPlayBooking,
  startPlayBooking,
  stopPlayBooking,
  type PlayBookingState,
  type PlayCanteenProduct,
} from '../../api/tablePlay';
import { CurrencyIcon } from '../../components/CurrencyIcon';
import { sessionElapsedSeconds } from '../../utils/sessionTimer';
import { playersPayLabel, splitBillAmount } from '../../utils/billSplit';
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
  return sessionElapsedSeconds({
    started_at: state.started_at,
    paused_at: state.paused_at,
    paused_seconds: state.paused_seconds,
    duration_seconds: state.duration_seconds,
    status: state.session_status ?? (state.paused ? 'paused' : state.status === 'completed' ? 'ended' : 'active'),
    paused: state.paused,
  }, now);
}

export default function TablePlaySession() {
  const { token } = useParams();
  const [state, setState] = useState<PlayBookingState | null>(null);
  const [products, setProducts] = useState<PlayCanteenProduct[]>([]);
  const [showCanteen, setShowCanteen] = useState(false);
  const [orderName, setOrderName] = useState('');
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [playerCountInput, setPlayerCountInput] = useState('');
  const [editingSplit, setEditingSplit] = useState(false);
  const autoStarted = useRef(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const res = await getPlayBooking(token);
      let next = res.data ?? null;
      if (next?.status === 'booked' && !autoStarted.current) {
        autoStarted.current = true;
        const started = await startPlayBooking(token);
        next = started.data ?? next;
      }
      setState(next);
      setOrderName((current) => current || next?.player_name || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Booking not found');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadCanteen = useCallback(async () => {
    if (!token) return;
    try {
      const res = await getPlayCanteen(token);
      setProducts(res.data ?? []);
    } catch {
      setProducts([]);
    }
  }, [token]);

  useEffect(() => {
    void load();
    const poll = setInterval(() => void load(), 1000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load]);

  useEffect(() => {
    if (state?.status === 'started') void loadCanteen();
  }, [state?.status, loadCanteen]);

  const handleStop = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const res = await stopPlayBooking(token);
      setState(res.data ?? null);
      setShowCanteen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not stop');
    } finally {
      setBusy(false);
    }
  };

  const handleAddItem = async (productId: number) => {
    if (!token) return;
    const guestName = orderName.trim();
    if (guestName.length < 2) {
      setError('Enter the name of the person ordering');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await addPlayCanteenOrder(token, productId, 1, guestName);
      setState(res.data ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add item');
    } finally {
      setBusy(false);
    }
  };

  const handleSplit = async () => {
    if (!token) return;
    const count = Number(playerCountInput);
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      setError('Enter how many players played, from 1 to 20');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await splitPlayBooking(token, count);
      setState(res.data ?? null);
      setEditingSplit(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not split the bill');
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
  const canteenCharge = Number(state.canteen_charge ?? 0);
  const orders = state.orders ?? state.bill?.orders ?? [];
  const bill = state.bill;
  const splitCount = bill?.split_player_count ?? state.split_player_count ?? null;
  const split = splitCount && bill ? splitBillAmount(bill.total, splitCount) : null;
  const askPlayerCount = state.status === 'completed' && (!splitCount || editingSplit);
  const vatPercent = bill?.vat_percent ?? state.vat_percent ?? 15;
  const runningSubtotal = Number(runningCharge) + canteenCharge;
  const runningVat = Number((runningSubtotal * (vatPercent / 100)).toFixed(2));
  const categories = [...new Set(products.map((p) => p.category || 'Canteen'))];
  const knownNames = [...new Set([
    state.player_name,
    ...(state.players ?? []).map((p) => p.name),
    ...orders.map((o) => o.player_name),
  ].filter(Boolean))];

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
                <div className="play-bill-row">
                  <span>Table</span>
                  <span><CurrencyIcon />{bill.game_charge.toFixed(2)}</span>
                </div>
                {orders.length > 0 && (
                  <div className="play-order-list">
                    {orders.map((order) => (
                      <div key={order.id} className="play-bill-row">
                        <span>{order.label}</span>
                        <span><CurrencyIcon />{order.line_total.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {bill.canteen_charge > 0 && (
                  <div className="play-bill-row">
                    <span>Canteen</span>
                    <span><CurrencyIcon />{bill.canteen_charge.toFixed(2)}</span>
                  </div>
                )}
                <div className="play-bill-row">
                  <span>Subtotal</span>
                  <span><CurrencyIcon />{(bill.subtotal ?? bill.game_charge + bill.canteen_charge).toFixed(2)}</span>
                </div>
                <div className="play-bill-row">
                  <span>VAT ({vatPercent}%)</span>
                  <span><CurrencyIcon />{(bill.vat_amount ?? 0).toFixed(2)}</span>
                </div>
              </div>
              {askPlayerCount ? (
                <div className="play-split">
                  <label className="form-label" htmlFor="play-player-count">How many players played?</label>
                  <input
                    id="play-player-count"
                    className="form-input"
                    type="number"
                    min={1}
                    max={20}
                    inputMode="numeric"
                    value={playerCountInput}
                    onChange={(e) => setPlayerCountInput(e.target.value)}
                    placeholder="4"
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%', marginTop: '0.75rem' }}
                    disabled={busy}
                    onClick={() => void handleSplit()}
                  >
                    Show per head cost
                  </button>
                </div>
              ) : splitCount && split ? (
                <div className="play-split">
                  <div className="play-bill-row">
                    <span>Players</span>
                    <span>{splitCount}</span>
                  </div>
                  {split.playersPayingHigh > 0 && split.playersPayingLow > 0 ? (
                    <>
                      <div className="play-per-head">
                        <span>{playersPayLabel(split.playersPayingLow)}</span>
                        <strong>
                          <CurrencyIcon size={20} />
                          {split.perHeadLow.toFixed(2)}
                        </strong>
                      </div>
                      <div className="play-per-head">
                        <span>{playersPayLabel(split.playersPayingHigh)}</span>
                        <strong>
                          <CurrencyIcon size={20} />
                          {split.perHeadHigh.toFixed(2)}
                        </strong>
                      </div>
                    </>
                  ) : (
                    <div className="play-per-head">
                      <span>Per head cost</span>
                      <strong>
                        <CurrencyIcon size={20} />
                        {split.perHeadLow.toFixed(2)}
                      </strong>
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setPlayerCountInput(String(splitCount));
                      setEditingSplit(true);
                    }}
                  >
                    Change player count
                  </button>
                </div>
              ) : null}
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
                Running bill: <CurrencyIcon />{(runningSubtotal + runningVat).toFixed(2)}
              </p>
              <p style={{ textAlign: 'center', marginTop: '-0.4rem', color: 'var(--text-secondary)' }}>
                Table <CurrencyIcon />{runningCharge}
                {canteenCharge > 0 ? <> + Canteen <CurrencyIcon />{canteenCharge.toFixed(2)}</> : null}
                {' '}+ VAT <CurrencyIcon />{runningVat.toFixed(2)}
              </p>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: '100%', marginBottom: '0.7rem' }}
                onClick={() => setShowCanteen((open) => !open)}
              >
                {showCanteen ? 'Hide canteen' : 'Canteen'}
              </button>
              {showCanteen && (
                <div className="play-canteen">
                  <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                    <label className="form-label">Who is ordering?</label>
                    <input
                      className="form-input"
                      value={orderName}
                      onChange={(e) => setOrderName(e.target.value)}
                      placeholder="Abdullah"
                    />
                  </div>
                  {knownNames.length > 0 && (
                    <div className="play-name-chips">
                      {knownNames.map((name) => (
                        <button
                          key={name}
                          type="button"
                          className={`play-name-chip ${orderName.trim().toLowerCase() === name.toLowerCase() ? 'play-name-chip--active' : ''}`}
                          onClick={() => setOrderName(name)}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                  {categories.map((cat) => (
                    <div key={cat} className="play-canteen-group">
                      <div className="play-canteen-cat">{cat}</div>
                      {products
                        .filter((p) => (p.category || 'Canteen') === cat)
                        .map((product) => (
                          <button
                            key={product.id}
                            type="button"
                            className="play-canteen-item"
                            disabled={busy}
                            onClick={() => void handleAddItem(product.id)}
                          >
                            <span>{product.name}</span>
                            <span><CurrencyIcon />{product.price}</span>
                          </button>
                        ))}
                    </div>
                  ))}
                  {products.length === 0 && (
                    <p style={{ color: 'var(--text-secondary)', margin: 0 }}>No canteen items available.</p>
                  )}
                  <div className="play-order-list">
                    {orders.length === 0 ? (
                      <p style={{ color: 'var(--text-secondary)' }}>No canteen orders yet.</p>
                    ) : (
                      orders.map((order) => (
                        <div key={order.id} className="play-bill-row">
                          <span>{order.label}</span>
                          <span>
                            <CurrencyIcon />{order.line_total.toFixed(2)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
              <button type="button" className="play-stop-btn" disabled={busy} onClick={() => void handleStop()}>
                STOP
              </button>
            </div>
          </div>
        ) : (
          <div className="play-card">
            <div className="play-card-head play-card-head--green">
              <h2>{state.label}</h2>
              <p>{state.player_name}</p>
            </div>
            <div className="play-card-body">
              <p style={{ marginTop: 0, color: 'var(--text-secondary)' }}>
                Starting the timer…
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
