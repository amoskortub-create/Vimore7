import { NextRequest, NextResponse } from 'next/server';
import { BUCKET, COL, getAvatarUrl } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { isManualPaymentDocument, parseManualMessageMeta } from '@/lib/manual-payments';
import {
  createAuditEntry,
  getClientIp,
  logSecurityEvent,
  requireAdminUser,
  safeNotify,
} from '@/lib/server-helpers';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const admin = await requireAdminUser(req, ['SUPER']);
  if (!admin) {
    return NextResponse.json({ ok: false, error: 'Forbidden — Super Admin required.' }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const id = String(body?.id || '').trim();
  const reason = String(
    body?.reason || 'Screenshot unclear / payment not found. Try again.'
  )
    .trim()
    .slice(0, 1000);

  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(id)) {
    return NextResponse.json({ ok: false, error: 'Valid payment id is required.' }, { status: 400 });
  }

  try {
    const db = getAdminDatabases();
    const doc: any = await db.getDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, id).catch(() => null);
    if (!doc || !isManualPaymentDocument(doc)) {
      return NextResponse.json({ ok: false, error: 'Payment request not found.' }, { status: 404 });
    }

    const currentStatus = String(doc.status || '').toUpperCase();
    if (currentStatus !== 'PENDING') {
      return NextResponse.json({
        ok: true,
        alreadyProcessed: true,
        status: currentStatus,
      });
    }

    const adminUsername = String(admin.profileDoc.username || admin.authUser.$id).slice(0, 64);
    const adminName = String(
      admin.profileDoc.name || admin.profileDoc.display_name || adminUsername
    ).slice(0, 128);
    const nowIso = new Date().toISOString();

    await db.updateDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, id, {
      status: 'REJECTED',
      rejection_reason: reason,
      reviewed_by: adminUsername,
      reviewed_by_id: admin.authUser.$id,
      reviewed_by_name: adminName,
      reviewed_at: nowIso,
    });

    const meta = parseManualMessageMeta(doc.message);
    const ip = getClientIp(req);

    const notifyText =
      reason === 'Screenshot unclear / payment not found. Try again.'
        ? 'Payment Rejected. Screenshot unclear / payment not found. Try again.'
        : `Payment Rejected. ${reason}`;

    void Promise.allSettled([
      doc.user_id
        ? safeNotify({
            user_id: doc.user_id,
            from_user_id: admin.authUser.$id,
            from_user_name: adminName,
            type: 'SYSTEM',
            title: 'Payment Rejected',
            content: notifyText,
            action_href: '/currency',
          })
        : Promise.resolve(),
      logSecurityEvent({
        event_type: 'MANUAL_PAYMENT_REJECTED',
        severity: 'WARN',
        user_id: doc.user_id || '',
        actor_id: admin.authUser.$id,
        actor_role: admin.role,
        target_id: id,
        amount: Number(doc.amount || 0),
        currency: String(doc.currency || 'USD'),
        result: 'success',
        endpoint: '/api/payment/reject',
        method: 'POST',
        ip_address: ip,
        details: `${adminName} (@${adminUsername}) rejected manual ${meta.network} payment ${doc.code || id} for @${doc.username || doc.user_id}: ${reason}`,
      }),
      createAuditEntry({
        action: 'MANUAL_PAYMENT_REJECTED',
        details: `Rejected manual ${meta.network} payment ${doc.code || id} for @${doc.username || doc.user_id} (${doc.amount} ${doc.currency}): ${reason}`,
        performedBy: adminUsername,
        performedByName: adminName,
        performedById: admin.authUser.$id,
        performedByAvatar: admin.profileDoc.avatar_id
          ? getAvatarUrl(BUCKET.AVATARS, admin.profileDoc.avatar_id)
          : '',
      }),
    ]);

    return NextResponse.json({
      ok: true,
      status: 'REJECTED',
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to reject payment.' },
      { status: 500 }
    );
  }
}
