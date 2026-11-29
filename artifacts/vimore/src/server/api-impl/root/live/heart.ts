import { NextRequest, NextResponse } from 'next/server';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const count = Math.max(1, Math.min(25, Number(body.count || 1)));
    if (!liveId) return NextResponse.json({ error: 'liveId required' }, { status: 400 });

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc || liveDoc.status !== 'LIVE') {
      return NextResponse.json({ ok: false }, { status: 404 });
    }

    const totalLikes = Number(liveDoc.total_likes || 0) + count;
    await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, { total_likes: totalLikes });
    return NextResponse.json({ ok: true, totalLikes });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Heart update failed' }, { status: 500 });
  }
}
