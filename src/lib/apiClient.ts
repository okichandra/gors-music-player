import { auth } from './firebase';

const SESSION_KEY = 'gors_guest_session_id';

// In-memory local session bearer token (never persisted in localStorage/sessionStorage)
let localSessionToken: string | null = null;

export function setLocalAuthToken(token: string | null): void {
  localSessionToken = token;
}

export function getLocalAuthToken(): string | null {
  return localSessionToken;
}

function getGuestSessionId(): string {
  try {
    let id = localStorage.getItem(SESSION_KEY);
    if (!id) {
      id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return 'default_browser';
  }
}

export async function gorsFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Gors-Session', getGuestSessionId());
  headers.set('X-Requested-With', 'GORS');

  if (localSessionToken) {
    headers.set('Authorization', `Bearer ${localSessionToken}`);
  } else {
    const user = auth.currentUser;
    if (user) {
      try {
        const token = await user.getIdToken();
        headers.set('Authorization', `Bearer ${token}`);
      } catch {
        // Fallback to guest session or cookie if token refresh fails
      }
    }
  }

  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers,
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = `Request failed (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      if (text) msg = text;
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}
