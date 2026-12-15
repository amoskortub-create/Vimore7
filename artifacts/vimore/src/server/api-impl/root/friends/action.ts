import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { BUCKET, COL, getFileUrl } from '@/lib/appwrite';
import { findUserByUsername, getAuthenticatedProfile, safeNotify } from '@/lib/server-helpers';

function resolveUserAvatar(userDoc: any): string {
  if (userDoc?.avatar_id) return getFileUrl(BUCKET.AVATARS, String(userDoc.avatar_id));
  return String(userDoc?.avatar || userDoc?.avatar_url || '');
}

async function ensureFollowRelation(
  db: ReturnType<typeof getAdminDatabases>,
  followerDoc: any,
  followingDoc: any
): Promise<boolean> {
  const followerId = String(followerDoc?.$id || '');
  const followingId = String(followingDoc?.$id || '');
  if (!followerId || !followingId || followerId === followingId) return false;

  const existing = await db.listDocuments(DATABASE_ID, COL.FOLLOWS, [
    Query.equal('follower_id', followerId),
    Query.equal('following_id', followingId),
    Query.limit(1),
  ]);
  if (existing.documents.length > 0) return false;

  await db.createDocument(DATABASE_ID, COL.FOLLOWS, ID.unique(), {
    follower_id: followerId,
    following_id: followingId,
    follower_username: String(followerDoc.username || ''),
    following_username: String(followingDoc.username || ''),
  });

  await Promise.allSettled([
    db.updateDocument(DATABASE_ID, COL.USERS, followerId, {
      following_count: Number(followerDoc.following_count || 0) + 1,
    }),
    db.updateDocument(DATABASE_ID, COL.USERS, followingId, {
      followers_count: Number(followingDoc.followers_count || 0) + 1,
    }),
  ]);
  return true;
}

async function removeFollowRelation(
  db: ReturnType<typeof getAdminDatabases>,
  followerDoc: any,
  followingDoc: any
): Promise<boolean> {
  const followerId = String(followerDoc?.$id || '');
  const followingId = String(followingDoc?.$id || '');
  if (!followerId || !followingId) return false;

  const existing = await db.listDocuments(DATABASE_ID, COL.FOLLOWS, [
    Query.equal('follower_id', followerId),
    Query.equal('following_id', followingId),
    Query.limit(10),
  ]);
  if (existing.documents.length === 0) return false;

  await Promise.allSettled(
    existing.documents.map((doc: any) => db.deleteDocument(DATABASE_ID, COL.FOLLOWS, doc.$id))
  );

  await Promise.allSettled([
    db.updateDocument(DATABASE_ID, COL.USERS, followerId, {
      following_count: Math.max(0, Number(followerDoc.following_count || 0) - 1),
    }),
    db.updateDocument(DATABASE_ID, COL.USERS, followingId, {
      followers_count: Math.max(0, Number(followingDoc.followers_count || 0) - 1),
    }),
  ]);
  return true;
}

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '').trim();
    const targetUsername = String(body.targetUsername || '').trim().replace(/^@/, '');

    if (!action || !targetUsername) {
      return NextResponse.json({ error: 'action and targetUsername are required' }, { status: 400 });
    }

    const target = await findUserByUsername(targetUsername);
    if (!target) {
      return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
    }

    const meId = session.authUser.$id;
    const targetId = target.$id;
    if (meId === targetId) {
      return NextResponse.json({ error: 'Cannot perform friend action on yourself' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const meAvatar = resolveUserAvatar(session.profileDoc);
    const meName = session.profileDoc.name || session.profileDoc.username;

    if (action === 'send') {
      const [sentRes, recvRes] = await Promise.all([
        db.listDocuments(DATABASE_ID, COL.FRIEND_REQUESTS, [
          Query.equal('from_user_id', meId),
          Query.equal('to_user_id', targetId),
          Query.limit(5),
        ]),
        db.listDocuments(DATABASE_ID, COL.FRIEND_REQUESTS, [
          Query.equal('from_user_id', targetId),
          Query.equal('to_user_id', meId),
          Query.limit(5),
        ]),
      ]);

      const allExisting = [...sentRes.documents, ...recvRes.documents];
      const accepted = allExisting.find((d: any) => d.status === 'ACCEPTED');
      if (accepted) {
        await ensureFollowRelation(db, session.profileDoc, target).catch(() => {});
        return NextResponse.json({ ok: true, status: 'ACCEPTED' });
      }

      const pendingSent = sentRes.documents.find((d: any) => d.status === 'PENDING');
      if (!pendingSent) {
        await db.createDocument(DATABASE_ID, COL.FRIEND_REQUESTS, ID.unique(), {
          from_user_id: meId,
          to_user_id: targetId,
          status: 'PENDING',
        });
        await ensureFollowRelation(db, session.profileDoc, target).catch(() => {});
        await safeNotify({
          user_id: targetId,
          from_user_id: meId,
          from_user_name: meName,
          from_user_avatar: meAvatar,
          type: 'FRIEND_REQUEST',
          title: 'New Handshake Request',
          content: `${meName} sent you a handshake request.`,
          action_href: `/profile/${session.profileDoc.username}`,
        });
      } else {
        await ensureFollowRelation(db, session.profileDoc, target).catch(() => {});
      }
      return NextResponse.json({ ok: true, status: 'PENDING' });
    }

    if (action === 'confirm') {
      const reqs = await db.listDocuments(DATABASE_ID, COL.FRIEND_REQUESTS, [
        Query.equal('from_user_id', targetId),
        Query.equal('to_user_id', meId),
        Query.limit(10),
      ]);

      let newlyAccepted = 0;
      for (const r of reqs.documents) {
        if (r.status === 'PENDING') {
          await db.updateDocument(DATABASE_ID, COL.FRIEND_REQUESTS, r.$id, { status: 'ACCEPTED' });
          newlyAccepted += 1;
        }
      }

      if (newlyAccepted > 0) {
        await Promise.allSettled([
          db.updateDocument(DATABASE_ID, COL.USERS, meId, {
            friends_count: Number(session.profileDoc.friends_count || 0) + 1,
          }),
          db.updateDocument(DATABASE_ID, COL.USERS, targetId, {
            friends_count: Number(target.friends_count || 0) + 1,
          }),
          ensureFollowRelation(db, session.profileDoc, target),
          safeNotify({
            user_id: targetId,
            from_user_id: meId,
            from_user_name: meName,
            from_user_avatar: meAvatar,
            type: 'FRIEND_ACCEPT',
            title: 'Handshake Confirmed',
            content: `${meName} accepted your handshake request.`,
            action_href: `/profile/${session.profileDoc.username}`,
          }),
        ]);
      } else {
        await ensureFollowRelation(db, session.profileDoc, target).catch(() => {});
      }

      return NextResponse.json({ ok: true, status: 'ACCEPTED' });
    }

    if (action === 'cancel' || action === 'unfriend') {
      const [sent, received] = await Promise.all([
        db.listDocuments(DATABASE_ID, COL.FRIEND_REQUESTS, [
          Query.equal('from_user_id', meId),
          Query.equal('to_user_id', targetId),
          Query.limit(10),
        ]),
        db.listDocuments(DATABASE_ID, COL.FRIEND_REQUESTS, [
          Query.equal('from_user_id', targetId),
          Query.equal('to_user_id', meId),
          Query.limit(10),
        ]),
      ]);

      const allDocs = [...sent.documents, ...received.documents];
      const docsToDelete = action === 'cancel'
        ? allDocs.filter((r: any) => r.status === 'PENDING')
        : allDocs;

      await Promise.allSettled(
        docsToDelete.map((r: any) => db.deleteDocument(DATABASE_ID, COL.FRIEND_REQUESTS, r.$id))
      );

      if (action === 'cancel') {
        await removeFollowRelation(db, session.profileDoc, target).catch(() => {});
      }

      if (action === 'unfriend') {
        const hadAccepted = allDocs.some((r: any) => r.status === 'ACCEPTED');
        if (hadAccepted) {
          await Promise.allSettled([
            db.updateDocument(DATABASE_ID, COL.USERS, meId, {
              friends_count: Math.max(0, Number(session.profileDoc.friends_count || 0) - 1),
            }),
            db.updateDocument(DATABASE_ID, COL.USERS, targetId, {
              friends_count: Math.max(0, Number(target.friends_count || 0) - 1),
            }),
          ]);
        }
        await Promise.allSettled([
          removeFollowRelation(db, session.profileDoc, target),
          removeFollowRelation(db, target, session.profileDoc),
        ]);
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Friend action failed' }, { status: 500 });
  }
}
