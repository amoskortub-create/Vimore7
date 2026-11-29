import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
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
    const action = String(body.action || '').trim();
    if (!liveId || !action) {
      return NextResponse.json({ error: 'liveId and action required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc) {
      return NextResponse.json({ error: 'LIVE stream not found' }, { status: 404 });
    }

    const actorId = session.authUser.$id;
    const role = String(session.profileDoc.role || 'USER').toUpperCase();
    const isHostOrMod = liveDoc.host_id === actorId || role === 'SUPER' || role === 'MODERATOR';

    if (action === 'report') {
      const reason = String(body.reason || 'Inappropriate LIVE content').trim().slice(0, 400);
      const nowIso = new Date().toISOString();

      const reportDoc = await db.createDocument(DATABASE_ID, COL.LIVE_SETTINGS, ID.unique(), {
        doc_type: 'REPORT',
        testing_enabled: false,
        live_id: liveId,
        target_user_id: String(liveDoc.host_id || ''),
        target_username: String(liveDoc.host_username || ''),
        reporter_id: actorId,
        reason,
        status: 'OPEN',
        created_by: String(session.profileDoc.username || actorId),
        created_at: nowIso,
      });

      // Also surface inside existing admin reports queue
      await db.createDocument(DATABASE_ID, COL.ADMIN_REPORTS, ID.unique(), {
        reporter_id: actorId,
        reporter_name: String(session.profileDoc.name || session.profileDoc.username || 'User'),
        target_id: liveId,
        target_type: 'LIVE',
        reason,
        details: `LIVE @${liveDoc.host_username}: ${liveDoc.title}`,
        status: 'PENDING',
      }).catch(() => {});

      return NextResponse.json({ ok: true, report: reportDoc });
    }

    if (!isHostOrMod) {
      return NextResponse.json({ error: 'Only host or moderator can change LIVE settings' }, { status: 403 });
    }

    if (action === 'settings') {
      const updates: Record<string, any> = {};
      if (body.slowModeSeconds !== undefined) {
        updates.slow_mode_seconds = Math.max(0, Math.min(60, Number(body.slowModeSeconds || 0)));
      }
      if (body.profanityFilter !== undefined) {
        updates.profanity_filter = Boolean(body.profanityFilter);
      }
      if (body.lowBandwidthMode !== undefined) {
        updates.low_bandwidth_mode = Boolean(body.lowBandwidthMode);
      }
      const updated = await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, updates);
      return NextResponse.json({ ok: true, live: updated });
    }

    const targetUserId = String(body.targetUserId || '').trim();
    const targetUsername = String(body.targetUsername || '').trim();
    if (!targetUserId || targetUserId === liveDoc.host_id) {
      return NextResponse.json({ error: 'Valid targetUserId required' }, { status: 400 });
    }

    if (action === 'mute_user' || action === 'block_user') {
      const docType = action === 'block_user' ? 'ROOM_BLOCK' : 'ROOM_MUTE';
      const existing = await db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
        Query.equal('live_id', liveId),
        Query.equal('doc_type', docType),
        Query.equal('target_user_id', targetUserId),
        Query.equal('status', 'ACTIVE'),
        Query.limit(1),
      ]);
      if (!existing.documents[0]) {
        await db.createDocument(DATABASE_ID, COL.LIVE_SETTINGS, ID.unique(), {
          doc_type: docType,
          testing_enabled: false,
          live_id: liveId,
          target_user_id: targetUserId,
          target_username: targetUsername,
          status: 'ACTIVE',
          created_by: actorId,
          created_at: new Date().toISOString(),
        });
      }

      if (action === 'block_user') {
        const gRes = await db.listDocuments(DATABASE_ID, COL.LIVE_GUESTS, [
          Query.equal('live_id', liveId),
          Query.equal('user_id', targetUserId),
          Query.equal('status', 'ACTIVE'),
          Query.limit(5),
        ]).catch(() => ({ documents: [] }));
        for (const g of gRes.documents) {
          await db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, g.$id, { status: 'KICKED' }).catch(() => {});
        }
      }

      return NextResponse.json({ ok: true });
    }

    if (action === 'unmute_user' || action === 'unblock_user') {
      const docType = action === 'unblock_user' ? 'ROOM_BLOCK' : 'ROOM_MUTE';
      const existing = await db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
        Query.equal('live_id', liveId),
        Query.equal('doc_type', docType),
        Query.equal('target_user_id', targetUserId),
        Query.equal('status', 'ACTIVE'),
        Query.limit(5),
      ]);
      for (const d of existing.documents) {
        await db.updateDocument(DATABASE_ID, COL.LIVE_SETTINGS, d.$id, { status: 'REVOKED' }).catch(() => {});
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Invalid moderation action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Moderation failed' }, { status: 500 });
  }
}
