import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { BUCKET } from '@/lib/appwrite';
import { APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, isValidFileId } from '@/lib/server-helpers';
import { getSessionUser, type SessionUser } from '@/lib/session';

const ALLOWED_BUCKETS = new Set<string>(Object.values(BUCKET));
const MAX_CHUNK_BYTES = 25 * 1024 * 1024;
const SESSION_CACHE_TTL_MS = 60_000;
const sessionAuthCache = new Map<string, { user: SessionUser; expiresAt: number }>();

function extractAuthCacheKey(req: NextRequest): string | null {
  const sessionHeader = req.headers.get('x-appwrite-session')?.trim();
  const authHeader = req.headers.get('authorization')?.trim();
  const cookieVal = req.cookies?.get(`a_session_${APPWRITE_PROJECT_ID}`)?.value;
  const raw = sessionHeader
    ? `s:${sessionHeader}`
    : authHeader
      ? `a:${authHeader}`
      : cookieVal
        ? `c:${cookieVal}`
        : '';
  if (!raw) return null;
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

async function getCachedSessionUser(req: NextRequest): Promise<SessionUser | null> {
  const cacheKey = extractAuthCacheKey(req);
  const now = Date.now();
  if (cacheKey) {
    const cached = sessionAuthCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.user;
    }
  }

  const user = await getSessionUser(req);
  if (!user) return null;

  if (cacheKey) {
    if (sessionAuthCache.size > 1000) {
      for (const [k, v] of sessionAuthCache.entries()) {
        if (v.expiresAt <= now) sessionAuthCache.delete(k);
      }
      if (sessionAuthCache.size > 1000) sessionAuthCache.clear();
    }
    sessionAuthCache.set(cacheKey, { user, expiresAt: now + SESSION_CACHE_TTL_MS });
  }
  return user;
}

function createMultipartStream(
  prefix: Uint8Array,
  bodyStream: ReadableStream<Uint8Array>,
  suffix: Uint8Array
): ReadableStream<Uint8Array> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let sentPrefix = false;
  let sentSuffix = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!sentPrefix) {
        sentPrefix = true;
        controller.enqueue(prefix);
        reader = bodyStream.getReader();
        return;
      }

      if (!reader) {
        if (!sentSuffix) {
          sentSuffix = true;
          controller.enqueue(suffix);
        }
        controller.close();
        return;
      }

      const { done, value } = await reader.read();
      if (done) {
        reader.releaseLock();
        reader = null;
        if (!sentSuffix) {
          sentSuffix = true;
          controller.enqueue(suffix);
        }
        controller.close();
        return;
      }

      if (value && value.byteLength > 0) {
        controller.enqueue(value);
      }
    },
    async cancel(reason) {
      try {
        await reader?.cancel(reason);
      } catch {
        // ignore cancel errors
      } finally {
        try { reader?.releaseLock(); } catch {}
        reader = null;
      }
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const session = await getCachedSessionUser(req);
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
    let rawName = 'upload.bin';
    let mimeType = 'application/octet-stream';
    let contentRange = req.headers.get('content-range') || '';
    let appwriteId = req.headers.get('x-appwrite-id') || '';
    let bufferedBytes: ArrayBuffer | null = null;
    let canStreamRaw = false;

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
      if (file.size === 0) {
        return NextResponse.json({ error: 'Empty file payload.' }, { status: 400 });
      }
      if (file.size > MAX_CHUNK_BYTES) {
        return NextResponse.json({ error: 'Chunk exceeds maximum 25 MB limit.' }, { status: 413 });
      }

      bufferedBytes = await file.arrayBuffer();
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

      const hasExactLength =
        Boolean(req.body) &&
        Number.isFinite(declaredLength) &&
        declaredLength > 0 &&
        declaredLength <= MAX_CHUNK_BYTES &&
        !req.headers.get('content-encoding');

      if (hasExactLength) {
        canStreamRaw = true;
      } else {
        bufferedBytes = await req.arrayBuffer();
        if (bufferedBytes.byteLength === 0) {
          return NextResponse.json({ error: 'Empty file payload.' }, { status: 400 });
        }
        if (bufferedBytes.byteLength > MAX_CHUNK_BYTES) {
          return NextResponse.json({ error: 'Chunk exceeds maximum 25 MB limit.' }, { status: 413 });
        }
      }
    }

    if (fileId !== 'unique()' && !isValidFileId(fileId)) {
      return NextResponse.json({ error: 'Invalid fileId.' }, { status: 400 });
    }
    if (appwriteId && !isValidFileId(appwriteId)) {
      return NextResponse.json({ error: 'Invalid appwriteId.' }, { status: 400 });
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

    const headers: Record<string, string> = {
      'x-appwrite-project': APPWRITE_PROJECT_ID,
      'x-appwrite-key': apiKey,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    };

    if (contentRange) headers['content-range'] = contentRange;
    if (appwriteId) headers['x-appwrite-id'] = appwriteId;

    const fetchOptions: RequestInit & { duplex?: 'half' } = {
      method: 'POST',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(1_800_000),
    };

    if (canStreamRaw && req.body) {
      headers['content-length'] = String(prefix.byteLength + declaredLength + suffix.byteLength);
      fetchOptions.body = createMultipartStream(prefix, req.body, suffix);
      fetchOptions.duplex = 'half';
    } else {
      const bodyBlob = new Blob([prefix, bufferedBytes!, suffix]);
      headers['content-length'] = String(bodyBlob.size);
      fetchOptions.body = bodyBlob;
      bufferedBytes = null;
    }

    // Self-hosted Coolify server has a 24h timeout; allow up to 30m per chunk for slow mobile links
    const appwriteRes = await fetch(
      `${APPWRITE_ENDPOINT}/storage/buckets/${encodeURIComponent(bucketId)}/files`,
      fetchOptions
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
