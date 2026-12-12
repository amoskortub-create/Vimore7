import { NextRequest, NextResponse } from 'next/server';
import { DATABASE_ID, getAdminDatabases, getAdminUsers } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import {
  consumeRateLimit,
  getAuthenticatedProfile,
  isValidFileId,
  sanitizeSafeExternalUrl,
} from '@/lib/server-helpers';

const ALLOWED_FIELDS = new Set([
  'name',
  'display_name',
  'bio',
  'category',
  'avatar',
  'avatar_id',
  'cover',
  'cover_id',
  'nationality',
  'country',
  'city',
  'website',
  'gender',
  'date_of_birth',
  'phone',
  'is_private',
  'show_activity',
  'language',
  'preferred_language',
]);

const BOOLEAN_FIELDS = new Set(['is_private', 'show_activity']);
const FILE_ID_FIELDS = new Set(['avatar_id', 'cover_id']);
const URL_FIELDS = new Set(['website', 'avatar', 'cover']);

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rl = consumeRateLimit(`profile:${session.authUser.$id}`, 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many profile updates' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const updates: Record<string, any> = {};

    for (const [key, value] of Object.entries(body || {})) {
      if (!ALLOWED_FIELDS.has(key) || value === undefined || value === null) continue;
      if (BOOLEAN_FIELDS.has(key)) {
        updates[key] = Boolean(value);
      } else if (FILE_ID_FIELDS.has(key)) {
        const cleanId = String(value).trim();
        if (cleanId === '') {
          updates[key] = '';
        } else if (isValidFileId(cleanId)) {
          updates[key] = cleanId;
        }
      } else if (URL_FIELDS.has(key)) {
        const raw = String(value).trim();
        updates[key] = raw ? sanitizeSafeExternalUrl(raw) : '';
      } else {
        const maxLen = key === 'bio' ? 500 : 120;
        updates[key] = String(value).trim().slice(0, maxLen);
      }
    }

    if (typeof updates.name === 'string') {
      const cleanName = updates.name.trim();
      if (!cleanName || cleanName.length > 120) {
        return NextResponse.json({ error: 'Name must be between 1 and 120 characters.' }, { status: 400 });
      }
      updates.name = cleanName;
      updates.display_name = cleanName;
    }

    if (typeof updates.phone === 'string') {
      updates.phone = updates.phone.replace(/[\s\-().]/g, '').slice(0, 32);
    }

    if (Object.keys(updates).length === 0) {
      const { biometric_pin_hash: _pin, security_answer: _sa, ...safeDoc } = session.profileDoc;
      return NextResponse.json({ ok: true, profileDoc: safeDoc });
    }

    const db = getAdminDatabases();
    const updated = await db.updateDocument(
      DATABASE_ID,
      COL.USERS,
      session.authUser.$id,
      updates
    );

    if (updates.name) {
      getAdminUsers().updateName(session.authUser.$id, updates.name).catch(() => {});
    }

    const { biometric_pin_hash: _pin, security_answer: _sa, ...safeUpdated } = updated as any;
    return NextResponse.json({ ok: true, profileDoc: safeUpdated });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Profile update failed' }, { status: 500 });
  }
}
