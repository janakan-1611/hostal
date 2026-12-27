import { demoExportCsv, demoRequest } from './demoAdapter';
import { FIREBASE_ENABLED, firebaseExportCsv, firebaseRequest } from './firebaseSync';

export const SYNC_MODE: 'firebase' | 'backend' | 'local' = FIREBASE_ENABLED
  ? 'firebase'
  : import.meta.env.VITE_DEMO_MODE === 'true'
  ? 'local'
  : 'backend';
export const DEMO_MODE = SYNC_MODE === 'local';
export const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || window.location.origin;

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

async function tryRefresh(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) {
          accessToken = null;
          return null;
        }
        const data = await res.json();
        accessToken = data.accessToken ?? null;
        return accessToken;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, message: string, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
  retry = true
): Promise<T> {
  if (SYNC_MODE === 'firebase') {
    return firebaseRequest<T>(path, options);
  }
  if (SYNC_MODE === 'local') {
    return demoRequest<T>(path, options);
  }
  const headers = new Headers(options.headers);
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && retry && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    const newToken = await tryRefresh();
    if (newToken) {
      return apiFetch<T>(path, options, false);
    }
  }

  if (!res.ok) {
    let payload: { error?: { message?: string; code?: string; details?: unknown } } | null = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    throw new ApiError(
      res.status,
      payload?.error?.message || `Request failed (${res.status})`,
      payload?.error?.code || 'HTTP_ERROR',
      payload?.error?.details
    );
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function fetchAuthorizedBlobUrl(path: string): Promise<string> {
  const headers = new Headers();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(`${API_BASE}${path}`, { headers, credentials: 'include' });
  if (!res.ok) throw new Error('Unable to load attachment');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function downloadCsv(path: string, filename: string) {
  if (SYNC_MODE === 'firebase' || SYNC_MODE === 'local') {
    const csv = SYNC_MODE === 'firebase' ? await firebaseExportCsv(path) : demoExportCsv(path);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  const headers = new Headers();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(`${API_BASE}${path}`, { headers, credentials: 'include' });
  if (!res.ok) throw new Error('Export failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
