import { NextRequest, NextResponse } from 'next/server';
import { COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { getAuthenticatedProfile, getClientIp } from '@/lib/server-helpers';
import {
  callWinAggregatorStatus,
  creditPaymentOnce,
  findPaymentTransaction,
  isWinEnabled,
  sanitizeGatewayMessage,
  updatePaymentTransaction,
} from '@/lib/vimore-pay';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  // WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
  if (!isWinEnabled()) {
    return NextResponse.json(
      { ok: false, disabled: true, error: 'WinAggregator gateway is disabled until approved.' },
      { status: 503 }
    );
  }

  const session = await getAuthenticatedProfile(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const externalID = (
    req.nextUrl.searchParams.get('externalID') ||
    req.nextUrl.searchParams.get('externalId') ||
    ''
  ).trim();
  const referenceId = (
    req.nextUrl.searchParams.get('referenceId') ||
    req.nextUrl.searchParams.get('reference_id') ||
    ''
  ).trim();

  if (!externalID && !referenceId) {
    return NextResponse.json({ ok: false, error: 'Missing transaction identifier.' }, { status: 400 });
  }

  const db = getAdminDatabases();
  const tx = await findPaymentTransaction(db, { externalID, referenceId });
  if (!tx) {
    return NextResponse.json({ ok: false, error: 'Transaction not found.' }, { status: 404 });
  }

  if (tx.userId !== session.authUser.$id) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
  }

  if (tx.status === 'SUCCESS' && tx.credited) {
    const userDoc = await db.getDocument(DATABASE_ID, COL.USERS, tx.userId).catch(() => null);
    const newBalance = Number(userDoc?.diamond_balance ?? userDoc?.credit_balance ?? 0);
    return NextResponse.json({
      ok: true,
      status: 'SUCCESS',
      externalID: tx.externalID,
      referenceId: tx.referenceId,
      credits: tx.credits,
      creditsAdded: tx.credits,
      newBalance,
      amountPaid: tx.amountPaid,
      currency: tx.currency,
    });
  }

  if (tx.status === 'FAILED') {
    return NextResponse.json({
      ok: false,
      status: 'FAILED',
      externalID: tx.externalID,
      referenceId: tx.referenceId,
      error: 'Payment failed / timed out. No money was taken. Try again.',
      failureReason: tx.failureReason,
    });
  }

  const lookupRef = tx.referenceId || referenceId;
  if (!lookupRef) {
    return NextResponse.json({
      ok: true,
      status: 'PENDING',
      externalID: tx.externalID,
      referenceId: '',
      message: 'Waiting for your MTN MoMo PIN confirmation.',
    });
  }

  try {
    const gatewayStatus = await callWinAggregatorStatus(lookupRef);
    const ip = getClientIp(req);

    if (gatewayStatus.status === 'SUCCESS') {
      const creditResult = await creditPaymentOnce(db, tx, {
        referenceId: gatewayStatus.referenceId || lookupRef,
        source: '/api/vimore/pay/status',
        ip,
      });
      return NextResponse.json({
        ok: true,
        status: 'SUCCESS',
        externalID: tx.externalID,
        referenceId: gatewayStatus.referenceId || lookupRef,
        credits: tx.credits,
        creditsAdded: tx.credits,
        newBalance: creditResult.newBalance,
        alreadyCredited: creditResult.alreadyCredited,
        amountPaid: tx.amountPaid,
        currency: tx.currency,
      });
    }

    if (gatewayStatus.status === 'FAILED') {
      const reason = sanitizeGatewayMessage(gatewayStatus.message || 'Payment failed or expired.');
      await updatePaymentTransaction(db, tx.$id, {
        status: 'FAILED',
        referenceId: gatewayStatus.referenceId || lookupRef,
        failureReason: reason,
      });
      return NextResponse.json({
        ok: false,
        status: 'FAILED',
        externalID: tx.externalID,
        referenceId: gatewayStatus.referenceId || lookupRef,
        error: 'Payment failed / timed out. No money was taken. Try again.',
        failureReason: reason,
      });
    }

    const resolvedRef = gatewayStatus.referenceId || lookupRef;
    if (!tx.referenceId && resolvedRef) {
      await updatePaymentTransaction(db, tx.$id, {
        referenceId: resolvedRef,
      });
    }

    return NextResponse.json({
      ok: true,
      status: 'PENDING',
      externalID: tx.externalID,
      referenceId: resolvedRef,
      message: gatewayStatus.message || 'Check your phone — enter your MTN MoMo PIN.',
    });
  } catch {
    return NextResponse.json({
      ok: true,
      status: 'PENDING',
      externalID: tx.externalID,
      referenceId: lookupRef,
      message: 'Checking MTN MoMo confirmation status...',
    });
  }
}
