import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { mintMtlRtcToken } from '@/lib/mtl-rtc';
import { getRoomModerationLists, loadLiveSnapshot } from '@/lib/live-server';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Please sign in to watch LIVE streams.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const username = String(body.username || '').trim().replace(/^@/, '');

    const db = getAdminDatabases();
    let liveDoc: any = null;

    if (liveId) {
      liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    } else if (username) {
      const res = await db.listDocuments(DATABASE_ID, COL.LIVES, [
        Query.equal('host_username', username),
        Query.equal('status', 'LIVE'),
        Query.limit(1),
      ]);
      liveDoc = res.documents[0] ?? null;
    }

    if (!liveDoc) {
      return NextResponse.json({ error: 'LIVE stream not found' }, { status: 404 });
    }
    if (liveDoc.status !== 'LIVE') {
      const snapshot = await loadLiveSnapshot(db, liveDoc, session.authUser.$id);
      return NextResponse.json({
        ok: false,
        ended: true,
        error: 'This LIVE stream has ended.',
        ...snapshot,
      }, { status: 410 });
    }

    const userId = session.authUser.$id;
    const displayName = String(session.profileDoc.name || session.profileDoc.username || 'Viewer');
    const modLists = await getRoomModerationLists(db, liveDoc.$id);

    if (modLists.blockedUserIds.includes(userId)) {
      return NextResponse.json({ error: 'You have been removed from this LIVE stream.' }, { status: 403 });
    }

    const isHost = liveDoc.host_id === userId;
    let updatedLive = liveDoc;
    if (!isHost) {
      // Prevent StrictMode / rapid double-mount from double-counting the same viewer
      const tenSecAgo = new Date(Date.now() - 12_000).toISOString();
      const recentJoin = await db.listDocuments(DATABASE_ID, COL.LIVE_COMMENTS, [
        Query.equal('live_id', liveDoc.$id),
        Query.equal('user_id', userId),
        Query.equal('type', 'JOIN'),
        Query.greaterThan('$createdAt', tenSecAgo),
        Query.limit(1),
      ]).catch(() => ({ total: 0, documents: [] }));

      if (recentJoin.total === 0) {
        const nextCount = Math.max(1, Number(liveDoc.viewer_count || 0) + 1);
        const nextPeak = Math.max(Number(liveDoc.peak_viewers || 0), nextCount);
        updatedLive = await db.updateDocument(DATABASE_ID, COL.LIVES, liveDoc.$id, {
          viewer_count: nextCount,
          peak_viewers: nextPeak,
        });

        await db.createDocument(DATABASE_ID, COL.LIVE_COMMENTS, ID.unique(), {
          live_id: liveDoc.$id,
          user_id: userId,
          username: String(session.profileDoc.username || ''),
          name: displayName,
          avatar: '',
          content: 'joined the LIVE',
          type: 'JOIN',
          is_pinned: false,
          is_deleted: false,
          created_at: new Date().toISOString(),
        }).catch(() => {});
      }
    }

    const { token, serverUrl } = await mintMtlRtcToken(liveDoc.room_name, userId, displayName);
    const snapshot = await loadLiveSnapshot(db, updatedLive, userId);

    return NextResponse.json({
      ok: true,
      isHost,
      token,
      serverUrl,
      ...snapshot,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to join LIVE' }, { status: 500 });
  }
}
