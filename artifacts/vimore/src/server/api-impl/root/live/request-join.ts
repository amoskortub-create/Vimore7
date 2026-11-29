import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile, safeNotify } from '@/lib/server-helpers';
import { getRoomModerationLists, resolveLiveAvatar } from '@/lib/live-server';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const action = String(body.action || 'request').trim(); // 'request' | 'invite' | 'cancel'
    const requestedType = body.requestedType === 'audio' ? 'audio' : 'video';
    const targetUserId = String(body.targetUserId || '').trim();

    if (!liveId) {
      return NextResponse.json({ error: 'liveId is required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc || liveDoc.status !== 'LIVE') {
      return NextResponse.json({ error: 'LIVE stream is not active' }, { status: 404 });
    }

    const userId = session.authUser.$id;
    const isHost = liveDoc.host_id === userId;

    if (action === 'cancel') {
      const requestId = String(body.requestId || '').trim();
      if (requestId) {
        await db.updateDocument(DATABASE_ID, COL.LIVE_REQUESTS, requestId, { status: 'CANCELLED' }).catch(() => {});
      } else {
        const mine = await db.listDocuments(DATABASE_ID, COL.LIVE_REQUESTS, [
          Query.equal('live_id', liveId),
          Query.equal('user_id', userId),
          Query.equal('status', 'PENDING'),
          Query.limit(5),
        ]);
        for (const r of mine.documents) {
          await db.updateDocument(DATABASE_ID, COL.LIVE_REQUESTS, r.$id, { status: 'CANCELLED' }).catch(() => {});
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (action === 'invite') {
      if (!isHost) {
        return NextResponse.json({ error: 'Only the host can invite guests' }, { status: 403 });
      }
      if (!targetUserId || targetUserId === userId || targetUserId === liveDoc.host_id) {
        return NextResponse.json({ error: 'Valid targetUserId required' }, { status: 400 });
      }

      const targetDoc = await db.getDocument(DATABASE_ID, COL.USERS, targetUserId).catch(() => null);
      if (!targetDoc) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      const existing = await db.listDocuments(DATABASE_ID, COL.LIVE_REQUESTS, [
        Query.equal('live_id', liveId),
        Query.equal('user_id', targetUserId),
        Query.equal('status', 'PENDING'),
        Query.limit(1),
      ]);
      if (existing.documents[0]) {
        return NextResponse.json({ ok: true, request: existing.documents[0] });
      }

      const requestDoc = await db.createDocument(DATABASE_ID, COL.LIVE_REQUESTS, ID.unique(), {
        live_id: liveId,
        user_id: targetUserId,
        username: String(targetDoc.username || targetUserId),
        name: String(targetDoc.name || targetDoc.username || 'Guest'),
        avatar: resolveLiveAvatar(targetDoc),
        direction: 'INVITE',
        requested_type: requestedType,
        status: 'PENDING',
        created_at: new Date().toISOString(),
      });

      await safeNotify({
        user_id: targetUserId,
        from_user_id: userId,
        from_user_name: liveDoc.host_name,
        from_user_avatar: liveDoc.host_avatar,
        type: 'LIVE_INVITE',
        title: `${liveDoc.host_name} invited you to join LIVE`,
        content: `Join ${liveDoc.title} as a co-host (${requestedType})`,
        action_href: `/live/${liveDoc.host_username}`,
      });

      return NextResponse.json({ ok: true, request: requestDoc });
    }

    // Default: viewer requests to join
    if (isHost) {
      return NextResponse.json({ error: 'Host is already live' }, { status: 400 });
    }

    const modLists = await getRoomModerationLists(db, liveId);
    if (modLists.blockedUserIds.includes(userId)) {
      return NextResponse.json({ error: 'You are blocked from this LIVE' }, { status: 403 });
    }

    const activeGuest = await db.listDocuments(DATABASE_ID, COL.LIVE_GUESTS, [
      Query.equal('live_id', liveId),
      Query.equal('user_id', userId),
      Query.equal('status', 'ACTIVE'),
      Query.limit(1),
    ]);
    if (activeGuest.documents[0]) {
      return NextResponse.json({ ok: true, alreadyGuest: true, guest: activeGuest.documents[0] });
    }

    const existingReq = await db.listDocuments(DATABASE_ID, COL.LIVE_REQUESTS, [
      Query.equal('live_id', liveId),
      Query.equal('user_id', userId),
      Query.equal('status', 'PENDING'),
      Query.limit(1),
    ]);
    if (existingReq.documents[0]) {
      return NextResponse.json({ ok: true, request: existingReq.documents[0] });
    }

    const profile = session.profileDoc;
    const reqDoc = await db.createDocument(DATABASE_ID, COL.LIVE_REQUESTS, ID.unique(), {
      live_id: liveId,
      user_id: userId,
      username: String(profile.username || userId),
      name: String(profile.name || profile.username || 'Guest'),
      avatar: resolveLiveAvatar(profile),
      direction: 'REQUEST',
      requested_type: requestedType,
      status: 'PENDING',
      created_at: new Date().toISOString(),
    });

    return NextResponse.json({ ok: true, request: reqDoc });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Guest request failed' }, { status: 500 });
  }
}
