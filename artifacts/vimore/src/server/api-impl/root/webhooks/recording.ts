import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { BUCKET, COL } from '@/lib/appwrite';
import { MAX_REPLAY_DURATION_SEC } from '@/lib/live-utils';
import { createLiveReplayPost, uploadBufferToAppwriteBucket } from '@/lib/live-recording';
import { safeNotify, timingSafeCompareSecrets } from '@/lib/server-helpers';

const MAX_WEBHOOK_FILE_BYTES = 250 * 1024 * 1024; // 250 MB safety bound
const ROOM_NAME_RX = /^vimore_live_[A-Za-z0-9_-]{4,64}$/;

export async function POST(req: NextRequest) {
  try {
    // Optional shared secret verification if configured
    const expectedSecret = process.env.MTL_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided =
        req.headers.get('x-webhook-secret') ||
        req.headers.get('x-mtl-webhook-secret') ||
        req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ||
        '';
      if (!timingSafeCompareSecrets(provided, expectedSecret)) {
        return NextResponse.json({ error: 'Unauthorized webhook caller' }, { status: 401 });
      }
    }

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return NextResponse.json(
        { error: 'Expected multipart/form-data payload with recording file' },
        { status: 400 }
      );
    }

    const formData = await req.formData();
    const roomName = String(formData.get('roomName') || formData.get('room_name') || '').trim();
    const egressId = String(formData.get('egressId') || formData.get('egress_id') || '').trim();
    const rawDuration = Number(formData.get('duration') || 0);
    const fileEntry = formData.get('file');

    if (!roomName || !ROOM_NAME_RX.test(roomName)) {
      return NextResponse.json({ error: 'Invalid or missing roomName' }, { status: 400 });
    }

    const db = getAdminDatabases();
    let liveDoc: any = null;
    try {
      const res = await db.listDocuments(DATABASE_ID, COL.LIVES, [
        Query.equal('room_name', roomName),
        Query.orderDesc('$createdAt'),
        Query.limit(1),
      ]);
      liveDoc = res.documents[0] ?? null;
    } catch {}

    if (!liveDoc && roomName.startsWith('vimore_live_')) {
      const candidateId = roomName.slice('vimore_live_'.length);
      liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, candidateId).catch(() => null);
    }

    if (!liveDoc) {
      return NextResponse.json({ error: 'Matching ViMore LIVE stream not found' }, { status: 404 });
    }

    // Idempotent 200 OK so MTL RTC immediately clears temporary memory/disk file on retries
    if (liveDoc.replay_post_id) {
      return NextResponse.json({
        ok: true,
        alreadySaved: true,
        postId: liveDoc.replay_post_id,
      });
    }

    if (liveDoc.save_replay === false || liveDoc.replay_clip_mode === 'discarded') {
      return NextResponse.json({ ok: true, skipped: true });
    }

    if (!(fileEntry instanceof Blob)) {
      return NextResponse.json({ error: 'Missing MP4 recording file field' }, { status: 400 });
    }

    if (fileEntry.size <= 0 || fileEntry.size > MAX_WEBHOOK_FILE_BYTES) {
      return NextResponse.json({ error: 'Recording file size out of allowed bounds' }, { status: 400 });
    }

    const arrayBuf = await fileEntry.arrayBuffer();
    const fileBuf = Buffer.from(arrayBuf);
    if (fileBuf.byteLength === 0) {
      return NextResponse.json({ error: 'Empty recording buffer' }, { status: 400 });
    }

    const rawMime = ((fileEntry as File).type || 'video/mp4').toLowerCase();
    const mimeType = rawMime.includes('webm') ? 'video/webm' : 'video/mp4';
    const ext = mimeType === 'video/webm' ? 'webm' : 'mp4';
    const filename = `vimore-live-replay-${liveDoc.$id}${egressId ? `-${egressId.slice(0, 12)}` : ''}.${ext}`;

    const videoFileId = await uploadBufferToAppwriteBucket({
      bucketId: BUCKET.REEL_MEDIA,
      buffer: fileBuf,
      filename,
      mimeType,
    });

    // Enforce strict 10-minute cap on saved Reel duration metadata
    const startMs = Date.parse(String(liveDoc.started_at || liveDoc.$createdAt || '')) || Date.now();
    const endMs = liveDoc.ended_at ? Date.parse(String(liveDoc.ended_at)) || Date.now() : Date.now();
    const liveElapsedSec = Math.max(1, Math.floor((endMs - startMs) / 1000));
    const clippedDuration = Math.max(
      1,
      Math.min(MAX_REPLAY_DURATION_SEC, Math.round(rawDuration > 0 ? rawDuration : liveElapsedSec))
    );

    const saved = await createLiveReplayPost({
      db,
      liveDoc,
      videoFileId,
      durationSec: clippedDuration,
      clipMode: 'mtl_saved',
    });

    await safeNotify({
      user_id: String(liveDoc.host_id),
      from_user_id: 'system',
      from_user_name: 'ViMore Live',
      type: 'LIVE',
      title: 'LIVE Replay Saved',
      content: `${saved.replayTitle} has been published to your Reels (${Math.round(saved.duration)}s).`,
      post_id: saved.postId,
      action_href: `/reels`,
    });

    return NextResponse.json({
      ok: true,
      postId: saved.postId,
      replayTitle: saved.replayTitle,
      duration: saved.duration,
      fileId: videoFileId,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to process recording webhook' },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: 'ViMore MTL RTC Recording Webhook',
    accepts: 'POST multipart/form-data (file, roomName, duration, cost, egressId)',
  });
}
