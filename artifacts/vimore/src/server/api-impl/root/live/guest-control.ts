import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const guestId = String(body.guestId || '').trim();
    const targetUserId = String(body.targetUserId || '').trim();
    const action = String(body.action || '').trim(); // 'mute' | 'unmute' | 'kick' | 'promote' | 'demote' | 'leave'

    if (!liveId || !action) {
      return NextResponse.json({ error: 'liveId and action are required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc) {
      return NextResponse.json({ error: 'LIVE not found' }, { status: 404 });
    }

    const userId = session.authUser.$id;
    const isHost = liveDoc.host_id === userId;

    const activeGuestsRes = await db.listDocuments(DATABASE_ID, COL.LIVE_GUESTS, [
      Query.equal('live_id', liveId),
      Query.equal('status', 'ACTIVE'),
      Query.limit(10),
    ]);
    const activeGuests = activeGuestsRes.documents;

    const guestDoc = guestId
      ? activeGuests.find((g: any) => g.$id === guestId)
      : targetUserId
      ? activeGuests.find((g: any) => g.user_id === targetUserId)
      : activeGuests.find((g: any) => g.user_id === userId);

    if (!guestDoc) {
      return NextResponse.json({ error: 'Active guest not found' }, { status: 404 });
    }

    if (action === 'leave') {
      if (guestDoc.user_id !== userId && !isHost) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const updated = await db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, guestDoc.$id, {
        status: 'LEFT',
      });
      return NextResponse.json({ ok: true, guest: updated });
    }

    if (!isHost) {
      return NextResponse.json({ error: 'Only the host can control guests' }, { status: 403 });
    }

    if (action === 'mute' || action === 'unmute') {
      const updated = await db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, guestDoc.$id, {
        is_muted: action === 'mute',
      });
      return NextResponse.json({ ok: true, guest: updated });
    }

    if (action === 'kick') {
      const updated = await db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, guestDoc.$id, {
        status: 'KICKED',
      });
      return NextResponse.json({ ok: true, guest: updated });
    }

    if (action === 'promote') {
      const videoSlotsTaken = new Set(
        activeGuests
          .filter((g: any) => g.$id !== guestDoc.$id && g.slot_type === 'video')
          .map((g: any) => Number(g.slot_index))
      );
      const openVideoSlot = [1, 2].find((s) => !videoSlotsTaken.has(s));
      if (!openVideoSlot) {
        return NextResponse.json(
          { error: 'Video slots full (max 2 video guests). Demote a video guest first.' },
          { status: 400 }
        );
      }
      const updated = await db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, guestDoc.$id, {
        slot_type: 'video',
        slot_index: openVideoSlot,
      });
      return NextResponse.json({ ok: true, guest: updated });
    }

    if (action === 'demote') {
      const audioSlotsTaken = new Set(
        activeGuests
          .filter((g: any) => g.$id !== guestDoc.$id && g.slot_type === 'audio')
          .map((g: any) => Number(g.slot_index))
      );
      const openAudioSlot = [3, 4, 5].find((s) => !audioSlotsTaken.has(s));
      if (!openAudioSlot) {
        return NextResponse.json(
          { error: 'Audio slots full (max 3 audio guests).' },
          { status: 400 }
        );
      }
      const updated = await db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, guestDoc.$id, {
        slot_type: 'audio',
        slot_index: openAudioSlot,
      });
      return NextResponse.json({ ok: true, guest: updated });
    }

    return NextResponse.json({ error: 'Invalid guest action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Guest control failed' }, { status: 500 });
  }
}
