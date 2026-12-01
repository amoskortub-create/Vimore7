import { NextRequest, NextResponse } from 'next/server';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { loadLiveSnapshot } from '@/lib/live-server';
import { ensureStopLiveRecording } from '@/lib/live-recording';
import { MAX_REPLAY_DURATION_SEC } from '@/lib/live-utils';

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

    // Server-side 10-minute cap guard in case host backgrounded the browser
    if (
      liveDoc.status === 'LIVE' &&
      liveDoc.save_replay !== false &&
      !liveDoc.replay_post_id &&
      (String(liveDoc.replay_clip_mode || '').startsWith('eg:') ||
        liveDoc.replay_clip_mode === 'recording')
    ) {
      const startMs = Date.parse(String(liveDoc.started_at || liveDoc.$createdAt || '')) || Date.now();
      const elapsedSec = Math.floor((Date.now() - startMs) / 1000);
      if (elapsedSec >= MAX_REPLAY_DURATION_SEC) {
        void ensureStopLiveRecording(db, liveDoc, 'stopped_cap').catch(() => {});
      }
    }

    const snapshot = await loadLiveSnapshot(db, liveDoc, session?.authUser?.$id);

    return NextResponse.json({ ok: true, ...snapshot });
  } catch (err: any) {
    const status = err?.code === 404 ? 404 : 500;
    return NextResponse.json({ error: err?.message || 'Failed to load LIVE state' }, { status });
  }
}
