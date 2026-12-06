import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, UserRole } from '../src/shared/types.ts';
import { store } from './store.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export interface SessionPayload {
  userId: string;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(str: string): Buffer {
  const padLen = (4 - (str.length % 4)) % 4;
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

export function signSessionToken(userId: string, role: UserRole): string {
  const payload: SessionPayload = {
    userId,
    role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest();
  return `${encoded}.${base64UrlEncode(sig)}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sigStr] = parts;
  if (!encoded || !sigStr) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest();
  const actualSig = base64UrlDecode(sigStr);
  if (expectedSig.length !== actualSig.length) return null;
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded).toString('utf-8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (parsed.role !== 'owner' && parsed.role !== 'driver') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function resolveAuthUser(payload: SessionPayload): AuthUser | null {
  const db = store.getState();
  if (payload.role === 'owner') {
    const hasBiometric = db.webauthnCredentials.some(
      (c) => c.role === 'owner' && c.userId === db.owner.id
    );
    return {
      id: db.owner.id,
      role: 'owner',
      name: db.owner.name,
      hasBiometric,
    };
  }
  const driver = db.drivers.find((d) => d.id === payload.userId && d.active);
  if (!driver) return null;
  const hasBiometric = db.webauthnCredentials.some(
    (c) => c.role === 'driver' && c.userId === driver.id
  );
  return {
    id: driver.id,
    role: 'driver',
    name: driver.name,
    driverCode: driver.driverCode,
    assignedVehicleId: driver.assignedVehicleId,
    hasBiometric,
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  const user = resolveAuthUser(payload);
  if (!user) {
    res.status(401).json({ error: 'Account not found or inactive' });
    return;
  }
  req.authUser = user;
  next();
}

export function requireOwner(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'owner') {
    res.status(403).json({ error: 'Owner permissions required' });
    return;
  }
  next();
}

// In-memory WebAuthn challenge store with 5 minute TTL
interface PendingChallenge {
  challenge: string;
  userId?: string;
  role: UserRole;
  expiresAt: number;
}

const pendingChallenges = new Map<string, PendingChallenge>();

export function createChallenge(role: UserRole, userId?: string): string {
  const now = Date.now();
  for (const [key, item] of pendingChallenges.entries()) {
    if (item.expiresAt < now) {
      pendingChallenges.delete(key);
    }
  }
  const challenge = base64UrlEncode(crypto.randomBytes(32));
  pendingChallenges.set(challenge, {
    challenge,
    userId,
    role,
    expiresAt: now + 5 * 60 * 1000,
  });
  return challenge;
}

export function consumeChallenge(challenge: string, expectedRole?: UserRole): PendingChallenge | null {
  const item = pendingChallenges.get(challenge);
  if (!item) return null;
  pendingChallenges.delete(challenge);
  if (item.expiresAt < Date.now()) return null;
  if (expectedRole && item.role !== expectedRole) return null;
  return item;
}

export function verifyClientDataChallenge(
  clientDataJSONBase64Url: string,
  expectedType: 'webauthn.create' | 'webauthn.get',
  expectedRole?: UserRole
): { ok: true; challengeRecord: PendingChallenge; origin: string } | { ok: false; reason: string } {
  try {
    const jsonText = base64UrlDecode(clientDataJSONBase64Url).toString('utf-8');
    const parsed = JSON.parse(jsonText) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };
    if (parsed.type !== expectedType) {
      return { ok: false, reason: 'Invalid WebAuthn ceremony type' };
    }
    if (!parsed.challenge) {
      return { ok: false, reason: 'Missing challenge' };
    }
    const record = consumeChallenge(parsed.challenge, expectedRole);
    if (!record) {
      return { ok: false, reason: 'Challenge expired or unknown' };
    }
    return { ok: true, challengeRecord: record, origin: parsed.origin || '' };
  } catch {
    return { ok: false, reason: 'Malformed clientDataJSON' };
  }
}

export function verifyWebAuthnAssertionSignature(
  publicKeySpkiBase64: string,
  authenticatorDataBase64Url: string,
  clientDataJSONBase64Url: string,
  signatureBase64Url: string
): boolean {
  try {
    if (!publicKeySpkiBase64) return false;
    const authData = base64UrlDecode(authenticatorDataBase64Url);
    const clientData = base64UrlDecode(clientDataJSONBase64Url);
    const signature = base64UrlDecode(signatureBase64Url);
    const clientDataHash = crypto.createHash('sha256').update(clientData).digest();
    const signedPayload = Buffer.concat([authData, clientDataHash]);
    const keyDer = Buffer.from(publicKeySpkiBase64, 'base64');
    const publicKey = crypto.createPublicKey({
      key: keyDer,
      format: 'der',
      type: 'spki',
    });
    return crypto.verify('sha256', signedPayload, publicKey, signature);
  } catch {
    return false;
  }
}
