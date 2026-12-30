import { API_BASE_URL } from './config';
import { api } from './client';

async function publicRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers as Record<string, string>) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (body as { message?: string }).message || res.statusText;
    throw new Error(msg);
  }
  return body as T;
}

export interface PlayTableItem {
  unit_id: number;
  game_type_id: number;
  game_type_name: string;
  unit_name: string;
  label: string;
  table_slug?: string;
  hourly_rate: number;
  status: 'available' | 'occupied' | 'paused' | 'maintenance';
}

export interface PlayClubData {
  tenant_id: number;
  tenant_name: string;
  club_slug?: string;
  tables: PlayTableItem[];
}

export interface PlaySlot {
  slot_start: string;
  slot_end: string;
  label: string;
  available: boolean;
  reason?: string | null;
}

export interface PlayTableDetail {
  tenant_id: number;
  tenant_name: string;
  club_slug?: string;
  unit_id: number;
  game_type_id: number;
  game_type_name: string;
  unit_name: string;
  label: string;
  table_slug?: string;
  hourly_rate: number;
  status: string;
  can_start_now: boolean;
  slots: PlaySlot[];
}

export interface PlayOrderItem {
  id: number;
  player_id: number;
  player_name: string;
  product_id: number;
  product_name: string;
  quantity: number;
  price: number;
  line_total: number;
  label: string;
}

export interface PlayCanteenProduct {
  id: number;
  name: string;
  price: number;
  category: string;
  status: string;
}

export interface PlayBill {
  start?: string | null;
  stop?: string | null;
  duration_seconds: number;
  hourly_rate: number;
  game_charge: number;
  canteen_charge: number;
  subtotal?: number;
  vat_percent?: number;
  vat_amount?: number;
  total: number;
  orders?: PlayOrderItem[];
  split_player_count?: number | null;
  per_head_cost?: number | null;
  per_head_low?: number | null;
  per_head_high?: number | null;
  players_paying_low?: number | null;
  players_paying_high?: number | null;
}

export interface PlayBookingState {
  token: string;
  status: 'booked' | 'started' | 'completed' | 'cancelled';
  tenant_id: number;
  tenant_name: string;
  unit_id: number;
  label: string;
  game_type_name: string;
  player_name: string;
  player_mobile: string;
  players?: { id: number; name: string }[];
  slot_start: string;
  slot_end: string;
  slot_label: string;
  hourly_rate: number;
  can_start: boolean;
  session_id?: number | null;
  session_status?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  duration_seconds: number;
  paused_seconds?: number;
  paused_at?: string | null;
  game_charge: number;
  canteen_charge?: number;
  orders?: PlayOrderItem[];
  paused: boolean;
  vat_percent?: number;
  vat_amount?: number;
  subtotal?: number;
  split_player_count?: number | null;
  per_head_cost?: number | null;
  per_head_low?: number | null;
  per_head_high?: number | null;
  players_paying_low?: number | null;
  players_paying_high?: number | null;
  bill?: PlayBill | null;
}

export interface StaffBookingItem {
  id: number;
  token: string;
  status: string;
  player_name: string;
  player_mobile: string;
  slot_start: string;
  slot_label: string;
  unit_id: number;
  label: string;
  session_id?: number | null;
}

export function getPlayClub(clubKey: string | number) {
  return publicRequest<{ data?: PlayClubData }>(`/public/play/${encodeURIComponent(String(clubKey))}`);
}

export function getPlayTable(clubKey: string | number, tableKey: string | number) {
  return publicRequest<{ data?: PlayTableDetail }>(
    `/public/play/${encodeURIComponent(String(clubKey))}/tables/${encodeURIComponent(String(tableKey))}`
  );
}

export function bookPlayTable(
  clubKey: string | number,
  tableKey: string | number,
  payload: { player_name: string; player_mobile: string; slot_start?: string | null; start_now?: boolean }
) {
  return publicRequest<{ data?: PlayBookingState }>(
    `/public/play/${encodeURIComponent(String(clubKey))}/tables/${encodeURIComponent(String(tableKey))}/book`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function getPlayBooking(token: string) {
  return publicRequest<{ data?: PlayBookingState }>(`/public/play/session/${encodeURIComponent(token)}`);
}

export function startPlayBooking(token: string) {
  return publicRequest<{ data?: PlayBookingState }>(`/public/play/session/${encodeURIComponent(token)}/start`, {
    method: 'POST',
  });
}

export function stopPlayBooking(token: string) {
  return publicRequest<{ data?: PlayBookingState }>(`/public/play/session/${encodeURIComponent(token)}/stop`, {
    method: 'POST',
  });
}

export function splitPlayBooking(token: string, playerCount: number) {
  return publicRequest<{ data?: PlayBookingState }>(`/public/play/session/${encodeURIComponent(token)}/split`, {
    method: 'POST',
    body: JSON.stringify({ player_count: playerCount }),
  });
}

export function splitStaffSession(sessionId: number, playerCount: number) {
  return api.post<{ data?: { session_id: number; split_player_count: number } }>(
    `/play/sessions/${sessionId}/split`,
    { player_count: playerCount }
  );
}

export function getPlayCanteen(token: string) {
  return publicRequest<{ data?: PlayCanteenProduct[] }>(
    `/public/play/session/${encodeURIComponent(token)}/canteen`
  );
}

export function addPlayCanteenOrder(token: string, productId: number, quantity = 1, playerName?: string) {
  return publicRequest<{ data?: PlayBookingState }>(
    `/public/play/session/${encodeURIComponent(token)}/canteen`,
    {
      method: 'POST',
      body: JSON.stringify({ product_id: productId, quantity, player_name: playerName }),
    }
  );
}

export function deletePlayCanteenOrder(token: string, orderId: number) {
  return publicRequest<{ data?: PlayBookingState }>(
    `/public/play/session/${encodeURIComponent(token)}/canteen/${orderId}`,
    { method: 'DELETE' }
  );
}

export function listTodayBookings() {
  return api.get<{ data?: StaffBookingItem[] }>('/play/bookings');
}
