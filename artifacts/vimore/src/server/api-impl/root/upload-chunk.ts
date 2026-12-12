import { NextRequest, NextResponse } from 'next/server';
import { BUCKET } from '@/lib/appwrite';
import { APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, isValidFileId } from '@/lib/server-helpers';
import { getSessionUser } from '@/lib/session';

const ALLOWED_BUCKETS = new Set<string>(Object.values(BUCKET));
const MAX_CHUNK_BYTES = 25 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionUser(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const declaredLength = Number(req.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_CHUNK_BYTES + 1024 * 1024) {
      return NextResponse.json({ error: 'Chunk exceeds maximum 25 MB limit.' }, { status: 413 });
    }

    const apiKey = process.env.APPWRITE_API_KEY || '';
    if (!apiKey) {
      return NextResponse.json({ error: 'Storage credentials are not configured.' }, { status: 500 });
    }

    const reqContentType = (req.headers.get('content-type') || '').toLowerCase();
    let bucketId = '';
    let fileId = 'unique()';
    let fileBuf: Buffer | null;
    let rawName = 'upload.bin';
    let mimeType = 'application/octet-stream';
    let contentRange = req.headers.get('content-range') || '';
    let appwriteId = req.headers.get('x-appwrite-id') || '';

    if (reqContentType.includes('multipart/form-data')) {
      const incoming = await req.formData();
      bucketId = String(incoming.get('bucketId') || '').trim();
      fileId = String(incoming.get('fileId') || 'unique()').trim() || 'unique()';
      const file = incoming.get('file');

      if (!ALLOWED_BUCKETS.has(bucketId)) {
        return NextResponse.json({ error: 'Invalid storage bucket.' }, { status: 400 });
      }
      if (!(file instanceof Blob)) {
        return NextResponse.json({ error: 'Missing file payload.' }, { status: 400 });
      }
      if (file.size > MAX_CHUNK_BYTES) {
        return NextResponse.json({ error: 'Chunk exceeds maximum 25 MB limit.' }, { status: 413 });
      }

      const arrayBuf = await file.arrayBuffer();
      fileBuf = Buffer.from(arrayBuf);
      rawName = ((file as File).name || 'upload.bin').replace(/[/\\"\r\n\u0000-\u001F]/g, '_').slice(0, 180) || 'upload.bin';
      mimeType = ((file as File).type || 'application/octet-stream').replace(/[\r\n\u0000-\u001F]/g, '').slice(0, 120) || 'application/octet-stream';
      contentRange = contentRange || String(incoming.get('contentRange') || '').trim();
      appwriteId = appwriteId || String(incoming.get('appwriteId') || '').trim();
    } else {
      bucketId = (req.headers.get('x-bucket-id') || '').trim();
      fileId = (req.headers.get('x-file-id') || 'unique()').trim() || 'unique()';

      if (!ALLOWED_BUCKETS.has(bucketId)) {
        return NextResponse.json({ error: 'Invalid storage bucket.' }, { status: 400 });
      }

      const encodedName = req.headers.get('x-file-name') || 'upload.bin';
      let decodedName = encodedName;
      try {
        decodedName = decodeURIComponent(encodedName);
      } catch {
        // fallback to raw header
      }
      rawName = decodedName.replace(/[/\\"\r\n\u0000-\u001F]/g, '_').slice(0, 180) || 'upload.bin';
      mimeType = (req.headers.get('x-file-type') || 'application/octet-stream').replace(/[\r\n\u0000-\u001F]/g, '').slice(0, 120) || 'application/octet-stream';
      const arrayBuf = await req.arrayBuffer();
      fileBuf = Buffer.from(arrayBuf);
    }

    if (fileId !== 'unique()' && !isValidFileId(fileId)) {
      return NextResponse.json({ error: 'Invalid fileId.' }, { status: 400 });
    }
    if (appwriteId && !isValidFileId(appwriteId)) {
      return NextResponse.json({ error: 'Invalid appwriteId.' }, { status: 400 });
    }

    if (fileBuf.byteLength === 0) {
      return NextResponse.json({ error: 'Empty file payload.' }, { status: 400 });
    }
    if (fileBuf.byteLength > MAX_CHUNK_BYTES) {
      return NextResponse.json({ error: 'Chunk exceeds maximum 25 MB limit.' }, { status: 413 });
    }

    const boundary = `----ViMoreChunk${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

    const prefix = Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="fileId"\r\n\r\n` +
        `${fileId}\r\n` +
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="${rawName}"\r\n` +
        `Content-Type: ${mimeType}\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const multipartBody = Buffer.concat([prefix, fileBuf, suffix]);
    fileBuf = null;

    const headers: Record<string, string> = {
      'x-appwrite-project': APPWRITE_PROJECT_ID,
      'x-appwrite-key': apiKey,
      'content-type': `multipart/form-data; boundary=${boundary}`,
      'content-length': String(multipartBody.byteLength),
    };

    if (contentRange) headers['content-range'] = contentRange;
    if (appwriteId) headers['x-appwrite-id'] = appwriteId;

    // Self-hosted Coolify server has a 24h timeout; allow up to 30m per 20 MB chunk for slow mobile links
    const appwriteRes = await fetch(
      `${APPWRITE_ENDPOINT}/storage/buckets/${encodeURIComponent(bucketId)}/files`,
      {
        method: 'POST',
        headers,
        body: multipartBody,
        cache: 'no-store',
        signal: AbortSignal.timeout(1_800_000),
      }
    );

    const data = await appwriteRes.json().catch(() => ({}));
    if (!appwriteRes.ok) {
      return NextResponse.json(
        { error: data?.message || `Storage upload failed (${appwriteRes.status})` },
        { status: appwriteRes.status }
      );
    }

    return NextResponse.json(data, { status: appwriteRes.status === 204 ? 200 : appwriteRes.status });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Chunk upload failed.' }, { status: 500 });
  }
}
