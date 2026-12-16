'use client';

const ADS_CACHE_NAME = 'vimore-ads-upload-v1';
const ADS_CACHE_PREFIX = '/cache/ads_upload/';
const ADS_IDB_NAME = 'vimore_ads_upload_db';
const ADS_IDB_STORE = 'files';
const ADS_DRAFT_STORAGE_KEY = 'vimore_ads_form_draft_v1';
export const AD_DRAFT_TTL_MS = 5 * 60 * 1000;
export const AD_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const AD_TARGET_COMPRESSED_BYTES = 2 * 1024 * 1024;
export const AD_MAX_VIDEO_SECONDS = 45;

export interface CachedMediaResult {
  file: File;
  previewUrl: string;
  mediaType: 'image' | 'video';
  duration: number;
  cacheKey: string;
}

export interface AdFormDraft {
  savedAt: number;
  isBundleSelected: boolean;
  isPushSelected: boolean;
  days: number;
  businessName: string;
  details: string;
  contactType: 'url' | 'whatsapp' | 'call';
  contactValue: string;
  actionLabel: string;
  bundleMediaCacheKey?: string | null;
  bundleMediaType?: 'image' | 'video';
  videoDuration?: number;
  netTitle: string;
  netDescription: string;
  netDestType: 'whatsapp' | 'url' | 'vimore_post' | 'vimore_profile';
  netDestValue: string;
  netButtonText: string;
  netTargetApps: string[];
  netWhenToShow: string;
  netWhenToShowValue: string;
  netFrequency: string;
  netFrequencyValue: string;
  netShowAfterSec: number;
  pushMediaCacheKey?: string | null;
  netMediaType?: 'image' | 'video';
  netMediaDuration?: number;
}

const memoryFileStore = new Map<string, File>();
let memoryDraft: AdFormDraft | null = null;

async function readFileBytes(file: Blob): Promise<ArrayBuffer> {
  try {
    return await file.arrayBuffer();
  } catch {
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(reader.result);
        } else {
          reject(new Error('Please re-pick image from Downloads'));
        }
      };
      reader.onerror = () => reject(new Error('Please re-pick image from Downloads'));
      reader.readAsArrayBuffer(file);
    });
  }
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(ADS_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ADS_IDB_STORE)) {
          db.createObjectStore(ADS_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putFileInIdb(key: string, file: File): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  try {
    const buffer = await readFileBytes(file);
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ADS_IDB_STORE, 'readwrite');
      tx.objectStore(ADS_IDB_STORE).put(
        { buffer, name: file.name, type: file.type, lastModified: file.lastModified, savedAt: Date.now() },
        key
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* ignore idb write errors */
  } finally {
    db.close();
  }
}

async function getFileFromIdb(key: string): Promise<File | null> {
  const db = await openIdb();
  if (!db) return null;
  try {
    const rec = await new Promise<any>((resolve) => {
      const tx = db.transaction(ADS_IDB_STORE, 'readonly');
      const req = tx.objectStore(ADS_IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    if (!rec?.buffer) return null;
    if (rec.savedAt && Date.now() - rec.savedAt > AD_DRAFT_TTL_MS) {
      return null;
    }
    return new File([rec.buffer], rec.name || 'ad-media.bin', {
      type: rec.type || 'application/octet-stream',
      lastModified: rec.lastModified || Date.now(),
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

async function deleteFileFromIdb(key: string): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ADS_IDB_STORE, 'readwrite');
      tx.objectStore(ADS_IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* ignore */
  } finally {
    db.close();
  }
}

async function storeInAdCache(cacheKey: string, file: File): Promise<void> {
  memoryFileStore.set(cacheKey, file);
  const fullPath = `${ADS_CACHE_PREFIX}${encodeURIComponent(cacheKey)}`;

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await caches.open(ADS_CACHE_NAME);
      const buffer = await readFileBytes(file);
      const headers = new Headers({
        'content-type': file.type || 'application/octet-stream',
        'x-file-name': encodeURIComponent(file.name || 'ad-media.bin'),
        'x-cached-at': String(Date.now()),
      });
      await cache.put(fullPath, new Response(buffer, { status: 200, headers }));
    } catch {
      /* fallback below */
    }
  }

  await putFileInIdb(cacheKey, file);
}

export async function loadCachedAdFile(cacheKey: string | null | undefined): Promise<File | null> {
  if (!cacheKey) return null;

  const mem = memoryFileStore.get(cacheKey);
  if (mem) {
    try {
      await mem.slice(0, 1).arrayBuffer();
      return mem;
    } catch {
      memoryFileStore.delete(cacheKey);
    }
  }

  const fullPath = `${ADS_CACHE_PREFIX}${encodeURIComponent(cacheKey)}`;
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await caches.open(ADS_CACHE_NAME);
      const resp = await cache.match(fullPath);
      if (resp) {
        const cachedAt = Number(resp.headers.get('x-cached-at') || 0);
        if (!cachedAt || Date.now() - cachedAt <= AD_DRAFT_TTL_MS) {
          const buf = await resp.arrayBuffer();
          const name = decodeURIComponent(resp.headers.get('x-file-name') || 'ad-media.bin');
          const type = resp.headers.get('content-type') || 'application/octet-stream';
          const file = new File([buf], name, { type, lastModified: Date.now() });
          memoryFileStore.set(cacheKey, file);
          return file;
        }
      }
    } catch {
      /* fallback to IDB */
    }
  }

  const fromIdb = await getFileFromIdb(cacheKey);
  if (fromIdb) {
    memoryFileStore.set(cacheKey, fromIdb);
    return fromIdb;
  }
  return null;
}

export async function removeCachedAdFile(cacheKey: string | null | undefined): Promise<void> {
  if (!cacheKey) return;
  memoryFileStore.delete(cacheKey);
  const fullPath = `${ADS_CACHE_PREFIX}${encodeURIComponent(cacheKey)}`;
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await caches.open(ADS_CACHE_NAME);
      await cache.delete(fullPath);
    } catch {
      /* ignore */
    }
  }
  await deleteFileFromIdb(cacheKey);
}

async function compressLargeAdImage(detachedFile: File): Promise<File> {
  if (detachedFile.size <= AD_MAX_IMAGE_BYTES || detachedFile.type === 'image/gif' || detachedFile.type === 'image/svg+xml') {
    return detachedFile;
  }
  if (typeof window === 'undefined') return detachedFile;

  const objUrl = URL.createObjectURL(detachedFile);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Please re-pick image from Downloads'));
      el.src = objUrl;
    });

    const origW = img.naturalWidth || img.width || 1280;
    const origH = img.naturalHeight || img.height || 1280;
    const baseName = (detachedFile.name || 'ad-image').replace(/\.[^.]+$/, '') || 'ad-image';

    const attempts: Array<{ maxEdge: number; quality: number }> = [
      { maxEdge: 1600, quality: 0.82 },
      { maxEdge: 1280, quality: 0.72 },
      { maxEdge: 1080, quality: 0.6 },
      { maxEdge: 880, quality: 0.48 },
    ];

    let bestBlob: Blob | null = null;
    for (const step of attempts) {
      const longest = Math.max(origW, origH);
      const scale = longest > step.maxEdge ? step.maxEdge / longest : 1;
      const w = Math.max(1, Math.round(origW * scale));
      const h = Math.max(1, Math.round(origH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, w, h);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', step.quality)
      );
      if (blob) {
        bestBlob = blob;
        if (blob.size < AD_TARGET_COMPRESSED_BYTES) {
          return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
        }
      }
    }

    if (bestBlob && bestBlob.size < detachedFile.size) {
      return new File([bestBlob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
    }
    return detachedFile;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

async function readVideoDurationSeconds(detachedFile: File): Promise<number> {
  if (typeof window === 'undefined') return 0;
  const url = URL.createObjectURL(detachedFile);
  try {
    return await new Promise<number>((resolve, reject) => {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      const timer = setTimeout(() => reject(new Error('Could not read video file.')), 10_000);
      vid.onloadedmetadata = () => {
        clearTimeout(timer);
        const dur = Number.isFinite(vid.duration) ? vid.duration : 0;
        resolve(dur);
      };
      vid.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Could not read video file.'));
      };
      vid.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function cacheAndPrepareAdMedia(
  pickedFile: File,
  slot: 'bundle' | 'push',
  maxVideoSeconds = AD_MAX_VIDEO_SECONDS
): Promise<CachedMediaResult> {
  const mime = String(pickedFile.type || '').toLowerCase();
  const name = pickedFile.name || (mime.startsWith('video/') ? 'ad-video.mp4' : 'ad-image.jpg');
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(name);
  const isVideo = !isImage && (mime.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/i.test(name));

  if (!isImage && !isVideo) {
    throw new Error('Please upload an image or a video (max 45 seconds).');
  }

  // Immediately copy external URI / Cloud / Google Photos bytes into ViMore's own memory
  let buffer: ArrayBuffer;
  try {
    buffer = await readFileBytes(pickedFile);
  } catch {
    throw new Error('Please re-pick image from Downloads');
  }
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('Please re-pick image from Downloads');
  }

  let localFile = new File([buffer], name, {
    type: pickedFile.type || (isImage ? 'image/jpeg' : 'video/mp4'),
    lastModified: Date.now(),
  });

  let duration = 0;
  if (isImage) {
    localFile = await compressLargeAdImage(localFile);
  } else {
    const rawDuration = await readVideoDurationSeconds(localFile);
    if (rawDuration > maxVideoSeconds) {
      throw new Error(
        `Video must be ${maxVideoSeconds} seconds or less. Yours is ${Math.round(rawDuration)}s.`
      );
    }
    duration = Math.round(rawDuration);
  }

  const cacheKey = `${slot}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await storeInAdCache(cacheKey, localFile);

  return {
    file: localFile,
    previewUrl: URL.createObjectURL(localFile),
    mediaType: isImage ? 'image' : 'video',
    duration,
    cacheKey,
  };
}

export async function ensureReadableAdFile(
  file: File | null,
  cacheKey: string | null | undefined
): Promise<File> {
  if (file) {
    try {
      const probe = await readFileBytes(file.slice(0, Math.min(64, Math.max(1, file.size))));
      if (probe.byteLength > 0) {
        return file;
      }
    } catch {
      /* fall through to cache rehydration */
    }
  }

  const cached = await loadCachedAdFile(cacheKey);
  if (cached) {
    return cached;
  }

  throw new Error('Please re-pick image from Downloads');
}

export function saveAdDraft(draft: Omit<AdFormDraft, 'savedAt'>): void {
  const payload: AdFormDraft = { ...draft, savedAt: Date.now() };
  memoryDraft = payload;
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(payload);
  try {
    sessionStorage.setItem(ADS_DRAFT_STORAGE_KEY, serialized);
  } catch { /* ignore */ }
  try {
    localStorage.setItem(ADS_DRAFT_STORAGE_KEY, serialized);
  } catch { /* ignore */ }
}

export function loadAdDraft(): AdFormDraft | null {
  if (memoryDraft && Date.now() - memoryDraft.savedAt <= AD_DRAFT_TTL_MS) {
    return memoryDraft;
  }
  if (typeof window === 'undefined') return null;

  for (const store of [sessionStorage, localStorage]) {
    try {
      const raw = store.getItem(ADS_DRAFT_STORAGE_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as AdFormDraft;
      if (parsed && typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt <= AD_DRAFT_TTL_MS) {
        memoryDraft = parsed;
        return parsed;
      }
    } catch { /* ignore */ }
  }
  return null;
}

export function clearAdDraft(): void {
  memoryDraft = null;
  if (typeof window === 'undefined') return;
  try { sessionStorage.removeItem(ADS_DRAFT_STORAGE_KEY); } catch {}
  try { localStorage.removeItem(ADS_DRAFT_STORAGE_KEY); } catch {}
}

export async function verifyAdMediaUrlLoads(
  url: string,
  mediaType: 'image' | 'video'
): Promise<void> {
  const clean = String(url || '').trim();
  const lower = clean.toLowerCase();
  if (
    !clean ||
    /^(file|content|blob|data|ph|assets-library|filesystem):/i.test(lower) ||
    (!clean.startsWith('/api/file/') && !/^https?:\/\//i.test(lower))
  ) {
    throw new Error('Upload failed, please re-pick from Downloads');
  }

  if (typeof window === 'undefined') return;

  // Verify the server actually serves the file cleanly (200 OK)
  const probeUrl = clean.includes('?') ? `${clean}&_verify=1` : `${clean}?_verify=1`;
  try {
    const res = await fetch(clean, { method: 'GET', cache: 'no-store' });
    if (!res.ok) {
      console.error('Image failed to load', { url: clean, status: res.status });
      throw new Error('Upload failed, please re-pick from Downloads');
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json') || ct.includes('text/html')) {
      console.error('Image failed to load', { url: clean, contentType: ct });
      throw new Error('Upload failed, please re-pick from Downloads');
    }
  } catch (err) {
    console.error('Image failed to load', { url: clean, err });
    throw new Error('Upload failed, please re-pick from Downloads');
  }

  if (mediaType === 'image') {
    await new Promise<void>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = window.setTimeout(() => {
        console.error('Image failed to load', { url: clean, reason: 'timeout' });
        reject(new Error('Upload failed, please re-pick from Downloads'));
      }, 15_000);
      img.onload = () => {
        window.clearTimeout(timer);
        if ((img.naturalWidth || 0) > 0 && (img.naturalHeight || 0) > 0) {
          resolve();
        } else {
          console.error('Image failed to load', { url: clean, reason: 'zero-dimensions' });
          reject(new Error('Upload failed, please re-pick from Downloads'));
        }
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        console.error('Image failed to load', { url: clean, reason: 'img-onerror' });
        reject(new Error('Upload failed, please re-pick from Downloads'));
      };
      img.src = probeUrl;
    });
  } else {
    await new Promise<void>((resolve, reject) => {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.muted = true;
      vid.playsInline = true;
      const timer = window.setTimeout(() => {
        console.error('Image failed to load', { url: clean, reason: 'video-timeout' });
        reject(new Error('Upload failed, please re-pick from Downloads'));
      }, 15_000);
      vid.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      vid.onerror = () => {
        window.clearTimeout(timer);
        console.error('Image failed to load', { url: clean, reason: 'video-onerror' });
        reject(new Error('Upload failed, please re-pick from Downloads'));
      };
      vid.src = clean;
    });
  }
}

