import {
  API_BASE_URL,
  clearAccessToken,
  clearRefreshToken,
  getAccessToken,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
} from './config';

export class ApiError extends Error {
  status: number;
  body?: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

let refreshing: Promise<boolean> | null = null;
let showingLogin = false;

function endSessionAndShowLogin() {
  if (showingLogin || typeof window === 'undefined') return;
  const path = window.location.pathname;
  const alreadyPublic =
    path === '/login' ||
    path.startsWith('/customer/login') ||
    path.startsWith('/signup') ||
    path.startsWith('/forgot-password') ||
    path.startsWith('/live') ||
    path.startsWith('/overlay') ||
    path.startsWith('/pay') ||
    path.startsWith('/play');
  let customer = path.startsWith('/customer');
  try {
    const raw = sessionStorage.getItem('gamehub_user');
    if (raw && JSON.parse(raw).role === 'customer') customer = true;
  } catch {
    // Ignore a broken saved session and still send staff to the login screen.
  }
  clearAccessToken();
  clearRefreshToken();
  sessionStorage.removeItem('gamehub_user');
  if (alreadyPublic) return;
  showingLogin = true;
  window.location.replace(customer ? '/customer/login' : '/login');
}

async function refreshAccessToken(): Promise<boolean> {
  const refresh = getRefreshToken();
  if (!refresh) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const body = await res.json();
    const access = body?.data?.access_token;
    if (typeof access !== 'string' || !access) return false;
    setAccessToken(access);
    if (typeof body?.data?.refresh_token === 'string' && body.data.refresh_token) {
      setRefreshToken(body.data.refresh_token);
    }
    return true;
  } catch {
    return false;
  }
}

function refreshOnce(): Promise<boolean> {
  if (!refreshing) {
    refreshing = refreshAccessToken().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

async function request<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {},
  attempt = 0
): Promise<T> {
  const { skipAuth, ...init } = options;
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string>),
  };
  if (!skipAuth) {
    const token = getAccessToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...init, headers, cache: 'no-store' });
  if (res.status === 401 && !skipAuth) {
    if (attempt === 0) {
      const renewed = await refreshOnce();
      if (renewed) return request<T>(path, options, 1);
    }
    endSessionAndShowLogin();
  }
  let body: unknown;
  const ct = res.headers.get('content-type');
  if (ct?.includes('application/json')) {
    try {
      body = await res.json();
    } catch {
      body = await res.text();
    }
  } else {
    body = await res.text();
  }
  if (!res.ok) {
    const msg =
      typeof body === 'object' && body !== null
        ? String(
            (body as { message?: unknown }).message ??
              (body as { detail?: unknown }).detail ??
              res.statusText
          )
        : res.statusText || 'Request failed';
    throw new ApiError(msg, res.status, body);
  }
  return body as T;
}

export const api = {
  get: <T>(path: string, opts?: { skipAuth?: boolean }) =>
    request<T>(path, { method: 'GET', ...opts }),

  post: <T>(path: string, body?: unknown, opts?: { skipAuth?: boolean }) =>
    request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined, ...opts }),

  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),

  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),

  delete: <T>(path: string) =>
    request<T>(path, { method: 'DELETE' }),
};
