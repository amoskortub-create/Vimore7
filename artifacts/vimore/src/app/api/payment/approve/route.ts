import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { BUCKET, COL, getAvatarUrl } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { isManualPaymentDocument, parseManualMessageMeta } from '@/lib/manual-payments';
import {
  createAuditEntry,
  getClientIp,
  getUserBalance,
  logSecurityEvent,
  requireAdminUser,
  safeNotify,
} from '@/lib/server-helpers';
import { roundCredits } from '@/lib/transaction-fee';
import { getManualPackageById } from '@/lib/vimore-pricing';

export const dynamic = 'force-dynamic';

const inFlightManualApprovals = new Map<string, Promise<NextResponse>>();

function manualLockId(paymentId: string): string {
  const hash = crypto.createHash('sha256').update(`manual_approve:${paymentId}`).digest('hex');
  return `map_${hash.slice(0, 28)}`;
}

export async function POST(req: NextRequest) {
  const admin = await requireAdminUser(req, ['SUPER']);
  if (!admin) {
    return NextResponse.json({ ok: false, error: 'Forbidden — Super Admin required.' }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const id = String(body?.id || '').trim();
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(id)) {
    return NextResponse.json({ ok: false, error: 'Valid payment id is required.' }, { status: 400 });
  }

  const existingFlight = inFlightManualApprovals.get(id);
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async (): Promise<NextResponse> => {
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

      // Distributed lock on Appwrite unique document ID prevents concurrent double-approval
      try {
        await db.createDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, manualLockId(id), {
          user_id: String(doc.user_id || admin.authUser.$id),
          status: 'CREDIT_LOCK',
          code: `MAP-${id}`.slice(0, 64),
          coin_amount: Number(doc.coin_amount || 0),
          amount: Number(doc.amount || 0),
          currency: String(doc.currency || 'USD').slice(0, 16),
        });
      } catch (e: any) {
        if (e?.code === 409) {
          return NextResponse.json({
            ok: true,
            alreadyProcessed: true,
            status: 'APPROVED',
          });
        }
        throw e;
      }

      const meta = parseManualMessageMeta(doc.message);
      const pkgFallback = meta.packageId ? getManualPackageById(meta.packageId) : undefined;
      const creditsToAdd = Math.max(
        0,
        Math.round(Number(doc.coin_amount || pkgFallback?.credits || 0))
      );

      if (!doc.user_id || creditsToAdd <= 0) {
        return NextResponse.json(
          { ok: false, error: 'Payment record is missing user or credit amount.' },
          { status: 400 }
        );
      }

      const targetUser: any = await db.getDocument(DATABASE_ID, COL.USERS, doc.user_id);
      const currentBalance = getUserBalance(targetUser);
      const newBalance = roundCredits(currentBalance + creditsToAdd);

      await db.updateDocument(DATABASE_ID, COL.USERS, doc.user_id, {
        diamond_balance: newBalance,
        credit_balance: newBalance,
      });

      const adminUsername = String(admin.profileDoc.username || admin.authUser.$id).slice(0, 64);
      const adminName = String(
        admin.profileDoc.name || admin.profileDoc.display_name || adminUsername
      ).slice(0, 128);
      const nowIso = new Date().toISOString();

      await db.updateDocument(DATABASE_ID, COL.PAYMENT_REQUESTS, id, {
        status: 'APPROVED',
        reviewed_by: adminUsername,
        reviewed_by_id: admin.authUser.$id,
        reviewed_by_name: adminName,
        reviewed_at: nowIso,
      });

      const ip = getClientIp(req);
      void Promise.allSettled([
        safeNotify({
          user_id: doc.user_id,
          from_user_id: admin.authUser.$id,
          from_user_name: adminName,
          type: 'SYSTEM',
          title: 'Payment Approved',
          content: `Payment Approved! +${creditsToAdd.toLocaleString()} Credits added.`,
          action_href: '/currency',
        }),
        logSecurityEvent({
          event_type: 'MANUAL_PAYMENT_APPROVED',
          severity: 'INFO',
          user_id: doc.user_id,
          actor_id: admin.authUser.$id,
          actor_role: admin.role,
          target_id: id,
          amount: Number(doc.amount || 0),
          currency: String(doc.currency || 'USD'),
          result: 'success',
          endpoint: '/api/payment/approve',
          method: 'POST',
          ip_address: ip,
          details: `${adminName} (@${adminUsername}) approved manual ${meta.network} payment ${doc.code || id} for @${doc.username || doc.user_id} (+${creditsToAdd} C, new balance ${newBalance})`,
        }),
        createAuditEntry({
          action: 'MANUAL_PAYMENT_APPROVED',
          details: `Approved manual ${meta.network} payment ${doc.code || id} for @${doc.username || doc.user_id}: +${creditsToAdd} Credits (${doc.amount} ${doc.currency})`,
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
        status: 'APPROVED',
        creditsAdded: creditsToAdd,
        newBalance,
      });
    } catch (err: any) {
      return NextResponse.json(
        { ok: false, error: err?.message || 'Failed to approve payment.' },
        { status: 500 }
      );
    }
  })();

  inFlightManualApprovals.set(id, task);
  try {
    return await task;
  } finally {
    inFlightManualApprovals.delete(id);
  }
}
