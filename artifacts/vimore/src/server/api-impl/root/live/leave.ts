import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session) {
      return NextResponse.json({ ok: true });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    if (!liveId) return NextResponse.json({ ok: true });

    const db = getAdminDatabases();
    const userId = session.authUser.$id;
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc) return NextResponse.json({ ok: true });

    if (liveDoc.host_id === userId) {
      return NextResponse.json({ ok: true });
    }

    if (liveDoc.status === 'LIVE') {
      const nextCount = Math.max(0, Number(liveDoc.viewer_count || 0) - 1);
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        viewer_count: nextCount,
      }).catch(() => {});
    }

    // Mark guest slot left if viewer was a co-host guest
    try {
      const guestDocs = await db.listDocuments(DATABASE_ID, COL.LIVE_GUESTS, [
        Query.equal('live_id', liveId),
        Query.equal('user_id', userId),
        Query.equal('status', 'ACTIVE'),
        Query.limit(5),
      ]);
      for (const g of guestDocs.documents) {
        await db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, g.$id, { status: 'LEFT' }).catch(() => {});
      }
    } catch {}

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
