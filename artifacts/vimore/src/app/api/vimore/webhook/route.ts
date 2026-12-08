import { NextRequest, NextResponse } from 'next/server';
import { getAdminDatabases } from '@/lib/appwrite-server';
import { getClientIp } from '@/lib/server-helpers';
import {
  creditPaymentOnce,
  extractWinAggregatorFields,
  findPaymentTransaction,
  isWinEnabled,
  normalizeGatewayStatus,
  sanitizeGatewayMessage,
  updatePaymentTransaction,
  verifyWinAggregatorWebhookSignature,
} from '@/lib/vimore-pay';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  // WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
  if (!isWinEnabled()) {
    return NextResponse.json(
      { ok: false, disabled: true, error: 'WinAggregator webhook is disabled until approved.' },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const timestampHeader = req.headers.get('x-winlib-timestamp');
  const signatureHeader = req.headers.get('x-winlib-signature');
  const deliveryId = (req.headers.get('x-winlib-delivery') || '').trim();

  const verification = verifyWinAggregatorWebhookSignature({
    timestampHeader,
    signatureHeader,
    rawBody,
  });

  if (!verification.valid) {
    return NextResponse.json(
      { ok: false, error: verification.reason || 'Invalid webhook signature.' },
      { status: 401 }
    );
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, error: 'Malformed JSON payload.' }, { status: 400 });
  }

  const { statusRaw, referenceId, externalID, message, event } = extractWinAggregatorFields(payload);
  if (!externalID && !referenceId) {
    return NextResponse.json({ ok: false, error: 'Missing transaction reference.' }, { status: 400 });
  }

  const db = getAdminDatabases();
  const tx = await findPaymentTransaction(db, { externalID, referenceId });
  if (!tx) {
    return NextResponse.json({ ok: false, error: 'Unknown transaction.' }, { status: 404 });
  }

  const normalized =
    event === 'payment.successful'
      ? 'SUCCESS'
      : event === 'payment.failed'
      ? 'FAILED'
      : normalizeGatewayStatus(statusRaw);

  if (normalized === 'SUCCESS') {
    const ip = getClientIp(req);
    const result = await creditPaymentOnce(db, tx, {
      referenceId: referenceId || tx.referenceId,
      deliveryId,
      source: '/api/vimore/webhook',
      ip,
    });
    return NextResponse.json({
      ok: true,
      status: 'SUCCESS',
      externalID: tx.externalID,
      alreadyCredited: result.alreadyCredited,
    });
  }

  if (normalized === 'FAILED') {
    if (!tx.credited && tx.status !== 'SUCCESS') {
      await updatePaymentTransaction(db, tx.$id, {
        status: 'FAILED',
        referenceId: referenceId || tx.referenceId,
        deliveryId: deliveryId || tx.deliveryId,
        failureReason: sanitizeGatewayMessage(message || 'Payment failed or cancelled by customer.'),
      });
    }
    return NextResponse.json({
      ok: true,
      status: 'FAILED',
      externalID: tx.externalID,
    });
  }

  return NextResponse.json({
    ok: true,
    status: 'PENDING',
    externalID: tx.externalID,
  });
}
