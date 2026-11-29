import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { getRoomModerationLists, resolveLiveAvatar } from '@/lib/live-server';
import { filterLiveProfanity } from '@/lib/live-utils';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const rawContent = String(body.content || '').trim();
    const type = body.type === 'QA' ? 'QA' : 'CHAT';

    if (!liveId || !rawContent) {
      return NextResponse.json({ error: 'liveId and content are required' }, { status: 400 });
    }
    if (rawContent.length > 300) {
      return NextResponse.json({ error: 'Comment too long (max 300 chars)' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc || liveDoc.status !== 'LIVE') {
      return NextResponse.json({ error: 'LIVE is not active' }, { status: 404 });
    }

    const userId = session.authUser.$id;
    const isHost = liveDoc.host_id === userId;

    if (!isHost) {
      const modLists = await getRoomModerationLists(db, liveId);
      if (modLists.blockedUserIds.includes(userId)) {
        return NextResponse.json({ error: 'You are blocked from this LIVE' }, { status: 403 });
      }
      if (modLists.mutedUserIds.includes(userId)) {
        return NextResponse.json({ error: 'You are muted in this LIVE chat' }, { status: 403 });
      }

      const slowSec = Number(liveDoc.slow_mode_seconds || 0);
      if (slowSec > 0) {
        const recent = await db.listDocuments(DATABASE_ID, COL.LIVE_COMMENTS, [
          Query.equal('live_id', liveId),
          Query.orderDesc('$createdAt'),
          Query.limit(20),
        ]);
        const myLast = recent.documents.find((c: any) => c.user_id === userId && c.type === 'CHAT');
        if (myLast) {
          const lastMs = Date.parse(String(myLast.created_at || myLast.$createdAt || ''));
          const elapsed = (Date.now() - lastMs) / 1000;
          if (Number.isFinite(elapsed) && elapsed < slowSec) {
            const wait = Math.ceil(slowSec - elapsed);
            return NextResponse.json(
              { error: `Slow mode active. Please wait ${wait}s before commenting again.` },
              { status: 429 }
            );
          }
        }
      }
    }

    const profanityOn = liveDoc.profanity_filter !== false;
    const cleanText = filterLiveProfanity(rawContent, profanityOn);
    const profile = session.profileDoc;

    const commentDoc = await db.createDocument(DATABASE_ID, COL.LIVE_COMMENTS, ID.unique(), {
      live_id: liveId,
      user_id: userId,
      username: String(profile.username || userId),
      name: String(profile.name || profile.username || 'Viewer'),
      avatar: resolveLiveAvatar(profile),
      content: cleanText,
      type,
      is_pinned: false,
      is_deleted: false,
      created_at: new Date().toISOString(),
    });

    return NextResponse.json({ ok: true, comment: commentDoc });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Comment failed' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const commentId = String(body.commentId || '').trim();
    const action = String(body.action || '').trim(); // 'pin' | 'unpin' | 'delete'

    if (!liveId || !commentId || !action) {
      return NextResponse.json({ error: 'liveId, commentId, and action required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc) return NextResponse.json({ error: 'LIVE not found' }, { status: 404 });

    const role = String(session.profileDoc.role || 'USER').toUpperCase();
    const isMod = liveDoc.host_id === session.authUser.$id || role === 'SUPER' || role === 'MODERATOR';
    if (!isMod) {
      return NextResponse.json({ error: 'Only host or moderator can moderate chat' }, { status: 403 });
    }

    if (action === 'delete') {
      await db.updateDocument(DATABASE_ID, COL.LIVE_COMMENTS, commentId, { is_deleted: true, is_pinned: false });
      if (liveDoc.pinned_comment_id === commentId) {
        await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, { pinned_comment_id: '' }).catch(() => {});
      }
      return NextResponse.json({ ok: true });
    }

    if (action === 'pin') {
      if (liveDoc.pinned_comment_id && liveDoc.pinned_comment_id !== commentId) {
        await db.updateDocument(DATABASE_ID, COL.LIVE_COMMENTS, liveDoc.pinned_comment_id, {
          is_pinned: false,
        }).catch(() => {});
      }
      await db.updateDocument(DATABASE_ID, COL.LIVE_COMMENTS, commentId, { is_pinned: true });
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, { pinned_comment_id: commentId });
      return NextResponse.json({ ok: true });
    }

    if (action === 'unpin') {
      await db.updateDocument(DATABASE_ID, COL.LIVE_COMMENTS, commentId, { is_pinned: false });
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, { pinned_comment_id: '' });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Comment moderation failed' }, { status: 500 });
  }
}
