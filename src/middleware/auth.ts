import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { sqliteGetSessionUser, type LocalUserDTO } from '../db/localSqlite.ts';

export interface AuthUserContext {
  uid: string;
  email?: string;
  name?: string;
  provider: 'local_sqlite' | 'firebase';
}

export interface AuthRequest extends Request {
  user?: AuthUserContext;
  listenerUid: string;
}

export const SESSION_COOKIE_NAME = 'gors_session';

export function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

export function extractAuthToken(req: Request): {
  token: string | null;
  viaCookie: boolean;
} {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

function isSameOriginSafeForCookieMutation(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'GORS') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

async function resolveUserFromRequest(req: Request): Promise<AuthUserContext | null> {
  const { token, viaCookie } = extractAuthToken(req);
  if (!token) return null;

  if (token.startsWith('gors_local_')) {
    if (viaCookie && !isSameOriginSafeForCookieMutation(req)) {
      return null;
    }
    const localUser: LocalUserDTO | null = sqliteGetSessionUser(token);
    if (!localUser) return null;
    return {
      uid: localUser.uid,
      email: localUser.email,
      name: localUser.displayName,
      provider: 'local_sqlite',
    };
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      provider: 'firebase',
    };
  } catch {
    return null;
  }
}

export const requireAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const user = await resolveUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized: Please sign in first' });
  }
  (req as AuthRequest).user = user;
  (req as AuthRequest).listenerUid = user.uid;
  next();
};

export const optionalAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const sessionHeader = req.headers['x-gors-session'];
  const guestSession =
    typeof sessionHeader === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(sessionHeader)
      ? `guest_${sessionHeader}`
      : 'guest_default';

  (req as AuthRequest).listenerUid = guestSession;

  const user = await resolveUserFromRequest(req);
  if (user) {
    (req as AuthRequest).user = user;
    (req as AuthRequest).listenerUid = user.uid;
  }
  next();
};
