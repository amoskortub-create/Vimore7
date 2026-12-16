import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { BUCKET, COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases, getAdminStorage } from '@/lib/appwrite-server';
import {
  ensureAdsNetworkSchema,
  formatNetworkAdForDashboard,
  getPublicRequestOrigin,
  invalidateAdsNetworkCache,
  resolveCanonicalServerMediaUrl,
  type NetworkAdDoc,
} from '@/lib/ads-network-server';
import {
  computeNetworkAdStatus,
  isLocalDeviceUri,
  isValidServerAdMediaUrl,
} from '@/lib/ads-network-shared';
import {
  ADMIN_ROLES,
  getAuthenticatedProfile,
  isValidFileId,
  type AdminRole,
} from '@/lib/server-helpers';

export async function PATCH(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const adId = String(body.adId || '').trim();
    const kind = body.kind === 'feed' ? 'feed' : 'network';
    const action =
      body.action === 'resume'
        ? 'resume'
        : body.action === 'pause'
        ? 'pause'
        : body.action === 'reupload_image'
        ? 'reupload_image'
        : '';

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

    if (action === 'reupload_image') {
      const rawUrl = String(body.imageUrl || body.mediaUrl || '').trim();
      const fileId = String(body.imageId || body.mediaId || '').trim();
      const mediaType: 'image' | 'video' =
        String(body.mediaType || '').trim().toLowerCase() === 'video' ? 'video' : 'image';

      if (isLocalDeviceUri(rawUrl)) {
        return NextResponse.json(
          { error: 'Local device URIs (file://, content://, blob:) are not allowed.' },
          { status: 400 }
        );
      }
      if (!rawUrl || !isValidServerAdMediaUrl(rawUrl) || !isValidFileId(fileId)) {
        return NextResponse.json(
          { error: 'Valid uploaded server imageUrl and fileId are required.' },
          { status: 400 }
        );
      }

      const publicOrigin = getPublicRequestOrigin(req.headers, req.nextUrl.origin);
      const serverUrl = resolveCanonicalServerMediaUrl(rawUrl, publicOrigin, mediaType);
      if (!serverUrl) {
        return NextResponse.json({ error: 'Invalid server media URL.' }, { status: 400 });
      }

      if (kind === 'network') {
        const oldImageId = String((doc as any).image_id || '').trim();
        const updated = await db.updateDocument(DATABASE_ID, COL.ADS_NETWORK, adId, {
          image_url: serverUrl,
          image_id: fileId,
        });

        // Also keep linked Feed campaign(s) in sync (e.g. AudioWave / CloudMTL Pop-up Bundle + Feed)
        const feedRes = await db
          .listDocuments(DATABASE_ID, COL.AD_CAMPAIGNS, [
            Query.equal('user_id', String((doc as any).user_id || '')),
            Query.limit(50),
          ])
          .catch(() => ({ documents: [] as any[] }));

        const matchingFeedDocs = feedRes.documents.filter((f: any) => {
          if (oldImageId && f.media_id === oldImageId) return true;
          return (
            String((doc as any).ad_type || '') === 'popup_api' &&
            String(f.title || f.business_name || '').trim().toLowerCase() ===
              String((doc as any).title || '').trim().toLowerCase()
          );
        });

        for (const f of matchingFeedDocs) {
          await db
            .updateDocument(DATABASE_ID, COL.AD_CAMPAIGNS, f.$id, {
              media_url: serverUrl,
              media_id: fileId,
              type: mediaType,
            })
            .catch(() => {});
        }

        invalidateAdsNetworkCache();
        return NextResponse.json({
          ok: true,
          imageUrl: serverUrl,
          syncedCount: matchingFeedDocs.length,
          ad: formatNetworkAdForDashboard(updated as unknown as NetworkAdDoc),
        });
      } else {
        const oldMediaId = String((doc as any).media_id || '').trim();
        const updated = await db.updateDocument(DATABASE_ID, COL.AD_CAMPAIGNS, adId, {
          media_url: serverUrl,
          media_id: fileId,
          type: mediaType,
        });

        await ensureAdsNetworkSchema(db);
        const netRes = await db
          .listDocuments(DATABASE_ID, COL.ADS_NETWORK, [
            Query.equal('user_id', String((doc as any).user_id || '')),
            Query.limit(50),
          ])
          .catch(() => ({ documents: [] as any[] }));

        const matchingPopupDocs = netRes.documents.filter((n: any) => {
          if (oldMediaId && n.image_id === oldMediaId) return true;
          return (
            String(n.ad_type || '') === 'popup_api' &&
            String(n.title || '').trim().toLowerCase() ===
              String((doc as any).title || (doc as any).business_name || '').trim().toLowerCase()
          );
        });

        for (const n of matchingPopupDocs) {
          await db
            .updateDocument(DATABASE_ID, COL.ADS_NETWORK, n.$id, {
              image_url: serverUrl,
              image_id: fileId,
            })
            .catch(() => {});
        }

        invalidateAdsNetworkCache();
        return NextResponse.json({
          ok: true,
          imageUrl: serverUrl,
          syncedCount: matchingPopupDocs.length,
          ad: updated,
        });
      }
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
