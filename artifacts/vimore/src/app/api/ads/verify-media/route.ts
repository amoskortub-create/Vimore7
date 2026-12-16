import { NextRequest, NextResponse } from 'next/server';
import { BUCKET } from '@/lib/appwrite';
import { getAdminStorage } from '@/lib/appwrite-server';
import { getPublicRequestOrigin, resolveCanonicalServerMediaUrl } from '@/lib/ads-network-server';
import { getAuthenticatedProfile, isValidFileId } from '@/lib/server-helpers';

const ALLOWED_AD_BUCKETS = new Set<string>([BUCKET.POST_MEDIA]);

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const bucketId = String(body.bucketId || BUCKET.POST_MEDIA).trim();
    const fileId = String(body.fileId || '').trim();
    const mediaType: 'image' | 'video' =
      String(body.mediaType || '').trim().toLowerCase() === 'video' ? 'video' : 'image';

    if (!ALLOWED_AD_BUCKETS.has(bucketId)) {
      return NextResponse.json({ error: 'Invalid ad media bucket.' }, { status: 400 });
    }
    if (!isValidFileId(fileId)) {
      return NextResponse.json({ error: 'Invalid uploaded file ID.' }, { status: 400 });
    }

    const storage = getAdminStorage();
    const fileMeta = await storage.getFile(bucketId, fileId).catch(() => null);
    if (!fileMeta || !Number(fileMeta.sizeOriginal)) {
      return NextResponse.json(
        { error: 'Uploaded file was not found in storage. Upload failed, please re-pick from Downloads.' },
        { status: 404 }
      );
    }

    const origin = getPublicRequestOrigin(req.headers, req.nextUrl.origin);
    const relativePath = `/api/file/${encodeURIComponent(bucketId)}/${encodeURIComponent(fileId)}`;
    const imageUrl = resolveCanonicalServerMediaUrl(relativePath, origin, mediaType);
    if (!imageUrl) {
      return NextResponse.json({ error: 'Failed to resolve server media URL.' }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      fileId,
      bucketId,
      imageUrl,
      sizeOriginal: fileMeta.sizeOriginal,
      mimeType: fileMeta.mimeType || '',
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to verify uploaded ad media.' },
      { status: 500 }
    );
  }
}
