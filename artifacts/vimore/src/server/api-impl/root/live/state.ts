import { NextRequest, NextResponse } from 'next/server';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { loadLiveSnapshot } from '@/lib/live-server';

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const liveId = url.searchParams.get('liveId')?.trim() || '';
    if (!liveId) {
      return NextResponse.json({ error: 'liveId is required' }, { status: 400 });
    }

    const session = await getAuthenticatedProfile(req).catch(() => null);
    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId);
    const snapshot = await loadLiveSnapshot(db, liveDoc, session?.authUser?.$id);

    return NextResponse.json({ ok: true, ...snapshot });
  } catch (err: any) {
    const status = err?.code === 404 ? 404 : 500;
    return NextResponse.json({ error: err?.message || 'Failed to load LIVE state' }, { status });
  }
}
