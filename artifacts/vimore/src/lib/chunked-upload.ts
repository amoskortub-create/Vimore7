'use client';

import { account } from './appwrite';
import { authFetch, getSessionFromStorage } from './auth-fetch';

const ENDPOINT = (
  process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || 'https://appwrite.mediatechliberia.online/v1'
).replace(/\/$/, '');

const PROJECT_ID = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || 'vimore123';

// Direct Appwrite storage upload limit: 7 MB per chunk (up to 500 MB total file)
export const UPLOAD_CHUNK_SIZE = 7 * 1024 * 1024; // 7 MB per chunk
// Server proxy (/api/upload/chunk on Vercel) request body ceiling is 4.5 MB
export const SERVER_PROXY_CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB fallback per chunk
const PER_CHUNK_TIMEOUT_MS = 120_000; // 2 min stall guard per chunk

// ── JWT cache ──────────────────────────────────────────────────────────────
let cachedJwt = '';
let jwtExpiresAt = 0;
let cachedJwtUserId = '';

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Auth lookup timed out')), ms);
    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

async function tryGetDirectAuth(forceRefresh = false): Promise<{ mode: 'jwt'; token: string } | { mode: 'server' }> {
  const session = getSessionFromStorage();
  try {
    const user = await withTimeout(account.get(), 5000);
    if (forceRefresh || (cachedJwtUserId && cachedJwtUserId !== user.$id)) {
      cachedJwt = '';
      jwtExpiresAt = 0;
    }
    if (!forceRefresh && cachedJwtUserId === user.$id && Date.now() < jwtExpiresAt - 60_000 && cachedJwt) {
      return { mode: 'jwt', token: cachedJwt };
    }
    const { jwt } = await withTimeout(account.createJWT(), 5000);
    cachedJwt = jwt;
    cachedJwtUserId = user.$id;
    jwtExpiresAt = Date.now() + 14 * 60 * 1000;
    return { mode: 'jwt', token: jwt };
  } catch {
    if (session || typeof window !== 'undefined') {
      return { mode: 'server' };
    }
    return { mode: 'server' };
  }
}

async function readBlobWithFileReader(blob: Blob): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('Invalid FileReader result'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
    reader.readAsArrayBuffer(blob);
  });
}

async function safeFilePart(chunk: Blob, file: File): Promise<File> {
  const name = file.name && file.name.trim() ? file.name : 'upload.bin';
  const type = file.type && file.type.trim() ? file.type : 'application/octet-stream';
  try {
    const buffer = await chunk.arrayBuffer();
    return new File([buffer], name, { type });
  } catch {
    try {
      const buffer = await readBlobWithFileReader(chunk);
      return new File([buffer], name, { type });
    } catch {
      if (chunk.size > 0) {
        try {
          return new File([chunk], name, { type });
        } catch {
          /* fall through to readable error */
        }
      }
      throw new Error('Could not read the selected file from your device. Please pick it again.');
    }
  }
}

function normalizeUploadError(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err || 'Upload failed');
  if (/notreadableerror|could not be read|permission.*read|not found/i.test(msg)) {
    return new Error('Could not read the selected file from your device. Please pick it again.');
  }
  if (/failed to fetch|networkerror|load failed/i.test(msg)) {
    return new Error('Network connection interrupted during upload. Please check your signal and try again.');
  }
  return err instanceof Error ? err : new Error(msg);
}

function createChunkSignal(parentSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void; wasTimedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort();
    else parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, PER_CHUNK_TIMEOUT_MS);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
    },
    wasTimedOut: () => timedOut,
  };
}

// ── Types ──────────────────────────────────────────────────────────────────
export interface ChunkUploadOptions {
  bucketId: string;
  fileId: string;
  file: File;
  chunkSize?: number;
  maxRetries?: number;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

// ── Main upload ────────────────────────────────────────────────────────────
export async function chunkedUploadToAppwrite(
  opts: ChunkUploadOptions
): Promise<{ $id: string }> {
  const {
    bucketId,
    fileId,
    file,
    chunkSize = UPLOAD_CHUNK_SIZE,
    maxRetries = 4,
    onProgress,
    signal,
  } = opts;

  const requestedMaxChunk = Math.min(chunkSize, UPLOAD_CHUNK_SIZE);
  const totalSize = file.size;

  // Prefer direct Appwrite JWT upload so we can stream 7 MB chunks straight to Appwrite
  let auth: { mode: 'jwt'; token: string } | { mode: 'server' } = await tryGetDirectAuth();

  if (
    totalSize <= SERVER_PROXY_CHUNK_SIZE ||
    (auth.mode === 'jwt' && totalSize <= requestedMaxChunk)
  ) {
    return uploadSingleChunk({
      bucketId,
      fileId,
      file,
      initialAuth: auth,
      onProgress,
      maxRetries,
      signal,
    });
  }

  let resolvedFileId = fileId;
  let offset = 0;

  while (offset < totalSize) {
    if (signal?.aborted) throw new Error('Upload cancelled');

    // Keep JWT fresh across multi-minute 2-hour video uploads
    if (auth.mode === 'jwt' && Date.now() >= jwtExpiresAt - 60_000) {
      auth = await tryGetDirectAuth(true);
    }

    let attempt = 0;
    let lastErr: Error | null = null;
    let chunkEnd = offset;

    while (attempt < maxRetries) {
      if (signal?.aborted) throw new Error('Upload cancelled');

      const modeLimit = auth.mode === 'jwt' ? requestedMaxChunk : SERVER_PROXY_CHUNK_SIZE;
      chunkEnd = Math.min(offset + modeLimit, totalSize);
      const chunkFile = await safeFilePart(file.slice(offset, chunkEnd), file);
      const contentRange = `bytes ${offset}-${chunkEnd - 1}/${totalSize}`;
      const chunkSig = createChunkSignal(signal);

      try {
        let res: Response;

        if (auth.mode === 'server') {
          try {
            res = await uploadChunkViaServer({
              bucketId,
              fileId: resolvedFileId,
              chunkFile,
              contentRange,
              includeAppwriteId: offset > 0,
              jwt: cachedJwt && Date.now() < jwtExpiresAt ? cachedJwt : undefined,
              signal: chunkSig.signal,
            });
          } catch (serverErr) {
            throw serverErr;
          }
        } else {
          const formData = new FormData();
          formData.append('fileId', resolvedFileId);
          formData.append('file', chunkFile);

          const headers: Record<string, string> = {
            'x-appwrite-project': PROJECT_ID,
            'x-appwrite-jwt': auth.token,
            'content-range': contentRange,
          };
          if (offset > 0) headers['x-appwrite-id'] = resolvedFileId;

          try {
            res = await fetch(`${ENDPOINT}/storage/buckets/${encodeURIComponent(bucketId)}/files`, {
              method: 'POST',
              credentials: 'include',
              headers,
              body: formData,
              signal: chunkSig.signal,
            });
          } catch (directErr: any) {
            if (signal?.aborted) throw directErr;
            // Direct CORS/network failure: switch to 2 MB server proxy fallback and retry from same offset
            auth = { mode: 'server' };
            lastErr = normalizeUploadError(directErr);
            attempt++;
            continue;
          }
        }

        if (res.status === 201 || res.status === 200 || res.status === 204) {
          const body = await res.json().catch(() => ({}));
          if (body?.$id) resolvedFileId = body.$id;
          lastErr = null;
          break;
        }

        if (auth.mode === 'jwt' && res.status === 401) {
          const refreshed = await tryGetDirectAuth(true);
          if (refreshed.mode === 'jwt') {
            auth = refreshed;
            attempt++;
            continue;
          }
        }

        if (auth.mode === 'jwt' && (res.status === 401 || res.status === 403 || res.status === 413)) {
          auth = { mode: 'server' };
          continue;
        }

        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || body.message || `HTTP ${res.status}`);
      } catch (e: any) {
        if (signal?.aborted) throw new Error('Upload cancelled');
        if (chunkSig.wasTimedOut()) {
          lastErr = new Error('Chunk upload timed out. Retrying…');
        } else if (e?.name === 'AbortError') {
          throw new Error('Upload cancelled');
        } else {
          lastErr = normalizeUploadError(e);
        }
        attempt++;
        if (attempt < maxRetries) {
          await new Promise(r => setTimeout(r, 800 * attempt));
        }
      } finally {
        chunkSig.cleanup();
      }
    }

    if (lastErr) throw lastErr;

    offset = chunkEnd;
    onProgress?.(offset / totalSize);
  }

  return { $id: resolvedFileId };
}

async function uploadChunkViaServer({
  bucketId,
  fileId,
  chunkFile,
  contentRange,
  includeAppwriteId,
  jwt,
  signal,
}: {
  bucketId: string;
  fileId: string;
  chunkFile: File;
  contentRange?: string;
  includeAppwriteId?: boolean;
  jwt?: string;
  signal?: AbortSignal;
}): Promise<Response> {
  const formData = new FormData();
  formData.append('bucketId', bucketId);
  formData.append('fileId', fileId);
  formData.append('file', chunkFile);
  if (contentRange) formData.append('contentRange', contentRange);
  if (includeAppwriteId) formData.append('appwriteId', fileId);

  const headers: Record<string, string> = {};
  if (jwt) headers['Authorization'] = `Bearer ${jwt}`;

  return authFetch('/api/upload/chunk', {
    method: 'POST',
    headers,
    body: formData,
    signal,
  });
}

// ── Single-chunk helper (≤ 7 MB direct or ≤ 2 MB server proxy) ─────────────
async function uploadSingleChunk({
  bucketId,
  fileId,
  file,
  initialAuth,
  onProgress,
  maxRetries = 4,
  signal,
}: {
  bucketId: string;
  fileId: string;
  file: File;
  initialAuth?: { mode: 'jwt'; token: string } | { mode: 'server' };
  onProgress?: (pct: number) => void;
  maxRetries?: number;
  signal?: AbortSignal;
}): Promise<{ $id: string }> {
  let auth: { mode: 'jwt'; token: string } | { mode: 'server' } =
    initialAuth ?? await tryGetDirectAuth();
  const safeFile = await safeFilePart(file, file);

  let attempt = 0;
  let lastErr: Error | null = null;

  while (attempt < maxRetries) {
    if (signal?.aborted) throw new Error('Upload cancelled');
    const chunkSig = createChunkSignal(signal);
    try {
      let res: Response;
      if (auth.mode === 'server') {
        if (safeFile.size > SERVER_PROXY_CHUNK_SIZE) {
          chunkSig.cleanup();
          return chunkedUploadToAppwrite({
            bucketId,
            fileId,
            file: safeFile,
            chunkSize: SERVER_PROXY_CHUNK_SIZE,
            maxRetries,
            onProgress,
            signal,
          });
        }
        res = await uploadChunkViaServer({
          bucketId,
          fileId,
          chunkFile: safeFile,
          jwt: cachedJwt && Date.now() < jwtExpiresAt ? cachedJwt : undefined,
          signal: chunkSig.signal,
        });
      } else {
        const formData = new FormData();
        formData.append('fileId', fileId);
        formData.append('file', safeFile);

        try {
          res = await fetch(`${ENDPOINT}/storage/buckets/${encodeURIComponent(bucketId)}/files`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'x-appwrite-project': PROJECT_ID,
              'x-appwrite-jwt': auth.token,
            },
            body: formData,
            signal: chunkSig.signal,
          });
        } catch (directErr) {
          if (signal?.aborted) throw directErr;
          auth = { mode: 'server' };
          if (safeFile.size > SERVER_PROXY_CHUNK_SIZE) {
            chunkSig.cleanup();
            return chunkedUploadToAppwrite({
              bucketId,
              fileId,
              file: safeFile,
              chunkSize: SERVER_PROXY_CHUNK_SIZE,
              maxRetries,
              onProgress,
              signal,
            });
          }
          res = await uploadChunkViaServer({
            bucketId,
            fileId,
            chunkFile: safeFile,
            jwt: cachedJwt || undefined,
            signal: chunkSig.signal,
          });
        }
      }

      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        onProgress?.(1);
        return { $id: body?.$id || fileId };
      }

      if (auth.mode === 'jwt' && res.status === 401) {
        const refreshed = await tryGetDirectAuth(true);
        if (refreshed.mode === 'jwt') {
          auth = refreshed;
          attempt++;
          continue;
        }
      }

      if (auth.mode === 'jwt' && (res.status === 401 || res.status === 403 || res.status === 413)) {
        auth = { mode: 'server' };
        continue;
      }

      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || body.message || `HTTP ${res.status}`);
    } catch (e: any) {
      if (signal?.aborted) throw new Error('Upload cancelled');
      if (chunkSig.wasTimedOut()) {
        lastErr = new Error('Upload timed out. Retrying…');
      } else if (e?.name === 'AbortError') {
        throw new Error('Upload cancelled');
      } else {
        lastErr = normalizeUploadError(e);
      }
      attempt++;
      if (attempt < maxRetries) await new Promise(r => setTimeout(r, 800 * attempt));
    } finally {
      chunkSig.cleanup();
    }
  }

  throw lastErr ?? new Error('Upload failed');
}
