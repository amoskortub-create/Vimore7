import { NextRequest, NextResponse } from 'next/server';
import { BUCKET, COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases, getAdminStorage } from '@/lib/appwrite-server';
import {
  ensureAdsNetworkSchema,
  formatNetworkAdForDashboard,
  invalidateAdsNetworkCache,
  type NetworkAdDoc,
} from '@/lib/ads-network-server';
import { computeNetworkAdStatus } from '@/lib/ads-network-shared';
import { ADMIN_ROLES, getAuthenticatedProfile, type AdminRole } from '@/lib/server-helpers';

export async function PATCH(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const adId = String(body.adId || '').trim();
    const kind = body.kind === 'feed' ? 'feed' : 'network';
    const action = body.action === 'resume' ? 'resume' : body.action === 'pause' ? 'pause' : '';

    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(adId) || !action) {
      return NextResponse.json({ error: 'Valid adId and action are required.' }, { status: 400 });
    }

    const db = getAdminDatabases();
    if (kind === 'network') await ensureAdsNetworkSchema(db);

    const collectionId = kind === 'feed' ? COL.AD_CAMPAIGNS : COL.ADS_NETWORK;
    const doc = await db.getDocument(DATABASE_ID, collectionId, adId).catch(() => null);
    if (!doc) {
      return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });
    }

    const role = String(session.profileDoc.role || 'USER').toUpperCase() as AdminRole;
    const isAdmin = ADMIN_ROLES.includes(role);
    if (doc.user_id !== session.authUser.$id && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (kind === 'network' && action === 'resume') {
      if (computeNetworkAdStatus(doc as unknown as NetworkAdDoc) === 'Expired') {
        return NextResponse.json(
          { error: 'Expired campaigns cannot be resumed.' },
          { status: 400 }
        );
      }
    }

    const nextActive = action === 'resume';
    const updated = await db.updateDocument(DATABASE_ID, collectionId, adId, {
      is_active: nextActive,
      status: nextActive ? 'ACTIVE' : 'PAUSED',
    });

    if (kind === 'network') {
      invalidateAdsNetworkCache();
    }

    return NextResponse.json({
      ok: true,
      ad: kind === 'network' ? formatNetworkAdForDashboard(updated as unknown as NetworkAdDoc) : updated,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to update campaign' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const adId = String(body.adId || req.nextUrl.searchParams.get('adId') || '').trim();
    const kind =
      (body.kind || req.nextUrl.searchParams.get('kind')) === 'feed' ? 'feed' : 'network';

    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(adId)) {
      return NextResponse.json({ error: 'Valid adId is required.' }, { status: 400 });
    }

    const db = getAdminDatabases();
    if (kind === 'network') await ensureAdsNetworkSchema(db);

    const collectionId = kind === 'feed' ? COL.AD_CAMPAIGNS : COL.ADS_NETWORK;
    const doc = await db.getDocument(DATABASE_ID, collectionId, adId).catch(() => null);
    if (!doc) {
      return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });
    }

    const role = String(session.profileDoc.role || 'USER').toUpperCase() as AdminRole;
    const isAdmin = ADMIN_ROLES.includes(role);
    if (doc.user_id !== session.authUser.$id && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await db.deleteDocument(DATABASE_ID, collectionId, adId);

    const fileId = String((doc as any).image_id || (doc as any).media_id || '').trim();
    if (fileId) {
      const storage = getAdminStorage();
      await storage.deleteFile(BUCKET.POST_MEDIA, fileId).catch(() => {});
    }

    if (kind === 'network') {
      invalidateAdsNetworkCache();
    }

    return NextResponse.json({ ok: true, deletedId: adId });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to delete campaign' }, { status: 500 });
  }
}
