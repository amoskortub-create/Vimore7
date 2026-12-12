import { NextRequest, NextResponse } from 'next/server';
import { getAdminDatabases } from '@/lib/appwrite-server';
import {
  getUserLastPushAdShownAt,
  setUserLastPushAdShownAt,
} from '@/lib/ads-network-server';
import { getAuthenticatedProfile } from '@/lib/server-helpers';

export async function GET(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = getAdminDatabases();
    const lastPushAdShownAt = await getUserLastPushAdShownAt(db, session.authUser.$id);
    return NextResponse.json(
      { ok: true, lastPushAdShownAt },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch push ad timer state' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const rawTs = Number(body.lastPushAdShownAt ?? Date.now());
    const ts = Number.isFinite(rawTs) && rawTs > 0 ? Math.min(rawTs, Date.now() + 60_000) : Date.now();
    const lastAdId = String(body.lastAdId || '').trim().slice(0, 64);

    const db = getAdminDatabases();
    const savedTs = await setUserLastPushAdShownAt(db, session.authUser.$id, ts, lastAdId || undefined);

    return NextResponse.json({ ok: true, lastPushAdShownAt: savedTs });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to save push ad timer state' },
      { status: 500 }
    );
  }
}
