import { NextRequest, NextResponse } from 'next/server';
import { COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { ensureAdsNetworkSchema, formatNetworkAdForDashboard, type NetworkAdDoc } from '@/lib/ads-network-server';
import { ADMIN_ROLES, getAuthenticatedProfile, type AdminRole } from '@/lib/server-helpers';

export async function GET(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const adId = String(req.nextUrl.searchParams.get('ad_id') || '').trim();
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(adId)) {
      return NextResponse.json({ error: 'Valid ad_id is required.' }, { status: 400 });
    }

    const db = getAdminDatabases();
    await ensureAdsNetworkSchema(db);

    const doc = (await db
      .getDocument(DATABASE_ID, COL.ADS_NETWORK, adId)
      .catch(() => null)) as NetworkAdDoc | null;

    if (!doc) {
      return NextResponse.json({ error: 'Ad not found.' }, { status: 404 });
    }

    const role = String(session.profileDoc.role || 'USER').toUpperCase() as AdminRole;
    const isAdmin = ADMIN_ROLES.includes(role);
    if (doc.user_id !== session.authUser.$id && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const formatted = formatNetworkAdForDashboard(doc);
    return NextResponse.json(
      {
        ok: true,
        ad_id: formatted.$id,
        ad_type: formatted.ad_type,
        title: formatted.title,
        status: formatted.status,
        days_left: formatted.days_left,
        total_views: formatted.views,
        total_clicks: formatted.clicks,
        views_by_app: formatted.views_by_app,
        clicks_by_app: formatted.clicks_by_app,
        ctr: formatted.ctr,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load ad stats' }, { status: 500 });
  }
}
