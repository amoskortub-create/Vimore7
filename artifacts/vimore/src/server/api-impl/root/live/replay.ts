import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases, getAdminStorage } from '@/lib/appwrite-server';
import { BUCKET, COL } from '@/lib/appwrite';
import { createLiveReplayPost } from '@/lib/live-recording';
import { getAuthenticatedProfile, isValidFileId, safeNotify } from '@/lib/server-helpers';
import { MAX_REPLAY_DURATION_SEC } from '@/lib/live-utils';

async function safeDeleteUnreferencedReelFile(
  db: ReturnType<typeof getAdminDatabases>,
  fileId: string
): Promise<void> {
  if (!isValidFileId(fileId)) return;
  try {
    const [byVideo, byMedia] = await Promise.all([
      db.listDocuments(DATABASE_ID, COL.POSTS, [Query.equal('video_id', fileId), Query.limit(1)]),
      db.listDocuments(DATABASE_ID, COL.POSTS, [Query.equal('media_url', fileId), Query.limit(1)]),
    ]);
    if (byVideo.documents.length > 0 || byMedia.documents.length > 0) return;
    await getAdminStorage().deleteFile(BUCKET.REEL_MEDIA, fileId).catch(() => {});
  } catch {
    // non-fatal
  }
}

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
    if (videoFileId && !isValidFileId(videoFileId)) {
      return NextResponse.json({ error: 'Invalid videoFileId' }, { status: 400 });
    }
    if (coverFileId && !isValidFileId(coverFileId)) {
      return NextResponse.json({ error: 'Invalid coverFileId' }, { status: 400 });
    }
    if (rawFileId && !isValidFileId(rawFileId)) {
      return NextResponse.json({ error: 'Invalid rawFileId' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc) {
      return NextResponse.json({ error: 'LIVE record not found' }, { status: 404 });
    }
    if (liveDoc.host_id !== session.authUser.$id) {
      return NextResponse.json({ error: 'Only the LIVE host can save a replay' }, { status: 403 });
    }

    // Delete any temporary raw full recording if provided and unreferenced
    if (rawFileId && rawFileId !== videoFileId) {
      await safeDeleteUnreferencedReelFile(db, rawFileId);
    }

    if (liveDoc.save_replay === false || clipMode === 'discard') {
      if (videoFileId) {
        await safeDeleteUnreferencedReelFile(db, videoFileId);
      }
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        replay_clip_mode: 'discarded',
      }).catch(() => {});
      return NextResponse.json({ ok: true, discarded: true });
    }

    // Idempotency guard: if MTL RTC webhook already saved this replay, clean up duplicate upload & return existing postId
    if (liveDoc.replay_post_id) {
      if (videoFileId) {
        await safeDeleteUnreferencedReelFile(db, videoFileId);
      }
      return NextResponse.json({
        ok: true,
        alreadySaved: true,
        postId: String(liveDoc.replay_post_id),
      });
    }

    if (!videoFileId) {
      return NextResponse.json({ error: 'videoFileId is required to save replay' }, { status: 400 });
    }

    // Enforce STRICT 10-minute cap
    const duration = Math.max(1, Math.min(MAX_REPLAY_DURATION_SEC, Math.round(rawDuration || 60)));
    const allowedModes = ['full', 'first_10', 'last_10', 'best_gifts_10'];
    const normalizedMode = allowedModes.includes(clipMode) ? clipMode : 'full';

    const saved = await createLiveReplayPost({
      db,
      liveDoc: {
        ...liveDoc,
        ...(coverFileId ? { cover_file_id: coverFileId } : {}),
      },
      videoFileId,
      durationSec: duration,
      clipMode: normalizedMode,
    });

    await safeNotify({
      user_id: String(liveDoc.host_id),
      from_user_id: 'system',
      from_user_name: 'ViMore Live',
      type: 'LIVE',
      title: 'LIVE Replay Saved',
      content: `${saved.replayTitle} has been published to your Profile & Reels (${Math.round(saved.duration)}s).`,
      post_id: saved.postId,
      action_href: `/profile`,
    });

    return NextResponse.json({
      ok: true,
      postId: saved.postId,
      replayTitle: saved.replayTitle,
      duration: saved.duration,
      clipMode: normalizedMode,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to save LIVE replay' }, { status: 500 });
  }
}
