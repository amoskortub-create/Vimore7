import { NextRequest, NextResponse } from 'next/server';
import { getAdminDatabases } from '@/lib/appwrite-server';
import { getAuthenticatedProfile, getClientIp } from '@/lib/server-helpers';
import {
  buildValidatedServerOrder,
  callWinAggregatorCollection,
  createPaymentTransaction,
  creditPaymentOnce,
  isWinEnabled,
  sanitizeGatewayMessage,
  updatePaymentTransaction,
} from '@/lib/vimore-pay';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  // WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
  if (!isWinEnabled()) {
    return NextResponse.json(
      { ok: false, disabled: true, error: 'WinAggregator gateway is disabled until approved.' },
      { status: 503 }
    );
  }

  const session = await getAuthenticatedProfile(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Please sign in to buy Credits.' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: 'Invalid payment request.' }, { status: 400 });
  }

  let order;
  try {
    order = buildValidatedServerOrder({
      packageId: String(body.packageId || ''),
      currency: String(body.currency || 'USD'),
      msisdn: String(body.msisdn || ''),
      previousExternalId: typeof body.previousExternalId === 'string' ? body.previousExternalId : undefined,
      retryAttempt: typeof body.retryAttempt === 'number' ? body.retryAttempt : undefined,
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Invalid payment parameters.' }, { status: 400 });
  }

  const db = getAdminDatabases();
  const nowIso = new Date().toISOString();
  const userId = session.authUser.$id;
  const username = String(session.profileDoc?.username || session.authUser.name || 'user');
  const ip = getClientIp(req);

  const tx = await createPaymentTransaction(db, {
    userId,
    username,
    packageId: order.pkg.id,
    packageName: `${order.pkg.credits} C — ${order.pkg.label}`,
    credits: order.pkg.credits,
    amountPaid: order.amountPaid,
    netReceived: order.netReceived,
    currency: order.currency,
    exchangeRate: order.exchangeRate,
    rateSignature: order.rateSignature,
    externalID: order.externalID,
    referenceId: '',
    msisdn: order.msisdn,
    status: 'PENDING',
    deliveryId: '',
    credited: false,
    failureReason: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  try {
    const gatewayRes = await callWinAggregatorCollection({
      amount: order.formattedAmount,
      currency: order.currency,
      externalID: order.externalID,
      msisdn: order.msisdn,
      rateSignature: order.rateSignature || undefined,
    });

    if (gatewayRes.status === 'SUCCESS') {
      const creditResult = await creditPaymentOnce(db, tx, {
        referenceId: gatewayRes.referenceId,
        source: '/api/vimore/pay',
        ip,
      });
      return NextResponse.json({
        ok: true,
        status: 'SUCCESS',
        externalID: order.externalID,
        referenceId: gatewayRes.referenceId,
        amountPaid: order.amountPaid,
        netReceived: order.netReceived,
        currency: order.currency,
        credits: order.pkg.credits,
        creditsAdded: creditResult.creditsAdded,
        newBalance: creditResult.newBalance,
        alreadyCredited: creditResult.alreadyCredited,
        exchangeRate: order.exchangeRate,
      });
    }

    if (gatewayRes.status === 'PENDING') {
      if (gatewayRes.referenceId) {
        await updatePaymentTransaction(db, tx.$id, {
          referenceId: gatewayRes.referenceId,
        });
      }
      return NextResponse.json(
        {
          ok: true,
          status: 'PENDING',
          externalID: order.externalID,
          referenceId: gatewayRes.referenceId,
          amountPaid: order.amountPaid,
          netReceived: order.netReceived,
          currency: order.currency,
          credits: order.pkg.credits,
          exchangeRate: order.exchangeRate,
          message: gatewayRes.message || 'Check your phone — enter your MTN MoMo PIN.',
        },
        { status: 202 }
      );
    }

    const reason = sanitizeGatewayMessage(gatewayRes.message || 'Payment failed or was declined.');
    await updatePaymentTransaction(db, tx.$id, {
      status: 'FAILED',
      referenceId: gatewayRes.referenceId || '',
      failureReason: reason,
    });

    return NextResponse.json(
      {
        ok: false,
        status: 'FAILED',
        externalID: order.externalID,
        referenceId: gatewayRes.referenceId,
        error: 'Payment failed / timed out. No money was taken. Try again.',
        gatewayMessage: reason,
      },
      { status: 402 }
    );
  } catch (err: any) {
    const safeReason = sanitizeGatewayMessage(err?.message || 'Payment gateway timeout.');
    await updatePaymentTransaction(db, tx.$id, {
      status: 'FAILED',
      failureReason: safeReason,
    });

    return NextResponse.json(
      {
        ok: false,
        status: 'FAILED',
        externalID: order.externalID,
        error: 'Payment failed / timed out. No money was taken. Try again.',
        gatewayMessage: safeReason,
      },
      { status: 502 }
    );
  }
}
