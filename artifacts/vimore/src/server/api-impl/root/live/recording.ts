import { NextRequest, NextResponse } from 'next/server';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { getMtlRecordingWebhookUrl, startMtlRecording } from '@/lib/mtl-rtc';
import { ensureStopLiveRecording, rememberActiveEgress } from '@/lib/live-recording';
import { MAX_REPLAY_DURATION_SEC } from '@/lib/live-utils';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const action = String(body.action || 'start').trim().toLowerCase();

    if (!liveId) {
      return NextResponse.json({ error: 'liveId is required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc) {
      return NextResponse.json({ error: 'LIVE stream not found' }, { status: 404 });
    }

    if (liveDoc.host_id !== session.authUser.$id) {
      return NextResponse.json({ error: 'Only the host can control recording' }, { status: 403 });
    }

    if (action === 'stop') {
      const explicitMode = body.reason === '10min_cap' ? 'stopped_cap' : 'stopping';
      const stopped = await ensureStopLiveRecording(db, liveDoc, explicitMode);
      return NextResponse.json({ ok: true, ...stopped });
    }

    if (liveDoc.status !== 'LIVE') {
      return NextResponse.json({ error: 'LIVE stream is not active' }, { status: 409 });
    }

    if (liveDoc.save_replay === false) {
      return NextResponse.json({ ok: true, skipped: true, reason: 'save_replay_disabled' });
    }

    const existingMode = String(liveDoc.replay_clip_mode || '').trim();
    if (existingMode.startsWith('eg:') || existingMode === 'recording') {
      return NextResponse.json({
        ok: true,
        alreadyActive: true,
        egressId: existingMode.startsWith('eg:') ? existingMode.slice(3) : undefined,
      });
    }
    if (existingMode === 'stopped_cap' || existingMode === 'mtl_saved' || liveDoc.replay_post_id) {
      return NextResponse.json({ ok: true, alreadyFinalized: true });
    }

    // Never start recording if LIVE has already passed 10 minutes
    const startMs = Date.parse(String(liveDoc.started_at || liveDoc.$createdAt || '')) || Date.now();
    const elapsedSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    if (elapsedSec >= MAX_REPLAY_DURATION_SEC) {
      return NextResponse.json({ ok: true, skipped: true, reason: 'exceeds_10min_cap' });
    }

    const res = await startMtlRecording({
      roomName: String(liveDoc.room_name),
      mode: 'livestream',
      layout: 'speaker',
      appWebhookUrl: getMtlRecordingWebhookUrl(),
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error || 'Could not start MTL RTC recording' },
        { status: 502 }
      );
    }

    const egressId = String(res.egressId || '').trim();
    if (egressId) {
      rememberActiveEgress(String(liveDoc.room_name), egressId);
    }

    const modeTag = egressId && egressId.length <= 29 ? `eg:${egressId}` : 'recording';
    await db
      .updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        replay_clip_mode: modeTag,
      })
      .catch(() => {});

    return NextResponse.json({
      ok: true,
      egressId: egressId || undefined,
      roomName: res.roomName,
      webhookUrl: getMtlRecordingWebhookUrl(),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Recording control failed' }, { status: 500 });
  }
}
