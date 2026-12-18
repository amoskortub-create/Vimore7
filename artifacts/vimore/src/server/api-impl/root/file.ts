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

function applyPublicFileCors(headers: Headers, isPrivateReceiptBucket: boolean) {
  if (isPrivateReceiptBucket) return;
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
  headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
}

function jsonWithCors(
  body: Record<string, unknown>,
  status: number,
  isPrivateReceiptBucket = false
) {
  const res = NextResponse.json(body, { status });
  applyPublicFileCors(res.headers, isPrivateReceiptBucket);
  return res;
}

async function handleFileRequest(
  req: NextRequest,
  ctx: { params: Promise<{ bucket: string; fileId: string }> },
  isHead = false
) {
  const { bucket, fileId } = await ctx.params;

  if (!ALLOWED_BUCKETS.has(bucket)) {
    return jsonWithCors({ error: 'Bucket not found' }, 404, false);
  }

  if (!isValidFileId(fileId)) {
    return jsonWithCors({ error: 'Invalid file ID' }, 400, bucket === BUCKET.PAYMENT_SCREENSHOTS);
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
    return jsonWithCors({ error: 'Storage proxy not configured' }, 500, isPrivateReceiptBucket);
  }

  const sp = new URLSearchParams(req.nextUrl.searchParams.toString());
  const isDownload = sp.get('download') === '1' || sp.get('download') === 'true';
  const requestedFilename = sp.get('filename') || '';
  sp.delete('media_type');
  sp.delete('download');
  sp.delete('filename');
  const hasPreview =
    !isDownload &&
    (sp.has('width') || sp.has('height') || sp.has('quality') || sp.has('output'));
  const endpointKind = hasPreview ? 'preview' : 'view';
  const qs = sp.toString();

  const baseFilePath = `${APPWRITE_ENDPOINT}/storage/buckets/${encodeURIComponent(
    bucket
  )}/files/${encodeURIComponent(fileId)}`;
  const upstreamUrl = `${baseFilePath}/${endpointKind}${qs ? `?${qs}` : ''}`;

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

    let upstream = await fetch(upstreamUrl, {
      method: isHead ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      cache: isPrivateReceiptBucket || range || !hasPreview ? 'no-store' : 'force-cache',
    });

    // If Appwrite /preview fails or returns empty body, fall back to full /view automatically
    const previewContentLength = upstream.headers.get('content-length');
    if (
      hasPreview &&
      ((!upstream.ok && upstream.status !== 206 && upstream.status !== 416) ||
        (!isHead && previewContentLength === '0'))
    ) {
      upstream = await fetch(`${baseFilePath}/view`, {
        method: isHead ? 'HEAD' : 'GET',
        headers: upstreamHeaders,
        cache: 'no-store',
      });
    }

    if (!upstream.ok && upstream.status !== 206 && upstream.status !== 416) {
      return jsonWithCors(
        { error: 'File unavailable' },
        upstream.status,
        isPrivateReceiptBucket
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
    if (isDownload) {
      const safeName = (requestedFilename || fileId)
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 120) || 'vimore_file';
      headers.set('Content-Disposition', `attachment; filename="${safeName}"`);
    }
    applyPublicFileCors(headers, isPrivateReceiptBucket);

    if (upstream.status === 416) {
      return new NextResponse(null, { status: 416, headers });
    }

    return new NextResponse(isHead ? null : upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (err: any) {
    return jsonWithCors(
      { error: err?.message || 'File proxy error' },
      502,
      isPrivateReceiptBucket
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

export async function OPTIONS(
  _req: NextRequest,
  ctx: { params: Promise<{ bucket: string; fileId: string }> }
) {
  const { bucket } = await ctx.params;
  const headers = new Headers();
  applyPublicFileCors(headers, bucket === BUCKET.PAYMENT_SCREENSHOTS);
  headers.set('Access-Control-Max-Age', '86400');
  return new NextResponse(null, { status: 204, headers });
}
