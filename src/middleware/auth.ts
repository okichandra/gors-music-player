import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  listenerUid: string;
}

export const requireAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    (req as AuthRequest).user = decodedToken;
    (req as AuthRequest).listenerUid = decodedToken.uid;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

export const optionalAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  const sessionHeader = req.headers['x-gors-session'];
  const guestSession =
    typeof sessionHeader === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(sessionHeader)
      ? `guest_${sessionHeader}`
      : 'guest_default';

  (req as AuthRequest).listenerUid = guestSession;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split('Bearer ')[1];
    try {
      const decodedToken = await adminAuth.verifyIdToken(token);
      (req as AuthRequest).user = decodedToken;
      (req as AuthRequest).listenerUid = decodedToken.uid;
    } catch {
      // Invalid optional token falls back to guest listener namespace
    }
  }
  next();
};
