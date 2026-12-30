import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import type { CompletedSession } from '../../types';
import type { GameTypeItem, GameUnitItem, OrderItem, ProductItem, SessionItem } from '../../api/types';
import {
  calculateBill,
  getSession,
  listGameTypes,
  listGameUnits,
  listOrdersBySession,
  listPaymentsBySession,
  listProducts,
} from '../../api';
import { loadCompletedSessions } from './CompletedSessions';
import { CurrencyIcon } from '../../components/CurrencyIcon';
import { splitBillAmount } from '../../utils/billSplit';

const VAT_PERCENT = 15;

type PaymentRow = {
  amount?: number | string;
  method?: string;
  status?: string;
};

function canteenTotalFromOrders(orders: OrderItem[]): number {
  return orders.reduce((sum, o) => sum + Number(o.price) * o.quantity, 0);
}

function formatDuration(startedAt?: string, endedAt?: string, durationSeconds?: number): string {
  if (durationSeconds != null && durationSeconds >= 0) {
    const total = Math.round(durationSeconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }
  if (!startedAt || !endedAt) return '–';
  const mins = Math.max(0, Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m} min`;
}

function asPaymentRows(raw: unknown[] | undefined): PaymentRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is PaymentRow => Boolean(item) && typeof item === 'object');
}

export default function CompletedSessionDetail() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [localSession, setLocalSession] = useState<CompletedSession | null>(null);
  const [apiSession, setApiSession] = useState<SessionItem | null>(null);
  const [gameTypes, setGameTypes] = useState<GameTypeItem[]>([]);
  const [gameUnits, setGameUnits] = useState<GameUnitItem[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [bill, setBill] = useState<{
    subtotal?: number;
    vat?: number;
    vat_amount?: number;
    discount_amount?: number;
    total?: number;
    duration_seconds?: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');

  useEffect(() => {
    if (!sessionId) return;
    const all = loadCompletedSessions();
    const found = all.find((s) => s.id === String(sessionId));
    setLocalSession(found ?? null);
  }, [sessionId]);

  useEffect(() => {
    async function loadApiData() {
      if (!sessionId) return;
      const id = Number(sessionId);
      if (Number.isNaN(id)) {
        setLoading(false);
        setApiError('Session not found.');
        return;
      }
      setLoading(true);
      setApiError('');
      try {
        const [sessRes, ordRes, prodRes, typesRes, unitsRes, payRes] = await Promise.all([
          getSession(id),
          listOrdersBySession(id),
          listProducts(),
          listGameTypes(),
          listGameUnits(),
          listPaymentsBySession(id).catch(() => ({ data: [] as unknown[] })),
        ]);
        const session = sessRes.data ?? null;
        setApiSession(session);
        setOrders(ordRes.data ?? []);
        setProducts(prodRes.data ?? []);
        setGameTypes(typesRes.data ?? []);
        setGameUnits(unitsRes.data ?? []);
        setPayments(asPaymentRows(payRes.data));

        if (session) {
          const discount = localSession?.discount ?? 0;
          try {
            const billRes = await calculateBill({
              session_id: id,
              vat_percent: VAT_PERCENT,
              discount_amount: discount,
            });
            setBill(billRes.data ?? null);
          } catch {
            setBill(null);
          }
        } else {
          setBill(null);
        }
      } catch (e) {
        setApiSession(null);
        setOrders([]);
        setProducts([]);
        setPayments([]);
        setBill(null);
        setApiError(e instanceof Error ? e.message : 'Failed to load session from backend');
      } finally {
        setLoading(false);
      }
    }
    void loadApiData();
  }, [sessionId, localSession?.discount]);

  const gameTypeName = useMemo(() => {
    if (apiSession?.game_type_name) return apiSession.game_type_name;
    const fromTypes = gameTypes.find((g) => g.id === apiSession?.game_type_id);
    if (fromTypes) return fromTypes.name;
    return localSession?.gameTypeName || '–';
  }, [apiSession, gameTypes, localSession]);

  const unitName = useMemo(() => {
    if (apiSession?.game_unit_name) return apiSession.game_unit_name;
    const fromUnits = gameUnits.find((u) => u.id === apiSession?.game_unit_id);
    if (fromUnits) return fromUnits.unit_name;
    return localSession?.unitName || '–';
  }, [apiSession, gameUnits, localSession]);

  if (!sessionId) {
    return (
      <div>
        <p>Session not found.</p>
        <button type="button" className="btn btn-primary" onClick={() => navigate('/tenant/completed-sessions')}>
          Back to Completed Sessions
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div>
        <div className="page-header">
          <h2>Session #{sessionId} Summary</h2>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/tenant/completed-sessions')}>
            ← Back to Completed Sessions
          </button>
        </div>
        <div className="kpi-card" style={{ padding: '2rem', textAlign: 'center' }}>
          Loading…
        </div>
      </div>
    );
  }

  if (!apiSession && !localSession) {
    return (
      <div>
        <p>{apiError || 'Details for this completed session are not available.'}</p>
        <button type="button" className="btn btn-primary" onClick={() => navigate('/tenant/completed-sessions')}>
          Back to Completed Sessions
        </button>
      </div>
    );
  }

  const startedAt = apiSession?.started_at ?? localSession?.startedAt;
  const endedAt = apiSession?.ended_at ?? localSession?.endedAt;
  const startedLabel = startedAt ? format(new Date(startedAt), 'dd MMM yyyy, HH:mm') : '–';
  const endedLabel = endedAt ? format(new Date(endedAt), 'dd MMM yyyy, HH:mm') : '–';
  const playerCount = apiSession?.players?.length ?? localSession?.playerCount ?? 0;
  const playerNames = apiSession?.players?.map((p) => p.name).filter(Boolean).join(', ');

  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const apiCanteenTotal = canteenTotalFromOrders(orders);
  const canteenTotal = orders.length > 0 ? apiCanteenTotal : (localSession?.canteenTotal ?? 0);

  const gameCharge = bill?.subtotal != null ? Number(bill.subtotal) - canteenTotal : (localSession?.gameCharge ?? 0);
  const displayGameCharge = gameCharge >= 0 ? gameCharge : (bill?.subtotal ?? localSession?.gameCharge ?? 0);
  const vatFromApi = bill?.vat_amount ?? bill?.vat;
  const vatDisplay =
    vatFromApi != null
      ? vatFromApi
      : localSession?.vat != null && localSession.vat > 0
        ? localSession.vat
        : Math.round(((displayGameCharge + canteenTotal) * (VAT_PERCENT / 100)) * 100) / 100;
  const discount = bill?.discount_amount ?? localSession?.discount ?? 0;
  const totalAmount = bill?.total ?? localSession?.totalAmount ?? displayGameCharge + canteenTotal + Number(vatDisplay) - discount;
  const splitCount = apiSession?.split_player_count && apiSession.split_player_count > 0 ? apiSession.split_player_count : 0;
  const split = splitCount ? splitBillAmount(Number(totalAmount), splitCount) : null;

  const paid = payments.length > 0;
  const paymentMethods = payments
    .map((p) => p.method)
    .filter((m): m is string => Boolean(m));
  const paymentLabel = paid
    ? paymentMethods.length > 0
      ? `Paid — ${paymentMethods.join(', ')}`
      : 'Paid'
    : localSession
      ? `${localSession.paymentMode === 'single' ? 'Single payment' : 'Split payment'} — ${localSession.paymentMethod}`
      : 'Unpaid — collect at the counter';

  return (
    <div>
      <div className="page-header">
        <h2>Session #{sessionId} Summary</h2>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {!paid && apiSession && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate(`/tenant/session/${sessionId}/end`)}
            >
              Collect bill
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/tenant/completed-sessions')}>
            ← Back to Completed Sessions
          </button>
        </div>
      </div>
      <div className="kpi-card" style={{ padding: '1.5rem', maxWidth: 640 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', rowGap: '0.75rem', columnGap: '2rem' }}>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Game</div>
            <div>{gameTypeName}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Unit</div>
            <div>{unitName}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Players</div>
            <div>
              {playerCount}
              {playerNames ? ` (${playerNames})` : ''}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Duration</div>
            <div>{formatDuration(startedAt, endedAt, bill?.duration_seconds)}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Started</div>
            <div>{startedLabel}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Ended</div>
            <div>{endedLabel}</div>
          </div>
        </div>

        <hr style={{ margin: '1.5rem 0', borderColor: 'var(--border-subtle)' }} />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', rowGap: '0.75rem', columnGap: '2rem' }}>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Game charge</div>
            <div>
              <CurrencyIcon />
              {displayGameCharge}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Canteen total</div>
            <div>
              <CurrencyIcon />
              {canteenTotal}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>VAT ({VAT_PERCENT}%)</div>
            <div>
              <CurrencyIcon />
              {vatDisplay}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Discount</div>
            <div>
              <CurrencyIcon />
              {discount}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Total amount</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>
              <CurrencyIcon />
              {totalAmount}
            </div>
          </div>
          {splitCount > 0 && split && (
            <>
              <div>
                <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Players played</div>
                <div>{splitCount}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Per head cost</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                  {split.playersPayingHigh > 0 && split.playersPayingLow > 0 ? (
                    <>
                      {split.playersPayingLow} × <CurrencyIcon />{split.perHeadLow.toFixed(2)}
                      <div>
                        {split.playersPayingHigh} × <CurrencyIcon />{split.perHeadHigh.toFixed(2)}
                      </div>
                    </>
                  ) : (
                    <>
                      <CurrencyIcon />
                      {split.perHeadLow.toFixed(2)}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Payment</div>
            <div>{paymentLabel}</div>
          </div>
        </div>

        {orders.length > 0 && (
          <>
            <hr style={{ margin: '1.5rem 0', borderColor: 'var(--border-subtle)' }} />
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
              Canteen products
            </div>
            <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: 14 }}>
              {orders.map((o) => {
                const product = productMap[o.product_id];
                const productName = product?.name ?? `Product #${o.product_id}`;
                const playerName = apiSession?.players?.find((p) => p.id === o.player_id)?.name ?? 'Player';
                const lineTotal = Number(o.price) * o.quantity;
                return (
                  <li key={o.id}>
                    {productName} {playerName}
                    {o.quantity > 1 ? ` × ${o.quantity}` : ''} = <CurrencyIcon />
                    {lineTotal}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {apiSession?.players && apiSession.players.length > 0 && (
          <>
            <hr style={{ margin: '1.5rem 0', borderColor: 'var(--border-subtle)' }} />
            <div style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
              Player details
            </div>
            <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: 14 }}>
              {apiSession.players.map((p) => (
                <li key={p.id}>
                  {p.name}
                  {p.mobile ? ` (${p.mobile})` : ''}
                  {p.membership_id ? ` • ID: ${p.membership_id}` : ''}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {apiError && (
        <div className="toast-error" style={{ marginTop: '1rem', maxWidth: 640 }}>
          {apiError}
        </div>
      )}
    </div>
  );
}
