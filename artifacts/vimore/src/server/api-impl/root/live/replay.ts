import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases, getAdminStorage } from '@/lib/appwrite-server';
import { BUCKET, COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { MAX_REPLAY_DURATION_SEC } from '@/lib/live-utils';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const videoFileId = String(body.videoFileId || '').trim();
    const coverFileId = String(body.coverFileId || '').trim();
    const rawDuration = Number(body.duration || 0);
    const clipMode = String(body.clipMode || 'full').trim(); // 'full' | 'first_10' | 'last_10' | 'best_gifts_10' | 'discard'
    const rawFileId = String(body.rawFileId || '').trim();

    if (!liveId) {
      return NextResponse.json({ error: 'liveId is required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc) {
      return NextResponse.json({ error: 'LIVE record not found' }, { status: 404 });
    }
    if (liveDoc.host_id !== session.authUser.$id) {
      return NextResponse.json({ error: 'Only the LIVE host can save a replay' }, { status: 403 });
    }

    // Delete any temporary raw full recording if provided
    if (rawFileId && rawFileId !== videoFileId) {
      await getAdminStorage().deleteFile(BUCKET.REEL_MEDIA, rawFileId).catch(() => {});
    }

    if (liveDoc.save_replay === false || clipMode === 'discard') {
      if (videoFileId) {
        await getAdminStorage().deleteFile(BUCKET.REEL_MEDIA, videoFileId).catch(() => {});
      }
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        replay_clip_mode: 'discarded',
      }).catch(() => {});
      return NextResponse.json({ ok: true, discarded: true });
    }

    if (!videoFileId) {
      return NextResponse.json({ error: 'videoFileId is required to save replay' }, { status: 400 });
    }

    // Enforce STRICT 10-minute cap
    const duration = Math.max(1, Math.min(MAX_REPLAY_DURATION_SEC, Math.round(rawDuration || 60)));
    const allowedModes = ['full', 'first_10', 'last_10', 'best_gifts_10'];
    const normalizedMode = allowedModes.includes(clipMode) ? clipMode : 'full';
    const replayTitle = `[LIVE REPLAY] ${String(liveDoc.title || 'ViMore LIVE').replace(/^\[LIVE REPLAY\]\s*/i, '')}`;

    // Save using strictly verified COL.POSTS attributes so Appwrite never throws attribute errors
    const postDoc = await db.createDocument(DATABASE_ID, COL.POSTS, ID.unique(), {
      user_id: session.authUser.$id,
      type: 'reel',
      content: replayTitle,
      media_url: videoFileId,
      video_id: videoFileId,
      ...(coverFileId ? { reel_cover_file_id: coverFileId } : {}),
      duration,
      likes_count: 0,
      unlikes_count: 0,
      comments_count: 0,
      shares_count: 0,
      views_count: 0,
      is_locked: false,
      is_boosted: false,
      boost_current_views: 0,
      comments_disabled: false,
    });

    await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
      replay_clip_mode: normalizedMode,
      replay_post_id: postDoc.$id,
    }).catch(() => {});

    return NextResponse.json({
      ok: true,
      postId: postDoc.$id,
      replayTitle,
      duration,
      clipMode: normalizedMode,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to save LIVE replay' }, { status: 500 });
  }
}
