import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import {
  ensureAdsNetworkSchema,
  formatNetworkAdForDashboard,
  type NetworkAdDoc,
} from '@/lib/ads-network-server';
import { computeNetworkAdStatus } from '@/lib/ads-network-shared';
import { getAuthenticatedProfile, getUserBalance } from '@/lib/server-helpers';

export async function GET(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = getAdminDatabases();
    await ensureAdsNetworkSchema(db);

    const [networkRes, feedRes] = await Promise.all([
      db.listDocuments(DATABASE_ID, COL.ADS_NETWORK, [
        Query.equal('user_id', session.authUser.$id),
        Query.orderDesc('$createdAt'),
        Query.limit(100),
      ]),
      db
        .listDocuments(DATABASE_ID, COL.AD_CAMPAIGNS, [
          Query.equal('user_id', session.authUser.$id),
          Query.orderDesc('$createdAt'),
          Query.limit(50),
        ])
        .catch(() => ({ documents: [] as any[] })),
    ]);

    const networkDocs = networkRes.documents as unknown as NetworkAdDoc[];
    for (const doc of networkDocs) {
      if (computeNetworkAdStatus(doc) === 'Expired' && doc.is_active) {
        db.updateDocument(DATABASE_ID, COL.ADS_NETWORK, doc.$id, {
          status: 'EXPIRED',
          is_active: false,
        }).catch(() => {});
      }
    }

    return NextResponse.json(
      {
        ok: true,
        networkAds: networkDocs.map(formatNetworkAdForDashboard),
        feedAds: feedRes.documents,
        balance: getUserBalance(session.profileDoc),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load ads' }, { status: 500 });
  }
}
