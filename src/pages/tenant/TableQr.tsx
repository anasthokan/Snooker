import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { listGameTypes, listGameUnits } from '../../api';
import { getPlayClub, listTodayBookings, type StaffBookingItem } from '../../api/tablePlay';
import type { GameTypeItem, GameUnitItem } from '../../api/types';
import { useAuth } from '../../context/AuthContext';
import { CurrencyIcon } from '../../components/CurrencyIcon';
import '../public/TablePlay.css';

interface QrCard {
  unit: GameUnitItem;
  gameName: string;
  url: string;
  dataUrl: string;
}

export default function TableQr() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ? Number(user.tenantId) : null;
  const [cards, setCards] = useState<QrCard[]>([]);
  const [bookings, setBookings] = useState<StaffBookingItem[]>([]);
  const [clubSlug, setClubSlug] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!tenantId) {
      setError('Club not found for this login');
      setLoading(false);
      return;
    }
    setError('');
    try {
      const [typesRes, unitsRes, bookingsRes, clubRes] = await Promise.all([
        listGameTypes(),
        listGameUnits(),
        listTodayBookings().catch(() => ({ data: [] as StaffBookingItem[] })),
        getPlayClub(tenantId),
      ]);
      const types = typesRes.data ?? [];
      const units = (unitsRes.data ?? []).filter((u) => u.status !== 'disabled');
      const club = clubRes.data;
      const slugByUnit = new Map((club?.tables ?? []).map((t) => [t.unit_id, t.table_slug || String(t.unit_id)]));
      const nextClubSlug = club?.club_slug || String(tenantId);
      setClubSlug(nextClubSlug);
      const next: QrCard[] = [];
      for (const unit of units) {
        const game = types.find((g: GameTypeItem) => g.id === unit.game_type_id);
        const tableSlug = slugByUnit.get(unit.id) || String(unit.id);
        const url = `${window.location.origin}/play/${nextClubSlug}/${tableSlug}`;
        const dataUrl = await QRCode.toDataURL(url, { width: 240, margin: 1 });
        next.push({
          unit,
          gameName: game?.name ?? 'Table',
          url,
          dataUrl,
        });
      }
      setCards(next);
      setBookings(bookingsRes.data ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load QR codes');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <div className="page-loading"><p>Loading QR codes…</p></div>;

  const clubUrl = clubSlug ? `${window.location.origin}/play/${clubSlug}` : '';

  return (
    <div>
      <div className="page-header no-print">
        <div>
          <h2>Table QR codes</h2>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--text-secondary)' }}>
            Print a code for each table. Players scan, enter their name, and the timer starts automatically.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          Print QR codes
        </button>
      </div>

      {error && <div className="toast-error" style={{ marginBottom: '1rem' }}>{error}</div>}

      {clubUrl && (
        <div className="kpi-card no-print" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
          Club booking link: <a href={clubUrl}>{clubUrl}</a>
        </div>
      )}

      <div className="qr-print-grid">
        {cards.map((card) => (
          <div key={card.unit.id} className="qr-print-card">
            <img src={card.dataUrl} alt={`QR for ${card.unit.unit_name}`} />
            <h3>{card.gameName} {card.unit.unit_name}</h3>
            <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
              <CurrencyIcon />
              {card.unit.weekday_price} / hour
            </p>
            <p className="no-print" style={{ fontSize: '0.75rem', wordBreak: 'break-all' }}>{card.url}</p>
          </div>
        ))}
      </div>

      <div className="no-print" style={{ marginTop: '2rem' }}>
        <h3>Today's QR bookings</h3>
        {bookings.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)' }}>No player bookings yet today.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Table</th>
                  <th>Player</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td>{b.slot_label}</td>
                    <td>{b.label}</td>
                    <td>{b.player_name}</td>
                    <td>{b.player_mobile}</td>
                    <td>{b.status}</td>
                    <td>
                      {b.session_id && (b.status === 'completed' || b.status === 'started') ? (
                        <Link to={`/tenant/session/${b.session_id}/end`} className="btn btn-ghost">
                          Collect bill
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
