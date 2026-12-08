import { NextRequest, NextResponse } from 'next/server';
import { createAuditEntry, getClientIp, logSecurityEvent, requireAdminUser } from '@/lib/server-helpers';
import {
  callWinAggregatorWithdraw,
  generateExternalId,
  getUsdToLrdRate,
  getWinAggregatorConfig,
  isWinEnabled,
  sanitizeGatewayMessage,
} from '@/lib/vimore-pay';
import {
  maskMsisdn,
  UNVERIFIED_WITHDRAWAL_ALLOWANCE_USD,
  validateLiberiaMsisdn,
  type PaymentCurrency,
} from '@/lib/vimore-pricing';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const admin = await requireAdminUser(req, ['SUPER']);
  if (!admin) {
    return NextResponse.json({ error: 'Forbidden — Super Admin required.' }, { status: 403 });
  }

  // WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
  if (!isWinEnabled()) {
    return NextResponse.json(
      { ok: false, disabled: true, error: 'WinAggregator gateway is disabled until approved.' },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
  }

  const rawCurrency = String(body.currency || 'USD').trim().toUpperCase();
  const currency: PaymentCurrency =
    rawCurrency === 'USD' ? 'USD' : rawCurrency === 'LRD' || rawCurrency === 'LD' ? 'LRD' : (() => {
      return 'INVALID' as any;
    })();

  if ((currency as string) === 'INVALID') {
    return NextResponse.json({ ok: false, error: 'Currency must be USD or LRD.' }, { status: 400 });
  }

  const amountNum = Number(body.amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return NextResponse.json({ ok: false, error: 'Enter a valid withdrawal amount greater than 0.' }, { status: 400 });
  }

  const phoneCheck = validateLiberiaMsisdn(String(body.msisdn || ''));
  if (!phoneCheck.valid) {
    return NextResponse.json({ ok: false, error: phoneCheck.error }, { status: 400 });
  }

  const cfg = getWinAggregatorConfig();
  const rate = getUsdToLrdRate();
  const usdEquivalent = currency === 'USD' ? amountNum : amountNum / rate;

  if (!cfg.isVerified && usdEquivalent > UNVERIFIED_WITHDRAWAL_ALLOWANCE_USD) {
    return NextResponse.json(
      {
        ok: false,
        error: `Unverified account withdrawal allowance is $${UNVERIFIED_WITHDRAWAL_ALLOWANCE_USD} USD equivalent.`,
      },
      { status: 400 }
    );
  }

  const externalID = generateExternalId().replace(/^VIMORE-/, 'VIMORE-WD-').slice(0, 64);
  const formattedAmount = currency === 'USD' ? amountNum.toFixed(2) : String(Math.round(amountNum));
  const ip = getClientIp(req);

  try {
    const gatewayRes = await callWinAggregatorWithdraw({
      amount: formattedAmount,
      currency,
      msisdn: phoneCheck.normalized,
      externalID,
    });

    const { secret_string: _s, secretString: _ss, ...safeRes } =
      gatewayRes && typeof gatewayRes === 'object' ? gatewayRes : {};

    void Promise.allSettled([
      createAuditEntry({
        action: 'VIMORE_GATEWAY_WITHDRAW',
        details: `Super Admin withdrew ${formattedAmount} ${currency} to ${maskMsisdn(phoneCheck.normalized)} [${externalID}]`,
        performedBy: admin.profileDoc?.username || admin.authUser.$id,
        performedByName: admin.profileDoc?.name || 'Super Admin',
        performedById: admin.authUser.$id,
      }),
      logSecurityEvent({
        event_type: 'VIMORE_GATEWAY_WITHDRAW',
        severity: 'WARN',
        user_id: admin.authUser.$id,
        target_id: externalID,
        amount: formattedAmount,
        currency,
        result: 'success',
        endpoint: '/api/vimore/admin/withdraw',
        method: 'POST',
        ip_address: ip,
        details: `Gateway withdrawal ${formattedAmount} ${currency} to ${maskMsisdn(phoneCheck.normalized)}`,
      }),
    ]);

    return NextResponse.json({
      ok: true,
      externalID,
      amount: formattedAmount,
      currency,
      maskedMsisdn: maskMsisdn(phoneCheck.normalized),
      result: safeRes,
    });
  } catch (err: any) {
    const safeError = sanitizeGatewayMessage(err?.message || 'Withdrawal failed.');
    void logSecurityEvent({
      event_type: 'VIMORE_GATEWAY_WITHDRAW',
      severity: 'ERROR',
      user_id: admin.authUser.$id,
      target_id: externalID,
      amount: formattedAmount,
      currency,
      result: 'failure',
      endpoint: '/api/vimore/admin/withdraw',
      method: 'POST',
      ip_address: ip,
      details: safeError,
    });
    return NextResponse.json({ ok: false, error: safeError }, { status: 502 });
  }
}
