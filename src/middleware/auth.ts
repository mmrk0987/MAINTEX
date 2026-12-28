import type { Request, Response, NextFunction } from 'express';
import { adminAuth, getAdminAuthForProject } from '../lib/firebase-admin.ts';
import type { DecodedIdToken } from 'firebase-admin/auth';

export interface AuthRequest extends Request {
  user?: DecodedIdToken | { uid: string; email: string; name?: string };
}

function extractJwtProjectAudience(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson);
    if (typeof payload?.aud === 'string' && payload.aud.trim().length > 0) {
      return payload.aud.trim();
    }
  } catch {
    // ignore decode error
  }
  return null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1].trim();
  if (!token || token.startsWith('custom-domain-session:')) {
    return res.status(401).json({ error: 'Unauthorized: Verified Firebase ID token required' });
  }

  try {
    const tokenAud = extractJwtProjectAudience(token);
    const targetAuth = tokenAud ? getAdminAuthForProject(tokenAud) : adminAuth;
    if (!targetAuth) {
      return res.status(503).json({
        error: 'Firebase project is not configured on the server. Set FIREBASE_PROJECT_ID in environment variables.',
      });
    }
    const decodedToken = await targetAuth.verifyIdToken(token);
    if (!decodedToken.email || decodedToken.email_verified !== true) {
      return res.status(403).json({ error: 'Forbidden: Verified Google email required' });
    }
    req.user = decodedToken;
    return next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};
