import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import {
  consumeRateLimit,
  getAuthenticatedProfile,
  getClientIp,
  logSecurityEvent,
  verifyUserPassword,
} from '@/lib/server-helpers';

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 15 * 60_000;
const pinFailureStore = new Map<string, number[]>();

function isPinLocked(userId: string): { locked: boolean; retryAfterSec: number } {
  const cutoff = Date.now() - PIN_LOCKOUT_MS;
  const recent = (pinFailureStore.get(userId) || []).filter((ts) => ts > cutoff);
  pinFailureStore.set(userId, recent);
  if (recent.length >= MAX_PIN_ATTEMPTS) {
    const oldest = recent[0] ?? Date.now();
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((oldest + PIN_LOCKOUT_MS - Date.now()) / 1000)),
    };
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordPinFailure(userId: string): number {
  const cutoff = Date.now() - PIN_LOCKOUT_MS;
  const recent = (pinFailureStore.get(userId) || []).filter((ts) => ts > cutoff);
  recent.push(Date.now());
  pinFailureStore.set(userId, recent);
  return recent.length;
}

function clearPinFailures(userId: string) {
  pinFailureStore.delete(userId);
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPinHash(pin: string, stored: string): boolean {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rl = consumeRateLimit(`biometric-pin:${session.authUser.$id}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '').toLowerCase();
    const doc = session.profileDoc;
    const db = getAdminDatabases();
    const userId = session.authUser.$id;
    const email = String(session.authUser.email || doc.email || '').trim().toLowerCase();

    if (action === 'status') {
      return NextResponse.json({
        ok: true,
        hasPin: Boolean(doc.biometric_pin_hash),
      });
    }

    if (action === 'set') {
      const pin = String(body.pin || '').trim();
      const currentPinOrPassword = String(body.currentCredential || '');
      if (!/^\d{4,8}$/.test(pin)) {
        return NextResponse.json(
          { error: 'Security PIN must be 4 to 8 digits.' },
          { status: 400 }
        );
      }

      if (doc.biometric_pin_hash) {
        const lock = isPinLocked(userId);
        if (lock.locked) {
          return NextResponse.json(
            { error: 'Too many failed Security PIN attempts. Please wait 15 minutes before trying again.' },
            { status: 429, headers: { 'Retry-After': String(lock.retryAfterSec) } }
          );
        }
        const pinOk = currentPinOrPassword ? verifyPinHash(currentPinOrPassword, doc.biometric_pin_hash) : false;
        const pwOk = !pinOk && currentPinOrPassword && email
          ? await verifyUserPassword(email, currentPinOrPassword)
          : false;
        if (!pinOk && !pwOk) {
          const count = recordPinFailure(userId);
          if (count >= MAX_PIN_ATTEMPTS) {
            await logSecurityEvent({
              event_type: 'BIOMETRIC_PIN_LOCKOUT',
              severity: 'WARNING',
              user_id: userId,
              ip_address: getClientIp(req),
              user_agent: req.headers.get('user-agent') || '',
              details: 'Security PIN locked after 5 failed credential checks.',
            });
          }
          return NextResponse.json(
            { error: 'Enter your current PIN or account password to update your Security PIN.' },
            { status: 403 }
          );
        }
        clearPinFailures(userId);
      }

      const pinHash = hashPin(pin);
      await db.updateDocument(DATABASE_ID, COL.USERS, userId, {
        biometric_pin_hash: pinHash,
      });

      return NextResponse.json({ ok: true, hasPin: true });
    }

    if (action === 'remove') {
      const credential = String(body.credential || '');
      if (doc.biometric_pin_hash) {
        const lock = isPinLocked(userId);
        if (lock.locked) {
          return NextResponse.json(
            { error: 'Too many failed Security PIN attempts. Please wait 15 minutes before trying again.' },
            { status: 429, headers: { 'Retry-After': String(lock.retryAfterSec) } }
          );
        }
        const pinOk = credential ? verifyPinHash(credential, doc.biometric_pin_hash) : false;
        const pwOk = !pinOk && credential && email
          ? await verifyUserPassword(email, credential)
          : false;
        if (!pinOk && !pwOk) {
          const count = recordPinFailure(userId);
          if (count >= MAX_PIN_ATTEMPTS) {
            await logSecurityEvent({
              event_type: 'BIOMETRIC_PIN_LOCKOUT',
              severity: 'WARNING',
              user_id: userId,
              ip_address: getClientIp(req),
              user_agent: req.headers.get('user-agent') || '',
              details: 'Security PIN locked after 5 failed removal attempts.',
            });
          }
          return NextResponse.json(
            { error: 'Enter your current PIN or account password to remove the Security PIN.' },
            { status: 403 }
          );
        }
        clearPinFailures(userId);
      }
      await db.updateDocument(DATABASE_ID, COL.USERS, userId, {
        biometric_pin_hash: '',
      });
      return NextResponse.json({ ok: true, hasPin: false });
    }

    if (action === 'verify') {
      const lock = isPinLocked(userId);
      if (lock.locked) {
        return NextResponse.json(
          { error: 'Too many failed Security PIN attempts. Please wait 15 minutes before trying again.' },
          { status: 429, headers: { 'Retry-After': String(lock.retryAfterSec) } }
        );
      }

      const pin = String(body.pin || '').trim();
      const password = String(body.password || '');

      if (pin) {
        if (!doc.biometric_pin_hash) {
          return NextResponse.json({ error: 'No Security PIN has been configured.' }, { status: 400 });
        }
        if (!verifyPinHash(pin, doc.biometric_pin_hash)) {
          const count = recordPinFailure(userId);
          if (count >= MAX_PIN_ATTEMPTS) {
            await logSecurityEvent({
              event_type: 'BIOMETRIC_PIN_LOCKOUT',
              severity: 'WARNING',
              user_id: userId,
              ip_address: getClientIp(req),
              user_agent: req.headers.get('user-agent') || '',
              details: 'Security PIN locked after 5 failed verification attempts.',
            });
          }
          return NextResponse.json({ error: 'Incorrect Security PIN.' }, { status: 403 });
        }
        clearPinFailures(userId);
        return NextResponse.json({ ok: true, method: 'pin' });
      }

      if (password) {
        const valid = await verifyUserPassword(email, password);
        if (!valid) {
          recordPinFailure(userId);
          return NextResponse.json({ error: 'Incorrect account password.' }, { status: 403 });
        }
        clearPinFailures(userId);
        return NextResponse.json({ ok: true, method: 'password' });
      }

      return NextResponse.json({ error: 'PIN or password is required.' }, { status: 400 });
    }

    return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Security PIN operation failed.' },
      { status: 500 }
    );
  }
}
