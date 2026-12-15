import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const targetId = String(body.targetId || body.postId || '').trim();
    const targetType = body.targetType === 'comment' ? 'comment' : 'post';
    const action = String(body.action || '').trim();
    const validActions =
      targetType === 'comment'
        ? ['like', 'remove-like']
        : ['like', 'remove-like', 'unlike', 'remove-unlike'];

    if (!targetId || !validActions.includes(action)) {
      return NextResponse.json({ error: 'targetId and valid action required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const userId = session.authUser.$id;

    // Verify target document exists
    await db.getDocument(
      DATABASE_ID,
      targetType === 'comment' ? COL.POST_COMMENTS : COL.POSTS,
      targetId
    );

    // Query existing reactions for this user + target (NEVER touch VIEW records)
    const existing = await db.listDocuments(DATABASE_ID, COL.POST_REACTIONS, [
      Query.equal('post_id', targetId),
      Query.equal('user_id', userId),
      Query.limit(25),
    ]);

    const likeDocs = existing.documents.filter(
      (d: any) =>
        d.reaction_type === 'LIKE' ||
        ((d.reaction_type === null || d.reaction_type === undefined || d.reaction_type === '') &&
          d.type === 'like')
    );
    const unlikeDocs = existing.documents.filter(
      (d: any) =>
        d.reaction_type === 'UNLIKE' ||
        ((d.reaction_type === null || d.reaction_type === undefined || d.reaction_type === '') &&
          d.type === 'unlike')
    );

    let isLiked = likeDocs.length > 0;
    let isUnliked = unlikeDocs.length > 0;

    if (action === 'like') {
      // Remove any dislike first
      for (const d of unlikeDocs) {
        await db.deleteDocument(DATABASE_ID, COL.POST_REACTIONS, d.$id).catch(() => {});
      }
      isUnliked = false;

      if (likeDocs.length === 0) {
        await db.createDocument(DATABASE_ID, COL.POST_REACTIONS, ID.unique(), {
          post_id: targetId,
          user_id: userId,
          type: 'like',
          reaction_type: 'LIKE',
        });
      } else {
        // Deduplicate & normalize legacy null reaction_type docs without creating a second like
        const [primary, ...duplicates] = likeDocs;
        if (primary.reaction_type !== 'LIKE') {
          await db.updateDocument(DATABASE_ID, COL.POST_REACTIONS, primary.$id, {
            type: 'like',
            reaction_type: 'LIKE',
          }).catch(() => {});
        }
        for (const dup of duplicates) {
          await db.deleteDocument(DATABASE_ID, COL.POST_REACTIONS, dup.$id).catch(() => {});
        }
      }
      isLiked = true;
    } else if (action === 'remove-like') {
      // Delete exact LIKE document IDs only; if not found, stay unliked without error
      for (const d of likeDocs) {
        await db.deleteDocument(DATABASE_ID, COL.POST_REACTIONS, d.$id).catch(() => {});
      }
      isLiked = false;
    } else if (action === 'unlike') {
      // Remove any like first
      for (const d of likeDocs) {
        await db.deleteDocument(DATABASE_ID, COL.POST_REACTIONS, d.$id).catch(() => {});
      }
      isLiked = false;

      if (unlikeDocs.length === 0) {
        await db.createDocument(DATABASE_ID, COL.POST_REACTIONS, ID.unique(), {
          post_id: targetId,
          user_id: userId,
          type: 'unlike',
          reaction_type: 'UNLIKE',
        });
      } else {
        const [primary, ...duplicates] = unlikeDocs;
        if (primary.reaction_type !== 'UNLIKE') {
          await db.updateDocument(DATABASE_ID, COL.POST_REACTIONS, primary.$id, {
            type: 'unlike',
            reaction_type: 'UNLIKE',
          }).catch(() => {});
        }
        for (const dup of duplicates) {
          await db.deleteDocument(DATABASE_ID, COL.POST_REACTIONS, dup.$id).catch(() => {});
        }
      }
      isUnliked = true;
    } else if (action === 'remove-unlike') {
      for (const d of unlikeDocs) {
        await db.deleteDocument(DATABASE_ID, COL.POST_REACTIONS, d.$id).catch(() => {});
      }
      isUnliked = false;
    }

    // Recompute authoritative server counts from post_reactions
    const [likesRes, unlikesRes] = await Promise.all([
      db.listDocuments(DATABASE_ID, COL.POST_REACTIONS, [
        Query.equal('post_id', targetId),
        Query.equal('reaction_type', 'LIKE'),
        Query.limit(1),
      ]),
      targetType === 'post'
        ? db.listDocuments(DATABASE_ID, COL.POST_REACTIONS, [
            Query.equal('post_id', targetId),
            Query.equal('reaction_type', 'UNLIKE'),
            Query.limit(1),
          ])
        : Promise.resolve({ total: 0 }),
    ]);

    const likesCount = Math.max(0, Number(likesRes.total || 0));
    const unlikesCount = Math.max(0, Number(unlikesRes.total || 0));

    if (targetType === 'comment') {
      await db.updateDocument(DATABASE_ID, COL.POST_COMMENTS, targetId, {
        likes_count: likesCount,
      }).catch(() => {});
    } else {
      await db.updateDocument(DATABASE_ID, COL.POSTS, targetId, {
        likes_count: likesCount,
        unlikes_count: unlikesCount,
      });
    }

    return NextResponse.json({
      ok: true,
      targetId,
      targetType,
      isLiked,
      isUnliked,
      likesCount,
      unlikesCount,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Reaction failed' }, { status: 500 });
  }
}
