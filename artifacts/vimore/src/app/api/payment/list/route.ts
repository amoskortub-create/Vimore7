import { NextRequest, NextResponse } from 'next/server';
import { getAdminDatabases } from '@/lib/appwrite-server';
import { listManualPaymentsForAdmin } from '@/lib/manual-payments';
import { requireAdminUser } from '@/lib/server-helpers';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const admin = await requireAdminUser(req, ['SUPER']);
  if (!admin) {
    return NextResponse.json({ ok: false, error: 'Forbidden — Super Admin required.' }, { status: 403 });
  }

  try {
    const db = getAdminDatabases();
    const data = await listManualPaymentsForAdmin(db);
    return NextResponse.json({
      ok: true,
      ...data,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to load manual payments.' },
      { status: 500 }
    );
  }
}
