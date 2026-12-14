import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { BUCKET, COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import {
  ADMIN_ROLES,
  APPWRITE_ENDPOINT,
  APPWRITE_PROJECT_ID,
  getAuthenticatedProfile,
  isValidFileId,
  type AdminRole,
} from '@/lib/server-helpers';

const ALLOWED_BUCKETS = new Set<string>(Object.values(BUCKET));

async function handleFileRequest(
  req: NextRequest,
  ctx: { params: Promise<{ bucket: string; fileId: string }> },
  isHead = false
) {
  const { bucket, fileId } = await ctx.params;

  if (!ALLOWED_BUCKETS.has(bucket)) {
    return NextResponse.json({ error: 'Bucket not found' }, { status: 404 });
  }

  if (!isValidFileId(fileId)) {
    return NextResponse.json({ error: 'Invalid file ID' }, { status: 400 });
  }

  const isPrivateReceiptBucket = bucket === BUCKET.PAYMENT_SCREENSHOTS;
  if (isPrivateReceiptBucket) {
    const session = await getAuthenticatedProfile(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const role = String(session.profileDoc?.role || 'USER').toUpperCase() as AdminRole;
    const isAdmin = ADMIN_ROLES.includes(role);
    if (!isAdmin) {
      const db = getAdminDatabases();
      const payRes = await db
        .listDocuments(DATABASE_ID, COL.PAYMENT_REQUESTS, [
          Query.equal('screenshot_id', fileId),
          Query.limit(1),
        ])
        .catch(() => ({ documents: [] as any[] }));
      const paymentDoc = payRes.documents[0];
      if (paymentDoc && paymentDoc.user_id !== session.authUser.$id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      if (!paymentDoc) {
        // Also check if attached to a withdrawal proof (which belongs to withdrawal user + admin)
        const wdRes = await db
          .listDocuments(DATABASE_ID, COL.WITHDRAWAL_REQUESTS, [
            Query.equal('proof_image_id', fileId),
            Query.limit(1),
          ])
          .catch(() => ({ documents: [] as any[] }));
        const wdDoc = wdRes.documents[0];
        if (wdDoc && wdDoc.user_id !== session.authUser.$id) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
      }
    }
  }

  const apiKey = process.env.APPWRITE_API_KEY || '';
  if (!apiKey) {
    return NextResponse.json({ error: 'Storage proxy not configured' }, { status: 500 });
  }

  const sp = new URLSearchParams(req.nextUrl.searchParams.toString());
  sp.delete('media_type');
  sp.delete('download');
  const hasPreview =
    sp.has('width') || sp.has('height') || sp.has('quality') || sp.has('output');
  const endpointKind = hasPreview ? 'preview' : 'view';
  const qs = sp.toString();

  const upstreamUrl = `${APPWRITE_ENDPOINT}/storage/buckets/${encodeURIComponent(
    bucket
  )}/files/${encodeURIComponent(fileId)}/${endpointKind}${qs ? `?${qs}` : ''}`;

  try {
    const upstreamHeaders: Record<string, string> = {
      'X-Appwrite-Project': APPWRITE_PROJECT_ID,
      'X-Appwrite-Key': apiKey,
      'Accept-Encoding': 'identity',
    };
    const range = req.headers.get('range');
    if (range) upstreamHeaders['Range'] = range;
    const ifRange = req.headers.get('if-range');
    if (ifRange) upstreamHeaders['If-Range'] = ifRange;

    const upstream = await fetch(upstreamUrl, {
      method: isHead ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      cache: isPrivateReceiptBucket || range || !hasPreview ? 'no-store' : 'force-cache',
    });

    if (!upstream.ok && upstream.status !== 206 && upstream.status !== 416) {
      return NextResponse.json(
        { error: 'File unavailable' },
        { status: upstream.status }
      );
    }

    const headers = new Headers();
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    headers.set('Content-Type', contentType);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set(
      'Cache-Control',
      isPrivateReceiptBucket ? 'private, no-store' : 'public, max-age=31536000, immutable'
    );
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) headers.set('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) headers.set('Content-Range', contentRange);
    headers.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    const etag = upstream.headers.get('etag');
    if (etag) headers.set('ETag', etag);
    const lastModified = upstream.headers.get('last-modified');
    if (lastModified) headers.set('Last-Modified', lastModified);

    if (upstream.status === 416) {
      return new NextResponse(null, { status: 416, headers });
    }

    return new NextResponse(isHead ? null : upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'File proxy error' },
      { status: 502 }
    );
  }
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ bucket: string; fileId: string }> }
) {
  return handleFileRequest(req, ctx, false);
}

export async function HEAD(
  req: NextRequest,
  ctx: { params: Promise<{ bucket: string; fileId: string }> }
) {
  return handleFileRequest(req, ctx, true);
}
