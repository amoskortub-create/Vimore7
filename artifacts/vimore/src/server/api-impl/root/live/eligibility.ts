import { NextRequest, NextResponse } from 'next/server';
import { getAdminDatabases } from '@/lib/appwrite-server';
import { getAuthenticatedProfile } from '@/lib/server-helpers';
import { evaluateLiveEligibility } from '@/lib/live-server';

export async function GET(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const db = getAdminDatabases();
    const result = await evaluateLiveEligibility(db, session.authUser.$id, session.profileDoc);
    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Eligibility check failed' }, { status: 500 });
  }
}
