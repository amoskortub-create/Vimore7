import { NextRequest, NextResponse } from 'next/server';
import { getAdminDatabases } from '@/lib/appwrite-server';
import { requireAdminUser } from '@/lib/server-helpers';
import { getWinAggregatorConfig, isWinEnabled, listVimorePaymentsForAdmin } from '@/lib/vimore-pay';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const admin = await requireAdminUser(req, ['SUPER']);
  if (!admin) {
    return NextResponse.json({ error: 'Forbidden — Super Admin required.' }, { status: 403 });
  }

  // WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
  if (!isWinEnabled()) {
    return NextResponse.json({
      ok: true,
      winEnabled: false,
      disabled: true,
      companyName: 'Media Tech Liberia',
      isConfigured: false,
      transactions: [],
      summary: null,
    });
  }

  try {
    const db = getAdminDatabases();
    const cfg = getWinAggregatorConfig();
    const data = await listVimorePaymentsForAdmin(db);
    return NextResponse.json({
      ok: true,
      winEnabled: true,
      companyName: cfg.companyName,
      isConfigured: cfg.isConfigured,
      ...data,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to load payment gateway logs.' },
      { status: 500 }
    );
  }
}
