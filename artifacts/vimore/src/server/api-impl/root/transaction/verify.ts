import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { CREDIT_PRICES } from '@/lib/credit-pricing';
import { roundCredits } from '@/lib/transaction-fee';
import { getAuthenticatedProfile, getUserBalance, safeNotify } from '@/lib/server-helpers';
import { isUserActivelyVerified } from '@/lib/verification';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (isUserActivelyVerified(session.profileDoc)) {
      const existingExpiry = session.profileDoc.verification_expiry
        ? new Date(session.profileDoc.verification_expiry).getTime()
        : undefined;
      return NextResponse.json({
        ok: true,
        alreadyVerified: true,
        status: 'ACTIVE',
        verificationExpiry: existingExpiry,
        verifiedUntil: session.profileDoc.verification_expiry || null,
      });
    }

    const body = await req.json().catch(() => ({}));
    const currency = String(body.currency || 'DIAMOND').toUpperCase() === 'STAR' ? 'STAR' : 'DIAMOND';
    const isRenewal = Boolean(session.profileDoc.has_ever_been_verified);
    const cost = currency === 'STAR'
      ? (isRenewal ? 20000 : 25000)
      : CREDIT_PRICES.verification;

    const db = getAdminDatabases();
    const nowMs = Date.now();
    const verifiedUntilMs = nowMs + THIRTY_DAYS_MS;
    const nowIso = new Date(nowMs).toISOString();
    const verifiedUntilIso = new Date(verifiedUntilMs).toISOString();

    const prevIsVerified = Boolean(session.profileDoc.is_verified);
    const prevHasEverBeenVerified = Boolean(session.profileDoc.has_ever_been_verified);
    const prevVerificationExpiry = session.profileDoc.verification_expiry ?? null;

    let previousBalance = 0;
    let newBalance = 0;
    let userUpdatePayload: Record<string, any>;
    let userRollbackPayload: Record<string, any>;

    if (currency === 'STAR') {
      previousBalance = Number(session.profileDoc.star_balance || 0);
      if (previousBalance < cost) {
        return NextResponse.json(
          { error: `Insufficient Star balance (${cost.toLocaleString()} Stars required)` },
          { status: 400 }
        );
      }
      newBalance = previousBalance - cost;
      userUpdatePayload = {
        star_balance: newBalance,
        is_verified: true,
        has_ever_been_verified: true,
        verification_expiry: verifiedUntilIso,
      };
      userRollbackPayload = {
        star_balance: previousBalance,
        is_verified: prevIsVerified,
        has_ever_been_verified: prevHasEverBeenVerified,
        verification_expiry: prevVerificationExpiry,
      };
    } else {
      previousBalance = getUserBalance(session.profileDoc);
      if (previousBalance < cost) {
        return NextResponse.json(
          { error: `Insufficient Credit balance (${cost} Credits required)` },
          { status: 400 }
        );
      }
      newBalance = roundCredits(previousBalance - cost);
      userUpdatePayload = {
        diamond_balance: newBalance,
        credit_balance: newBalance,
        is_verified: true,
        has_ever_been_verified: true,
        verification_expiry: verifiedUntilIso,
      };
      userRollbackPayload = {
        diamond_balance: session.profileDoc.diamond_balance ?? previousBalance,
        credit_balance: session.profileDoc.credit_balance ?? previousBalance,
        is_verified: prevIsVerified,
        has_ever_been_verified: prevHasEverBeenVerified,
        verification_expiry: prevVerificationExpiry,
      };
    }

    await db.updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, userUpdatePayload);

    try {
      await db.createDocument(DATABASE_ID, COL.VERIFICATION_PURCHASES, ID.unique(), {
        userId: session.authUser.$id,
        amount: cost,
        method: currency === 'STAR' ? 'Stars' : 'Credits',
        createdAt: nowIso,
        verifiedUntil: verifiedUntilIso,
      });
    } catch {
      await db
        .updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, userRollbackPayload)
        .catch(() => {});
      return NextResponse.json({ error: 'Payment failed' }, { status: 500 });
    }

    // Best-effort secondary audit log & notification (do not fail confirmed purchase)
    await db
      .createDocument(DATABASE_ID, COL.VERIFICATION_RECORDS, ID.unique(), {
        user_id: session.authUser.$id,
        username: String(session.profileDoc.username || ''),
        name: String(session.profileDoc.name || ''),
        currency,
        amount: cost,
        cost,
        status: 'APPROVED',
        submitted_at: nowIso,
        reviewed_at: nowIso,
        verified_until: verifiedUntilIso,
      })
      .catch(() => {});

    await safeNotify({
      user_id: session.authUser.$id,
      type: 'SYSTEM',
      title: 'Verification Badge Activated',
      content: 'Your verification badge is now live for 30 days.',
      action_href: '/profile',
    });

    return NextResponse.json({
      ok: true,
      status: 'ACTIVE',
      newBalance,
      verifiedUntil: verifiedUntilIso,
      verificationExpiry: verifiedUntilMs,
    });
  } catch {
    return NextResponse.json({ error: 'Payment failed' }, { status: 500 });
  }
}

