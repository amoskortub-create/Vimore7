import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { getUserFollowerCount } from '@/lib/live-server';
import { ensureStopLiveRecording } from '@/lib/live-recording';
import { aggregateTopGifters, computeBest10MinWindow } from '@/lib/live-utils';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    if (!liveId) {
      return NextResponse.json({ error: 'liveId is required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc) {
      return NextResponse.json({ error: 'LIVE stream not found' }, { status: 404 });
    }

    const role = String(session.profileDoc.role || 'USER').toUpperCase();
    const isAdmin = role === 'SUPER' || role === 'MODERATOR';
    if (liveDoc.host_id !== session.authUser.$id && !isAdmin) {
      return NextResponse.json({ error: 'Only the host can end this LIVE' }, { status: 403 });
    }

    const nowIso = new Date().toISOString();
    const currentFollowers = await getUserFollowerCount(db, liveDoc.host_id);
    const initialFollowers = Number(liveDoc.initial_followers_count || currentFollowers);
    const newFollowers = Math.max(0, currentFollowers - initialFollowers);

    const startMs = Date.parse(String(liveDoc.started_at || liveDoc.$createdAt || nowIso)) || Date.now();
    const durationSec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));

    // Close active PK battle if any
    if (liveDoc.pk_status === 'ACTIVE' && liveDoc.pk_partner_live_id) {
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveDoc.pk_partner_live_id, {
        pk_status: 'ENDED',
      }).catch(() => {});
    }

    const updatedLive = await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
      status: 'ENDED',
      viewer_count: 0,
      new_followers_count: newFollowers,
      ended_at: nowIso,
      ...(liveDoc.pk_status === 'ACTIVE' ? { pk_status: 'ENDED' } : {}),
    });

    // Stop server-side MTL RTC Egress recording cleanly so MP4 pass-through webhook fires immediately
    let recordingMode = String(liveDoc.replay_clip_mode || '');
    if (liveDoc.save_replay !== false && !liveDoc.replay_post_id) {
      const stopRes = await ensureStopLiveRecording(db, liveDoc, 'stopping').catch(() => ({
        stopped: false,
      }));
      if (stopRes.stopped) {
        recordingMode = 'stopping';
      }
    }

    // Release active guests and cancel pending requests
    try {
      const [guestsRes, reqsRes] = await Promise.all([
        db.listDocuments(DATABASE_ID, COL.LIVE_GUESTS, [
          Query.equal('live_id', liveId),
          Query.equal('status', 'ACTIVE'),
          Query.limit(20),
        ]),
        db.listDocuments(DATABASE_ID, COL.LIVE_REQUESTS, [
          Query.equal('live_id', liveId),
          Query.equal('status', 'PENDING'),
          Query.limit(50),
        ]),
      ]);
      await Promise.allSettled([
        ...guestsRes.documents.map((g: any) =>
          db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, g.$id, { status: 'LEFT' })
        ),
        ...reqsRes.documents.map((r: any) =>
          db.updateDocument(DATABASE_ID, COL.LIVE_REQUESTS, r.$id, { status: 'CANCELLED' })
        ),
      ]);
    } catch {}

    // Gather gifts for analytics & best-10-min clip calculation
    let gifts: any[] = [];
    try {
      const gRes = await db.listDocuments(DATABASE_ID, COL.LIVE_GIFTS, [
        Query.equal('live_id', liveId),
        Query.orderAsc('$createdAt'),
        Query.limit(300),
      ]);
      gifts = gRes.documents;
    } catch {}

    const bestWindow = computeBest10MinWindow(
      String(liveDoc.started_at || liveDoc.$createdAt),
      gifts,
      durationSec
    );

    return NextResponse.json({
      ok: true,
      live: updatedLive,
      analytics: {
        durationSec,
        peakViewers: Number(updatedLive.peak_viewers || 0),
        totalLikes: Number(updatedLive.total_likes || 0),
        totalGifts: Number(updatedLive.total_gifts || 0),
        totalCreditsEarned: Number(updatedLive.total_credits_earned || 0),
        newFollowers,
        topGifters: aggregateTopGifters(gifts, 3),
        exceeds10Min: durationSec > 600,
        best10MinWindow: bestWindow,
        replayPostId: String(updatedLive.replay_post_id || ''),
        recordingMode,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to end LIVE' }, { status: 500 });
  }
}
