import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import {
  ADMIN_ROLES,
  getAuthenticatedProfile,
  timingSafeCompareSecrets,
  type AdminRole,
} from '@/lib/server-helpers';

const MKT_CLUSTER_RX = /^mkt_([a-zA-Z0-9-]+)_([a-zA-Z0-9_-]{1,100})$/;

function parseCluster(clusterId: string): { sellerId: string; buyerId: string } | null {
  const m = clusterId.match(MKT_CLUSTER_RX);
  if (!m) return null;
  return { sellerId: m[1], buyerId: m[2] };
}

export async function GET(req: NextRequest) {
  try {
    const clusterId = (req.nextUrl.searchParams.get('clusterId') || '').trim();
    const parsed = parseCluster(clusterId);
    if (!parsed) {
      return NextResponse.json({ error: 'Valid marketplace clusterId required' }, { status: 400 });
    }

    const session = await getAuthenticatedProfile(req);
    if (session) {
      const role = String(session.profileDoc?.role || 'USER').toUpperCase() as AdminRole;
      const isAdmin = ADMIN_ROLES.includes(role);
      const uid = session.authUser.$id;
      const guestToken = (req.headers.get('x-mkt-guest-id') || '').trim();
      const guestMatch =
        parsed.buyerId.startsWith('guest_') &&
        Boolean(guestToken) &&
        timingSafeCompareSecrets(guestToken, parsed.buyerId);
      if (uid !== parsed.sellerId && uid !== parsed.buyerId && !isAdmin && !guestMatch) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    } else {
      const guestToken = (req.headers.get('x-mkt-guest-id') || '').trim();
      const guestMatch =
        parsed.buyerId.startsWith('guest_') &&
        Boolean(guestToken) &&
        timingSafeCompareSecrets(guestToken, parsed.buyerId);
      if (!guestMatch) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
    }

    const db = getAdminDatabases();
    const res = await db.listDocuments(DATABASE_ID, COL.MESSAGES, [
      Query.equal('cluster_id', clusterId),
      Query.orderAsc('$createdAt'),
      Query.limit(200),
    ]);

    return NextResponse.json({ messages: res.documents });
  } catch (err: any) {
    return NextResponse.json({ messages: [], error: err?.message });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const clusterId = (req.nextUrl.searchParams.get('clusterId') || '').trim();
    const parsed = parseCluster(clusterId);
    if (!parsed) {
      return NextResponse.json({ error: 'Valid marketplace clusterId required' }, { status: 400 });
    }

    const session = await getAuthenticatedProfile(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const role = String(session.profileDoc?.role || 'USER').toUpperCase() as AdminRole;
    const isAdmin = ADMIN_ROLES.includes(role);
    const uid = session.authUser.$id;
    if (uid !== parsed.sellerId && uid !== parsed.buyerId && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const db = getAdminDatabases();
    const res = await db.listDocuments(DATABASE_ID, COL.MESSAGES, [
      Query.equal('cluster_id', clusterId),
      Query.equal('is_read', false),
      Query.limit(100),
    ]);

    for (const msg of res.documents) {
      await db.updateDocument(DATABASE_ID, COL.MESSAGES, msg.$id, { is_read: true }).catch(() => {});
    }

    return NextResponse.json({ ok: true, updated: res.documents.length });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Mark read failed' }, { status: 500 });
  }
}
