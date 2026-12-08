import { NextRequest, NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/server-helpers';
import { callWinAggregatorAccountBalance, getWinAggregatorConfig, isWinEnabled } from '@/lib/vimore-pay';
import { UNVERIFIED_COLLECTION_LIMIT_USD, UNVERIFIED_WITHDRAWAL_ALLOWANCE_USD } from '@/lib/vimore-pricing';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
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

  try {
    const cfg = getWinAggregatorConfig();
    const raw = await callWinAggregatorAccountBalance();
    const { secret_string: _s, secretString: _ss, ...safeBalance } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
    return NextResponse.json({
      ok: true,
      companyName: cfg.companyName,
      isVerified: cfg.isVerified,
      collectionLimitUsd: cfg.isVerified ? null : UNVERIFIED_COLLECTION_LIMIT_USD,
      withdrawalAllowanceUsd: cfg.isVerified ? null : UNVERIFIED_WITHDRAWAL_ALLOWANCE_USD,
      balance: safeBalance,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Could not retrieve gateway balance.' },
      { status: 502 }
    );
  }
}
