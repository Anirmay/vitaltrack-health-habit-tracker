import { enqueueOfflineMutation } from './offlineQueue';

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

  try {
    const res = await fetch(url, {
      ...rest,
      credentials: 'include',
      headers: {
        ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
        ...(headers || {}),
      },
    });

    const isJson = res.headers.get('content-type')?.includes('application/json');
    const data = isJson ? await res.json() : null;

    if (!res.ok) {
      throw new ApiError(
        data?.error || `Request failed (${res.status})`,
        res.status,
        data?.code,
      );
    }

    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;

    // Network failure (offline)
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
