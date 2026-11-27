export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api/v1';

export const WEBSOCKET_URL =
  process.env.NEXT_PUBLIC_WEBSOCKET_URL || 'http://localhost:4000';

export function getGuestToken(): string {
  if (typeof window === 'undefined') return '';
  let token = localStorage.getItem('vk_guest_token');
  if (!token) {
    token = crypto.randomUUID();
    localStorage.setItem('vk_guest_token', token);
  }
  return token;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token =
    options.token !== undefined
      ? options.token
      : typeof window !== 'undefined'
        ? localStorage.getItem('vk_access_token')
        : null;
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof window !== 'undefined') {
    headers.set('x-guest-token', getGuestToken());
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    cache: 'no-store',
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(Array.isArray(err.message) ? err.message.join(', ') : err.message || 'API error');
  }
  return res.json() as Promise<T>;
}
