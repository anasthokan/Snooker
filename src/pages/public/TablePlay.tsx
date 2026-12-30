import { useCallback, useEffect, useState } from 'react';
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

export default function TablePlay() {
  const { clubKey, tableKey } = useParams();
  const navigate = useNavigate();
  const clubSlug = (clubKey ?? '').trim();
  const tableSlug = (tableKey ?? '').trim();

  const [club, setClub] = useState<PlayClubData | null>(null);
  const [table, setTable] = useState<PlayTableDetail | null>(null);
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

  const submit = async () => {
    if (!table) return;
    setSaving(true);
    setError('');
    try {
      const res = await bookPlayTable(clubSlug || table.tenant_id, table.table_slug || table.unit_id, {
        player_name: name.trim(),
        player_mobile: mobile.trim(),
        slot_start: null,
        start_now: true,
      });
      const token = res.data?.token;
      if (!token) throw new Error('Could not start table');
      localStorage.setItem(`play_token_${table.tenant_id}_${table.unit_id}`, token);
      navigate(`/play/session/${token}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start table');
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

  const tableBusy = table ? table.status !== 'available' || !table.can_start_now : false;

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

        {table && tableBusy && (
          <div className="play-card">
            <div className="play-card-head play-card-head--red">
              <h2>{table.label}</h2>
              <p>{table.tenant_name}</p>
            </div>
            <div className="play-card-body">
              <p style={{ marginTop: 0 }}>
                {table.status === 'maintenance'
                  ? 'This table is closed right now.'
                  : 'This table is already in play. Please choose another table or wait until it is free.'}
              </p>
            </div>
          </div>
        )}

        {table && !tableBusy && (
          <div className="play-card">
            <div className="play-card-head play-card-head--green">
              <h2>{table.label}</h2>
              <p>{table.tenant_name} · Timer starts when you confirm</p>
            </div>
            <div className="play-card-body">
              <p style={{ marginTop: 0, color: 'var(--text-secondary)' }}>
                Enter your name to start. Usage time and charges are calculated from this moment.
              </p>
              <div className="form-group">
                <label className="form-label">Name</label>
                <input className="form-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Anas" />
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
                {saving ? 'Starting…' : 'Start playing'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
