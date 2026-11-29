import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { createAuditEntry, requireAdminUser, safeNotify } from '@/lib/server-helpers';
import { getLiveGlobalSettings } from '@/lib/live-server';

export async function GET(req: NextRequest) {
  try {
    const admin = await requireAdminUser(req, ['SUPER', 'MODERATOR']);
    if (!admin) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const db = getAdminDatabases();
    const [activeRes, recentRes, reportsRes, settings] = await Promise.all([
      db.listDocuments(DATABASE_ID, COL.LIVES, [
        Query.equal('status', 'LIVE'),
        Query.orderDesc('$createdAt'),
        Query.limit(50),
      ]),
      db.listDocuments(DATABASE_ID, COL.LIVES, [
        Query.equal('status', 'ENDED'),
        Query.orderDesc('$createdAt'),
        Query.limit(20),
      ]),
      db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
        Query.equal('doc_type', 'REPORT'),
        Query.orderDesc('$createdAt'),
        Query.limit(50),
      ]),
      getLiveGlobalSettings(db),
    ]);

    return NextResponse.json({
      ok: true,
      testingEnabled: settings.testingEnabled,
      bypassUsers: settings.bypassDocs,
      liveBans: settings.banDocs,
      activeLives: activeRes.documents,
      recentEndedLives: recentRes.documents,
      reports: reportsRes.documents,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load LIVE admin data' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdminUser(req, ['SUPER', 'MODERATOR']);
    if (!admin) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '').trim();
    const db = getAdminDatabases();
    const adminId = admin.authUser.$id;
    const adminName = String(admin.profileDoc.name || admin.profileDoc.username || 'Admin');

    if (action === 'toggle_testing') {
      const enabled = Boolean(body.enabled);
      const existing = await db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
        Query.equal('doc_type', 'CONFIG'),
        Query.limit(1),
      ]);
      if (existing.documents[0]) {
        await db.updateDocument(DATABASE_ID, COL.LIVE_SETTINGS, existing.documents[0].$id, {
          testing_enabled: enabled,
          created_by: adminName,
        });
      } else {
        await db.createDocument(DATABASE_ID, COL.LIVE_SETTINGS, ID.unique(), {
          doc_type: 'CONFIG',
          testing_enabled: enabled,
          status: 'ACTIVE',
          created_by: adminName,
          created_at: new Date().toISOString(),
        });
      }
      await createAuditEntry({
        action: 'LIVE_TESTING_TOGGLE',
        details: `${adminName} set LIVE testing mode to ${enabled ? 'ENABLED' : 'DISABLED'}.`,
        performedBy: admin.profileDoc.username || adminId,
        performedByName: adminName,
        performedById: adminId,
      });
      return NextResponse.json({ ok: true, testingEnabled: enabled });
    }

    if (action === 'add_bypass' || action === 'remove_bypass') {
      const targetUserId = String(body.targetUserId || '').trim();
      const usernameInput = String(body.username || '').trim().replace(/^@/, '');

      let resolvedId = targetUserId;
      let resolvedUsername = usernameInput;

      if (!resolvedId && resolvedUsername) {
        const uRes = await db.listDocuments(DATABASE_ID, COL.USERS, [
          Query.equal('username', resolvedUsername),
          Query.limit(1),
        ]);
        if (uRes.documents[0]) {
          resolvedId = uRes.documents[0].$id;
          resolvedUsername = uRes.documents[0].username;
        }
      } else if (resolvedId && !resolvedUsername) {
        const uDoc = await db.getDocument(DATABASE_ID, COL.USERS, resolvedId).catch(() => null);
        if (uDoc) resolvedUsername = String(uDoc.username || resolvedId);
      }

      if (!resolvedId) {
        return NextResponse.json({ error: 'User not found for follower bypass' }, { status: 404 });
      }

      const existing = await db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
        Query.equal('doc_type', 'BYPASS'),
        Query.equal('target_user_id', resolvedId),
        Query.equal('status', 'ACTIVE'),
        Query.limit(5),
      ]);

      if (action === 'add_bypass') {
        if (!existing.documents[0]) {
          await db.createDocument(DATABASE_ID, COL.LIVE_SETTINGS, ID.unique(), {
            doc_type: 'BYPASS',
            testing_enabled: false,
            target_user_id: resolvedId,
            target_username: resolvedUsername,
            status: 'ACTIVE',
            created_by: adminName,
            created_at: new Date().toISOString(),
          });
        }
        await createAuditEntry({
          action: 'LIVE_BYPASS_ADD',
          details: `${adminName} granted Go LIVE follower bypass to @${resolvedUsername || resolvedId}.`,
          performedBy: admin.profileDoc.username || adminId,
          performedByName: adminName,
          performedById: adminId,
        });
        return NextResponse.json({ ok: true, added: true });
      } else {
        for (const d of existing.documents) {
          await db.updateDocument(DATABASE_ID, COL.LIVE_SETTINGS, d.$id, { status: 'REVOKED' }).catch(() => {});
        }
        await createAuditEntry({
          action: 'LIVE_BYPASS_REMOVE',
          details: `${adminName} removed Go LIVE follower bypass from @${resolvedUsername || resolvedId}.`,
          performedBy: admin.profileDoc.username || adminId,
          performedByName: adminName,
          performedById: adminId,
        });
        return NextResponse.json({ ok: true, removed: true });
      }
    }

    if (action === 'terminate_live') {
      const liveId = String(body.liveId || '').trim();
      const reason = String(body.reason || 'Terminated by ViMore Moderation').trim();
      if (!liveId) return NextResponse.json({ error: 'liveId required' }, { status: 400 });

      const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
      if (!liveDoc) return NextResponse.json({ error: 'LIVE not found' }, { status: 404 });

      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        status: 'TERMINATED',
        viewer_count: 0,
        ended_at: new Date().toISOString(),
        terminated_by: adminName,
        ...(liveDoc.pk_status === 'ACTIVE' ? { pk_status: 'ENDED' } : {}),
      });

      const guests = await db.listDocuments(DATABASE_ID, COL.LIVE_GUESTS, [
        Query.equal('live_id', liveId),
        Query.equal('status', 'ACTIVE'),
        Query.limit(10),
      ]).catch(() => ({ documents: [] }));
      for (const g of guests.documents) {
        await db.updateDocument(DATABASE_ID, COL.LIVE_GUESTS, g.$id, { status: 'LEFT' }).catch(() => {});
      }

      await safeNotify({
        user_id: liveDoc.host_id,
        from_user_id: adminId,
        from_user_name: adminName,
        type: 'WARNING',
        title: 'LIVE Stream Terminated',
        content: `Your LIVE "${liveDoc.title}" was ended by moderation: ${reason}`,
        action_href: '/notifications',
      });

      await createAuditEntry({
        action: 'LIVE_TERMINATED',
        details: `${adminName} terminated LIVE by @${liveDoc.host_username} (${reason}).`,
        performedBy: admin.profileDoc.username || adminId,
        performedByName: adminName,
        performedById: adminId,
      });

      return NextResponse.json({ ok: true });
    }

    if (action === 'ban_user' || action === 'unban_user') {
      const targetUserId = String(body.targetUserId || '').trim();
      const targetUsername = String(body.targetUsername || '').trim().replace(/^@/, '');
      const reason = String(body.reason || 'Violation of LIVE guidelines').trim();

      let resolvedId = targetUserId;
      let resolvedUsername = targetUsername;
      if (!resolvedId && resolvedUsername) {
        const uRes = await db.listDocuments(DATABASE_ID, COL.USERS, [
          Query.equal('username', resolvedUsername),
          Query.limit(1),
        ]);
        if (uRes.documents[0]) {
          resolvedId = uRes.documents[0].$id;
          resolvedUsername = uRes.documents[0].username;
        }
      }
      if (!resolvedId) {
        return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
      }

      if (action === 'ban_user') {
        const existing = await db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
          Query.equal('doc_type', 'BAN'),
          Query.equal('target_user_id', resolvedId),
          Query.equal('status', 'ACTIVE'),
          Query.limit(1),
        ]);
        if (!existing.documents[0]) {
          await db.createDocument(DATABASE_ID, COL.LIVE_SETTINGS, ID.unique(), {
            doc_type: 'BAN',
            testing_enabled: false,
            target_user_id: resolvedId,
            target_username: resolvedUsername,
            reason,
            status: 'ACTIVE',
            created_by: adminName,
            created_at: new Date().toISOString(),
          });
        }
        // Terminate any currently active LIVE by that user
        const activeLives = await db.listDocuments(DATABASE_ID, COL.LIVES, [
          Query.equal('host_id', resolvedId),
          Query.equal('status', 'LIVE'),
          Query.limit(5),
        ]).catch(() => ({ documents: [] }));
        for (const l of activeLives.documents) {
          await db.updateDocument(DATABASE_ID, COL.LIVES, l.$id, {
            status: 'TERMINATED',
            viewer_count: 0,
            ended_at: new Date().toISOString(),
            terminated_by: adminName,
          }).catch(() => {});
        }
        await createAuditEntry({
          action: 'LIVE_USER_BANNED',
          details: `${adminName} banned @${resolvedUsername || resolvedId} from LIVE (${reason}).`,
          performedBy: admin.profileDoc.username || adminId,
          performedByName: adminName,
          performedById: adminId,
        });
        return NextResponse.json({ ok: true });
      } else {
        const existing = await db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
          Query.equal('doc_type', 'BAN'),
          Query.equal('target_user_id', resolvedId),
          Query.equal('status', 'ACTIVE'),
          Query.limit(5),
        ]);
        for (const d of existing.documents) {
          await db.updateDocument(DATABASE_ID, COL.LIVE_SETTINGS, d.$id, { status: 'REVOKED' }).catch(() => {});
        }
        await createAuditEntry({
          action: 'LIVE_USER_UNBANNED',
          details: `${adminName} lifted LIVE ban for @${resolvedUsername || resolvedId}.`,
          performedBy: admin.profileDoc.username || adminId,
          performedByName: adminName,
          performedById: adminId,
        });
        return NextResponse.json({ ok: true });
      }
    }

    if (action === 'resolve_report') {
      const reportId = String(body.reportId || '').trim();
      if (!reportId) return NextResponse.json({ error: 'reportId required' }, { status: 400 });
      await db.updateDocument(DATABASE_ID, COL.LIVE_SETTINGS, reportId, { status: 'RESOLVED' });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Invalid admin live action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Admin live operation failed' }, { status: 500 });
  }
}
