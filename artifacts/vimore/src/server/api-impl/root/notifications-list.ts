import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { BUCKET, COL, getFileUrl, isMediaUrl, toProxyUrl } from '@/lib/appwrite';
import { getAuthenticatedProfile, isValidFileId } from '@/lib/server-helpers';

function normalizeAvatar(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val) return '';
  if (val === '/icon.svg' || val.startsWith('/icons/')) return val;
  if (val.startsWith('/api/file/') || val.includes('/storage/buckets/')) {
    return toProxyUrl(val);
  }
  if (isMediaUrl(val)) return val;
  if (isValidFileId(val)) return getFileUrl(BUCKET.AVATARS, val);
  return '';
}

export async function GET(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = getAdminDatabases();
    const res = await db.listDocuments(DATABASE_ID, COL.NOTIFICATIONS, [
      Query.equal('user_id', session.authUser.$id),
      Query.orderDesc('$createdAt'),
      Query.limit(100),
    ]);

    const senderIds = Array.from(
      new Set(
        res.documents
          .map((d: any) => (typeof d.from_user_id === 'string' ? d.from_user_id.trim() : ''))
          .filter((id: string) => Boolean(id) && id !== 'system')
      )
    );

    const sendersById = new Map<string, any>();
    for (let i = 0; i < senderIds.length; i += 100) {
      const batch = senderIds.slice(i, i + 100);
      try {
        const usersRes = await db.listDocuments(DATABASE_ID, COL.USERS, [
          Query.equal('$id', batch),
          Query.limit(batch.length),
        ]);
        for (const u of usersRes.documents) {
          sendersById.set(u.$id, u);
        }
      } catch {
        // non-fatal: fall back to notification document fields
      }
    }

    const documents = res.documents.map((doc: any) => {
      const senderId = typeof doc.from_user_id === 'string' ? doc.from_user_id.trim() : '';
      const sender = senderId ? sendersById.get(senderId) : undefined;
      const resolvedAvatar =
        normalizeAvatar(sender?.avatar_id) ||
        normalizeAvatar(sender?.avatar) ||
        normalizeAvatar(doc.avatar) ||
        normalizeAvatar(doc.from_user_avatar);

      return {
        ...doc,
        avatar: resolvedAvatar,
        from_user_avatar: resolvedAvatar,
        from_user_name: doc.from_user_name || sender?.name || sender?.username || 'ViMore',
        target_username: doc.target_username || sender?.username || undefined,
      };
    });

    return NextResponse.json({ documents, total: res.total });
  } catch (err: any) {
    return NextResponse.json({ documents: [], total: 0, error: err?.message });
  }
}
