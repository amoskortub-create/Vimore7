'use client';

import { account } from './appwrite';
import { getSessionFromStorage } from './auth-fetch';

const ENDPOINT = (
  process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || 'https://appwrite.mediatechliberia.online/v1'
).replace(/\/$/, '');

const PROJECT_ID = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || 'vimore123';

// Appwrite storage upload chunk limit: 7 MB per chunk (up to 500 MB total file)
export const UPLOAD_CHUNK_SIZE = 7 * 1024 * 1024; // 7 MB per chunk
// Self-hosted Coolify server proxy supports full 7 MB chunks (auto-steps down only if an upstream proxy returns 413)
export const SERVER_PROXY_CHUNK_SIZE = 7 * 1024 * 1024;
const STALL_TIMEOUT_MS = 120_000; // Abort only if 0 bytes move for 2 minutes
const MAX_CHUNK_WALL_TIMEOUT_MS = 3_600_000; // 1 hour upper bound per chunk (matches Coolify 24h server timeout)

// ── JWT cache ──────────────────────────────────────────────────────────────
let cachedJwt = '';
let jwtExpiresAt = 0;
let cachedSessionToken = '';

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
  const session = getSessionFromStorage() || '';
  if (forceRefresh || (cachedSessionToken && session && cachedSessionToken !== session)) {
    cachedJwt = '';
    jwtExpiresAt = 0;
  }

  if (!forceRefresh && cachedJwt && (!cachedSessionToken || cachedSessionToken === session) && Date.now() < jwtExpiresAt - 90_000) {
    return { mode: 'jwt', token: cachedJwt };
  }

  try {
    const { jwt } = await withTimeout(account.createJWT(), 12_000);
    cachedJwt = jwt;
    cachedSessionToken = session;
    jwtExpiresAt = Date.now() + 14 * 60 * 1000;
    return { mode: 'jwt', token: jwt };
  } catch {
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
  if (/failed to fetch|networkerror|load failed|network connection interrupted/i.test(msg)) {
    return new Error('Network connection interrupted during upload. Please check your signal and try again.');
  }
  return err instanceof Error ? err : new Error(msg);
}

async function waitForOnlineOrBackoff(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error('Upload cancelled');

  if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('online', onOnline);
        signal?.removeEventListener('abort', onAbort);
        clearTimeout(waitTimer);
      };
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve();
      };
      const onOnline = () => finish();
      const onAbort = () => finish(new Error('Upload cancelled'));
      const waitTimer = setTimeout(() => finish(), 90_000);
      window.addEventListener('online', onOnline, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(new Error('Upload cancelled'));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface XhrResult {
  status: number;
  body: Record<string, any>;
}

function sendChunkViaXhr(opts: {
  url: string;
  headers: Record<string, string>;
  body: FormData | Blob;
  withCredentials?: boolean;
  signal?: AbortSignal;
  onUploadProgress?: (fraction: number) => void;
}): Promise<XhrResult> {
  return new Promise<XhrResult>((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new Error('Upload cancelled'));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', opts.url, true);
    xhr.timeout = MAX_CHUNK_WALL_TIMEOUT_MS;
    if (opts.withCredentials) {
      xhr.withCredentials = true;
    }

    for (const [k, v] of Object.entries(opts.headers)) {
      if (v !== undefined && v !== '') {
        xhr.setRequestHeader(k, v);
      }
    }

    let settled = false;
    let lastLoaded = -1;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const resetStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        try { xhr.abort(); } catch {}
        reject(new Error('Chunk upload stalled (no progress). Retrying…'));
      }, STALL_TIMEOUT_MS);
    };

    const cleanup = () => {
      if (stallTimer) clearTimeout(stallTimer);
      opts.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try { xhr.abort(); } catch {}
      reject(new Error('Upload cancelled'));
    };

    opts.signal?.addEventListener('abort', onAbort, { once: true });
    resetStallTimer();

    xhr.upload.onprogress = (ev) => {
      if (settled) return;
      if (ev.loaded > lastLoaded) {
        lastLoaded = ev.loaded;
        resetStallTimer();
      }
      if (ev.lengthComputable && ev.total > 0) {
        opts.onUploadProgress?.(Math.min(1, Math.max(0, ev.loaded / ev.total)));
      }
    };

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      let body: Record<string, any> = {};
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        body = {};
      }
      resolve({ status: xhr.status, body });
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Network connection interrupted during upload. Please check your signal and try again.'));
    };

    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Chunk upload timed out. Retrying…'));
    };

    xhr.onabort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(opts.signal?.aborted ? 'Upload cancelled' : 'Chunk upload interrupted. Retrying…'));
    };

    xhr.send(opts.body);
  });
}

// ── Types ──────────────────────────────────────────────────────────────────
export interface ChunkUploadOptions {
  bucketId: string;
  fileId: string;
  file: File;
  chunkSize?: number;
  maxRetries?: number;
  initialOffset?: number;
  onChunkUploaded?: (nextOffset: number, resolvedFileId: string) => void;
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
    maxRetries = 8,
    initialOffset = 0,
    onChunkUploaded,
    onProgress,
    signal,
  } = opts;

  const requestedMaxChunk = Math.min(chunkSize, UPLOAD_CHUNK_SIZE);
  const totalSize = file.size;

  // Prefer direct Appwrite JWT upload so chunks go straight from device to Appwrite
  let auth: { mode: 'jwt'; token: string } | { mode: 'server' } = await tryGetDirectAuth();

  if (
    totalSize <= requestedMaxChunk &&
    initialOffset === 0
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
  let offset = Math.max(0, Math.min(initialOffset, totalSize));
  let proxyChunkLimit = Math.min(requestedMaxChunk, SERVER_PROXY_CHUNK_SIZE);
  let consecutiveDirectNetErrors = 0;
  let maxReportedPct = totalSize > 0 ? offset / totalSize : 0;

  const reportProgress = (pct: number) => {
    const clamped = Math.min(1, Math.max(maxReportedPct, pct));
    maxReportedPct = clamped;
    onProgress?.(clamped);
  };

  if (offset > 0) {
    reportProgress(offset / totalSize);
  }

  while (offset < totalSize) {
    if (signal?.aborted) throw new Error('Upload cancelled');

    // Keep JWT fresh across multi-minute / multi-hour video uploads
    if (auth.mode === 'jwt' && Date.now() >= jwtExpiresAt - 90_000) {
      auth = await tryGetDirectAuth(true);
    }

    let attempt = 0;
    let lastErr: Error | null = null;
    let chunkEnd = offset;

    while (attempt < maxRetries) {
      if (signal?.aborted) throw new Error('Upload cancelled');

      const modeLimit = auth.mode === 'jwt' ? requestedMaxChunk : proxyChunkLimit;
      chunkEnd = Math.min(offset + modeLimit, totalSize);
      const currentChunkBytes = chunkEnd - offset;
      const chunkFile = await safeFilePart(file.slice(offset, chunkEnd), file);
      const contentRange = `bytes ${offset}-${chunkEnd - 1}/${totalSize}`;

      const onChunkProgress = (fraction: number) => {
        if (totalSize <= 0) return;
        reportProgress((offset + fraction * currentChunkBytes) / totalSize);
      };

      try {
        let res: XhrResult;

        if (auth.mode === 'server') {
          res = await uploadChunkViaServerXhr({
            bucketId,
            fileId: resolvedFileId,
            chunkFile,
            contentRange,
            includeAppwriteId: offset > 0,
            jwt: cachedJwt && Date.now() < jwtExpiresAt ? cachedJwt : undefined,
            signal,
            onUploadProgress: onChunkProgress,
          });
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
            res = await sendChunkViaXhr({
              url: `${ENDPOINT}/storage/buckets/${encodeURIComponent(bucketId)}/files`,
              headers,
              body: formData,
              withCredentials: true,
              signal,
              onUploadProgress: onChunkProgress,
            });
            consecutiveDirectNetErrors = 0;
          } catch (directErr: any) {
            if (signal?.aborted || directErr?.message === 'Upload cancelled') throw directErr;
            consecutiveDirectNetErrors++;
            // Switch to Coolify server proxy after 2 consecutive direct network failures (e.g. CORS block)
            // instead of abandoning direct upload on a single transient cellular hiccup.
            if (consecutiveDirectNetErrors >= 2) {
              auth = { mode: 'server' };
            }
            lastErr = normalizeUploadError(directErr);
            attempt++;
            if (attempt < maxRetries) {
              await waitForOnlineOrBackoff(1000 * Math.min(attempt, 6), signal);
            }
            continue;
          }
        }

        if (res.status === 201 || res.status === 200 || res.status === 204) {
          if (res.body?.$id) resolvedFileId = res.body.$id;
          lastErr = null;
          break;
        }

        // If a resumed partial file expired or wasn't found on Appwrite, reset smoothly to offset 0
        if (offset > 0 && (res.status === 404 || (res.status === 400 && /range|chunk|not found|offset/i.test(String(res.body?.message || res.body?.error || ''))))) {
          offset = 0;
          resolvedFileId = fileId;
          maxReportedPct = 0;
          chunkEnd = 0;
          lastErr = null;
          break;
        }

        // If Coolify/upstream proxy returns 413 Payload Too Large, step down chunk size cleanly
        if (auth.mode === 'server' && res.status === 413 && proxyChunkLimit > 2 * 1024 * 1024) {
          proxyChunkLimit = proxyChunkLimit > 4 * 1024 * 1024 ? 4 * 1024 * 1024 : 2 * 1024 * 1024;
          attempt++;
          continue;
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

        throw new Error(res.body?.error || res.body?.message || `HTTP ${res.status}`);
      } catch (e: any) {
        if (signal?.aborted || e?.message === 'Upload cancelled') throw new Error('Upload cancelled');
        lastErr = normalizeUploadError(e);
        attempt++;
        if (attempt < maxRetries) {
          await waitForOnlineOrBackoff(1000 * Math.min(attempt, 6), signal);
        }
      }
    }

    if (lastErr) throw lastErr;

    if (chunkEnd === 0 && offset === 0) {
      // Resumed upload expired on Appwrite; loop restarted from 0
      continue;
    }

    offset = chunkEnd;
    onChunkUploaded?.(offset, resolvedFileId);
    reportProgress(offset / totalSize);
  }

  return { $id: resolvedFileId };
}

async function uploadChunkViaServerXhr({
  bucketId,
  fileId,
  chunkFile,
  contentRange,
  includeAppwriteId,
  jwt,
  signal,
  onUploadProgress,
}: {
  bucketId: string;
  fileId: string;
  chunkFile: File;
  contentRange?: string;
  includeAppwriteId?: boolean;
  jwt?: string;
  signal?: AbortSignal;
  onUploadProgress?: (fraction: number) => void;
}): Promise<XhrResult> {
  const headers: Record<string, string> = {
    'content-type': 'application/octet-stream',
    'x-bucket-id': bucketId,
    'x-file-id': fileId,
    'x-file-name': encodeURIComponent(chunkFile.name || 'upload.bin'),
    'x-file-type': chunkFile.type || 'application/octet-stream',
  };

  const session = getSessionFromStorage();
  if (session) headers['x-appwrite-session'] = session;
  if (jwt) headers['authorization'] = `Bearer ${jwt}`;
  if (contentRange) headers['content-range'] = contentRange;
  if (includeAppwriteId) headers['x-appwrite-id'] = fileId;

  return sendChunkViaXhr({
    url: '/api/upload/chunk',
    headers,
    body: chunkFile,
    withCredentials: true,
    signal,
    onUploadProgress,
  });
}

// ── Single-chunk helper (<= 7 MB) ──────────────────────────────────────────
async function uploadSingleChunk({
  bucketId,
  fileId,
  file,
  initialAuth,
  onProgress,
  maxRetries = 8,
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
  let consecutiveDirectNetErrors = 0;

  while (attempt < maxRetries) {
    if (signal?.aborted) throw new Error('Upload cancelled');
    try {
      let res: XhrResult;
      if (auth.mode === 'server') {
        if (safeFile.size > SERVER_PROXY_CHUNK_SIZE) {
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
        res = await uploadChunkViaServerXhr({
          bucketId,
          fileId,
          chunkFile: safeFile,
          jwt: cachedJwt && Date.now() < jwtExpiresAt ? cachedJwt : undefined,
          signal,
          onUploadProgress: (f) => onProgress?.(Math.min(0.99, f)),
        });
      } else {
        const formData = new FormData();
        formData.append('fileId', fileId);
        formData.append('file', safeFile);

        try {
          res = await sendChunkViaXhr({
            url: `${ENDPOINT}/storage/buckets/${encodeURIComponent(bucketId)}/files`,
            headers: {
              'x-appwrite-project': PROJECT_ID,
              'x-appwrite-jwt': auth.token,
            },
            body: formData,
            withCredentials: true,
            signal,
            onUploadProgress: (f) => onProgress?.(Math.min(0.99, f)),
          });
          consecutiveDirectNetErrors = 0;
        } catch (directErr: any) {
          if (signal?.aborted || directErr?.message === 'Upload cancelled') throw directErr;
          consecutiveDirectNetErrors++;
          if (consecutiveDirectNetErrors >= 2) {
            auth = { mode: 'server' };
          }
          lastErr = normalizeUploadError(directErr);
          attempt++;
          if (attempt < maxRetries) {
            await waitForOnlineOrBackoff(1000 * Math.min(attempt, 6), signal);
          }
          continue;
        }
      }

      if (res.status >= 200 && res.status < 300) {
        onProgress?.(1);
        return { $id: res.body?.$id || fileId };
      }

      if (auth.mode === 'server' && res.status === 413) {
        return chunkedUploadToAppwrite({
          bucketId,
          fileId,
          file: safeFile,
          chunkSize: 2 * 1024 * 1024,
          maxRetries,
          onProgress,
          signal,
        });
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

      throw new Error(res.body?.error || res.body?.message || `HTTP ${res.status}`);
    } catch (e: any) {
      if (signal?.aborted || e?.message === 'Upload cancelled') throw new Error('Upload cancelled');
      lastErr = normalizeUploadError(e);
      attempt++;
      if (attempt < maxRetries) {
        await waitForOnlineOrBackoff(1000 * Math.min(attempt, 6), signal);
      }
    }
  }

  throw lastErr ?? new Error('Upload failed');
}
