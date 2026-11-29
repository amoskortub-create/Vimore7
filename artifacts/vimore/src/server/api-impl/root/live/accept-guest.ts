import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { MAX_LIVE_GUESTS } from '@/lib/live-utils';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const requestId = String(body.requestId || '').trim();
    const decision = String(body.decision || 'ACCEPT').toUpperCase(); // 'ACCEPT' | 'DECLINE'
    const preferredType = body.slotType === 'audio' ? 'audio' : body.slotType === 'video' ? 'video' : null;

    if (!requestId) {
      return NextResponse.json({ error: 'requestId is required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const reqDoc = await db.getDocument(DATABASE_ID, COL.LIVE_REQUESTS, requestId).catch(() => null);
    if (!reqDoc) {
      return NextResponse.json({ error: 'Guest request not found' }, { status: 404 });
    }

    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, reqDoc.live_id).catch(() => null);
    if (!liveDoc || liveDoc.status !== 'LIVE') {
      return NextResponse.json({ error: 'LIVE stream has ended' }, { status: 404 });
    }

    if (reqDoc.user_id === liveDoc.host_id) {
      return NextResponse.json({ error: 'Host cannot join as a guest' }, { status: 400 });
    }

    const userId = session.authUser.$id;
    const isHost = liveDoc.host_id === userId;
    const isInvitedViewer = reqDoc.direction === 'INVITE' && reqDoc.user_id === userId;

    if (reqDoc.direction === 'REQUEST' && !isHost) {
      return NextResponse.json({ error: 'Only the host can accept/decline viewer requests' }, { status: 403 });
    }
    if (reqDoc.direction === 'INVITE' && !isHost && !isInvitedViewer) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (decision === 'DECLINE') {
      await db.updateDocument(DATABASE_ID, COL.LIVE_REQUESTS, requestId, { status: 'DECLINED' });
      return NextResponse.json({ ok: true, declined: true });
    }

    // Check active guests & enforce MAX 5 (slots 1..2 video, slots 3..5 audio)
    const activeGuestsRes = await db.listDocuments(DATABASE_ID, COL.LIVE_GUESTS, [
      Query.equal('live_id', liveDoc.$id),
      Query.equal('status', 'ACTIVE'),
      Query.orderAsc('slot_index'),
      Query.limit(10),
    ]);
    const activeGuests = activeGuestsRes.documents;

    const existingSlot = activeGuests.find((g: any) => g.user_id === reqDoc.user_id);
    if (existingSlot) {
      await db.updateDocument(DATABASE_ID, COL.LIVE_REQUESTS, requestId, { status: 'ACCEPTED' }).catch(() => {});
      return NextResponse.json({ ok: true, guest: existingSlot });
    }

    if (activeGuests.length >= MAX_LIVE_GUESTS) {
      return NextResponse.json(
        { error: 'Guest stage is full (max 5 active guests).' },
        { status: 400 }
      );
    }

    const takenSlots = new Set(activeGuests.map((g: any) => Number(g.slot_index)));
    const wantVideo = (preferredType || reqDoc.requested_type || 'video') === 'video';

    let chosenSlotIndex: number | null = null;
    let chosenType: 'video' | 'audio' = 'audio';

    if (wantVideo) {
      for (const s of [1, 2]) {
        if (!takenSlots.has(s)) {
          chosenSlotIndex = s;
          chosenType = 'video';
          break;
        }
      }
    }
    if (chosenSlotIndex === null) {
      for (const s of [3, 4, 5]) {
        if (!takenSlots.has(s)) {
          chosenSlotIndex = s;
          chosenType = 'audio';
          break;
        }
      }
    }
    if (chosenSlotIndex === null) {
      for (const s of [1, 2]) {
        if (!takenSlots.has(s)) {
          chosenSlotIndex = s;
          chosenType = 'video';
          break;
        }
      }
    }

    if (chosenSlotIndex === null) {
      return NextResponse.json({ error: 'No guest slots available.' }, { status: 400 });
    }

    const guestDoc = await db.createDocument(DATABASE_ID, COL.LIVE_GUESTS, ID.unique(), {
      live_id: liveDoc.$id,
      user_id: reqDoc.user_id,
      username: reqDoc.username,
      name: reqDoc.name,
      avatar: reqDoc.avatar || '',
      slot_type: chosenType,
      slot_index: chosenSlotIndex,
      is_muted: false,
      status: 'ACTIVE',
      joined_at: new Date().toISOString(),
    });

    await db.updateDocument(DATABASE_ID, COL.LIVE_REQUESTS, requestId, { status: 'ACCEPTED' });

    await db.createDocument(DATABASE_ID, COL.LIVE_COMMENTS, ID.unique(), {
      live_id: liveDoc.$id,
      user_id: reqDoc.user_id,
      username: reqDoc.username,
      name: reqDoc.name,
      avatar: '',
      content: `joined as ${chosenType === 'video' ? 'video' : 'audio'} guest`,
      type: 'SYSTEM',
      is_pinned: false,
      is_deleted: false,
      created_at: new Date().toISOString(),
    }).catch(() => {});

    return NextResponse.json({ ok: true, guest: guestDoc });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to process guest request' }, { status: 500 });
  }
}
