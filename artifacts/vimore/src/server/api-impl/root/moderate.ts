import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { consumeRateLimit, getAuthenticatedProfile } from '@/lib/server-helpers';

const SEVERE_PATTERNS = [
  /\b(csam|child\s*porn|kill\s*yourself|suicide\s*how\s*to)\b/i,
];

const ALLOWED_COLLECTIONS: ReadonlySet<string> = new Set([
  COL.POSTS,
  COL.POST_COMMENTS,
  COL.MESSAGES,
  COL.GROUP_MESSAGES,
  COL.STORIES,
  COL.LIVES,
  COL.LIVE_COMMENTS,
]);

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rl = consumeRateLimit(`moderate:${session.authUser.$id}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const docId = String(body.docId || '').trim().slice(0, 64);
    const rawCollection = String(body.collection || '').trim();
    const collection = ALLOWED_COLLECTIONS.has(rawCollection) ? rawCollection : COL.POSTS;
    const text = String(body.text || '').trim().slice(0, 4000);
    const userId = session.authUser.$id;

    if (!text) {
      return NextResponse.json({ ok: true, flagged: false });
    }

    const matched = SEVERE_PATTERNS.some((re) => re.test(text));
    if (matched) {
      const nowIso = new Date().toISOString();
      try {
        const db = getAdminDatabases();
        await db.createDocument(DATABASE_ID, COL.ADMIN_REPORTS, ID.unique(), {
          doc_id: docId || 'unknown',
          collection_name: collection,
          target_id: docId || 'unknown',
          target_collection: collection,
          user_id: userId,
          reason: 'Automated Content Shield Flag',
          severity: 'high',
          content_preview: text.slice(0, 500),
          excerpt: text.slice(0, 500),
          status: 'open',
          reported_at: nowIso,
          created_at: nowIso,
        });
      } catch {
        // non-fatal
      }
      return NextResponse.json({ ok: true, flagged: true, reason: 'policy_violation' });
    }

    return NextResponse.json({ ok: true, flagged: false });
  } catch (err: any) {
    return NextResponse.json({ ok: true, flagged: false, error: err?.message });
  }
}
