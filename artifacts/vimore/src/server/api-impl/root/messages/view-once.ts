import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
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
    const messageId = String(body.messageId || '').trim();
    const isGroup = Boolean(body.isGroup);

    if (!messageId) {
      return NextResponse.json({ error: 'messageId required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const collection = isGroup ? COL.GROUP_MESSAGES : COL.MESSAGES;
    const msg = await db.getDocument(DATABASE_ID, collection, messageId).catch(() => null);
    if (!msg) {
      return NextResponse.json({ error: 'Message not found' }, { status: 404 });
    }

    const userId = session.authUser.$id;
    if (isGroup) {
      const clusterId = String(msg.group_id || msg.cluster_id || '').trim();
      let isMember = msg.sender_id === userId;
      if (!isMember && clusterId) {
        const memRes = await db.listDocuments(DATABASE_ID, COL.CLUSTER_MEMBERS, [
          Query.equal('cluster_id', clusterId),
          Query.equal('user_id', userId),
          Query.limit(1),
        ]).catch(() => ({ documents: [] as any[] }));
        isMember = memRes.documents.length > 0;
      }
      if (!isMember) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    } else if (msg.sender_id !== userId && msg.receiver_id !== userId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const updated = await db.updateDocument(DATABASE_ID, collection, messageId, {
      is_viewed: true,
      media_url: '',
      media_id: '',
    });

    return NextResponse.json({ ok: true, message: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'View-once update failed' }, { status: 500 });
  }
}
