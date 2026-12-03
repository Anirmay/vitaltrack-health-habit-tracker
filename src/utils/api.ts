import { clearUserOfflineData, enqueueOfflineMutation } from './offlineQueue';

const DEFAULT_NATIVE_API_BASE_URL = 'https://vitaltrack-app.onrender.com';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const NATIVE_TOKEN_KEY = 'vitaltrack_native_session';

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function buildApiUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const base = API_BASE_URL || (isNativeCapacitor() ? DEFAULT_NATIVE_API_BASE_URL : '');
  return `${base}${path}`;
}

export function getNativeAuthHeaders(): Record<string, string> {
  if (!isNativeCapacitor()) return {};
  const token = localStorage.getItem(NATIVE_TOKEN_KEY);
  const headers: Record<string, string> = { 'x-client-platform': 'native' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export function getNativeSessionToken(): string | null {
  if (!isNativeCapacitor() || typeof localStorage === 'undefined') return null;
  return localStorage.getItem(NATIVE_TOKEN_KEY);
}

export function setNativeSessionToken(token?: string | null): void {
  if (!isNativeCapacitor()) return;
  if (token) {
    localStorage.setItem(NATIVE_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(NATIVE_TOKEN_KEY);
  }
}

let currentAuthEpoch = 0;

export function bumpAuthEpoch(): number {
  currentAuthEpoch += 1;
  return currentAuthEpoch;
}

export function getAuthEpoch(): number {
  return currentAuthEpoch;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T = unknown>(
  url: string,
  options: RequestInit & { queueOffline?: boolean } = {},
): Promise<T> {
  const { queueOffline, headers, ...rest } = options;
  const requestEpoch = currentAuthEpoch;

  try {
    const res = await fetch(buildApiUrl(url), {
      ...rest,
      signal: rest.signal || (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(12000) : undefined),
      credentials: 'include',
      headers: {
        ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
        ...getNativeAuthHeaders(),
        ...(headers || {}),
      },
    });

    const isJson = res.headers.get('content-type')?.includes('application/json');
    const data = isJson ? await res.json() : null;

    if (res.status === 401 && requestEpoch === currentAuthEpoch && !url.includes('/api/auth/me')) {
      setNativeSessionToken(null);
      window.dispatchEvent(new CustomEvent('vitaltrack:unauthorized'));
    }

    if (!res.ok) {
      throw new ApiError(
        data?.error || `Request failed (${res.status})`,
        res.status,
        data?.code,
      );
    }

    if (data && typeof data === 'object' && 'sessionToken' in data && typeof data.sessionToken === 'string') {
      setNativeSessionToken(data.sessionToken);
    }

    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;

    if (queueOffline && rest.method && rest.body) {
      await enqueueOfflineMutation({
        url,
        method: rest.method as 'PUT' | 'POST' | 'PATCH',
        body: JSON.parse(rest.body as string),
      });
      return { ok: true, queuedOffline: true } as T;
    }

    throw new ApiError('Network unavailable. Check your connection.', 0, 'NETWORK_ERROR');
  }
}
