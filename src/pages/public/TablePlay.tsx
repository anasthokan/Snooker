import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  bookPlayTable,
  getPlayClub,
  getPlayTable,
  type PlayClubData,
  type PlayTableDetail,
} from '../../api/tablePlay';
import { CurrencyIcon } from '../../components/CurrencyIcon';
import './TablePlay.css';

type Step = 'slots' | 'entry';

export default function TablePlay() {
  const { clubKey, tableKey } = useParams();
  const navigate = useNavigate();
  const clubSlug = (clubKey ?? '').trim();
  const tableSlug = (tableKey ?? '').trim();

  const [club, setClub] = useState<PlayClubData | null>(null);
  const [table, setTable] = useState<PlayTableDetail | null>(null);
  const [step, setStep] = useState<Step>('slots');
  const [slotStart, setSlotStart] = useState<string | null>(null);
  const [startNow, setStartNow] = useState(false);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!clubSlug) {
      setError('Invalid club QR');
      setLoading(false);
      return;
    }
    setError('');
    try {
      if (tableSlug) {
        const res = await getPlayTable(clubSlug, tableSlug);
        setTable(res.data ?? null);
        setClub(null);
      } else {
        const res = await getPlayClub(clubSlug);
        setClub(res.data ?? null);
        setTable(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load tables');
    } finally {
      setLoading(false);
    }
  }, [clubSlug, tableSlug]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedLabel = useMemo(() => {
    if (startNow) return 'Start now';
    return table?.slots.find((s) => s.slot_start === slotStart)?.label ?? '';
  }, [slotStart, startNow, table]);

  const chooseSlot = (value: string | null, now: boolean) => {
    setSlotStart(value);
    setStartNow(now);
    setStep('entry');
  };

  const submit = async () => {
    if (!table) return;
    setSaving(true);
    setError('');
    try {
      const res = await bookPlayTable(clubSlug || table.tenant_id, table.table_slug || table.unit_id, {
        player_name: name.trim(),
        player_mobile: mobile.trim(),
        slot_start: startNow ? null : slotStart,
        start_now: startNow,
      });
      const token = res.data?.token;
      if (!token) throw new Error('Booking failed');
      localStorage.setItem(`play_token_${table.tenant_id}_${table.unit_id}`, token);
      navigate(`/play/session/${token}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not book table');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="play-page">
        <div className="play-shell"><p>Loading…</p></div>
      </div>
    );
  }

  return (
    <div className="play-page">
      <div className="play-shell">
        {error && <div className="toast-error" style={{ marginBottom: '1rem' }}>{error}</div>}

        {club && (
          <>
            <div className="play-brand">
              <h1>{club.tenant_name}</h1>
              <p>Choose your table</p>
            </div>
            <div className="play-table-list">
              {club.tables.map((item) => (
                <button
                  key={item.unit_id}
                  type="button"
                  className={`play-table-row ${item.status !== 'available' ? 'play-table-row--busy' : ''}`}
                  onClick={() => navigate(`/play/${club.club_slug || club.tenant_id}/${item.table_slug || item.unit_id}`)}
                >
                  <div>
                    <strong>{item.label}</strong>
                    <span>
                      <CurrencyIcon />
                      {item.hourly_rate} / hour
                    </span>
                  </div>
                  <span>{item.status === 'available' ? 'Free' : item.status === 'maintenance' ? 'Closed' : 'In play'}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {table && step === 'slots' && (
          <div className="play-card">
            <div className={`play-card-head ${table.status === 'available' ? 'play-card-head--green' : 'play-card-head--red'}`}>
              <h2>{table.label}</h2>
              <p>Today's free times · {table.tenant_name}</p>
            </div>
            <div className="play-card-body">
              {table.can_start_now && (
                <button type="button" className="btn btn-primary play-now" onClick={() => chooseSlot(null, true)}>
                  Start now
                </button>
              )}
              <div className="play-slot-grid">
                {table.slots.map((slot) => (
                  <button
                    key={slot.slot_start}
                    type="button"
                    className={`play-slot ${slot.available ? '' : 'play-slot--band'}`}
                    disabled={!slot.available}
                    onClick={() => chooseSlot(slot.slot_start, false)}
                  >
                    {slot.label}
                    {!slot.available ? ' · Closed' : ''}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {table && step === 'entry' && (
          <div className="play-card">
            <div className="play-card-head play-card-head--green">
              <h2>Player entry</h2>
              <p>{table.label} | {selectedLabel}</p>
            </div>
            <div className="play-card-body">
              <div className="form-group">
                <label className="form-label">Name</label>
                <input className="form-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ahmed" />
              </div>
              <div className="form-group">
                <label className="form-label">Phone number</label>
                <input
                  className="form-input"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="98XXXXXXXX"
                  inputMode="tel"
                />
              </div>
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={saving || name.trim().length < 2 || mobile.trim().length < 8}
                onClick={() => void submit()}
              >
                {saving ? 'Booking…' : 'Confirm booking'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ width: '100%', marginTop: '0.6rem' }}
                onClick={() => setStep('slots')}
              >
                Back
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
