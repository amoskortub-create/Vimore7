import 'server-only';
import crypto from 'node:crypto';
import { ID, Query, type Databases } from 'node-appwrite';
import { COL } from './appwrite';
import { DATABASE_ID, getAdminDatabases } from './appwrite-server';
import {
  computeNetworkAdStatus,
  isAdMediaVideo,
  isLocalDeviceUri,
  isValidServerAdMediaUrl,
  matchesTargetApp,
  normalizeAppToken,
  sanitizeDestinationUrl,
  type NetworkAdType,
} from './ads-network-shared';

/**
 * ViMore Ads Network — Other App Developer Usage
 *
 * ```js
 * // 1. Fetch ad
 * const res = await fetch('https://vimore.cfd/api/ads/next?type=popup&app=AudioWave&user_id=123');
 * // 2. If ad exists, show fullscreen pop-up after show_after_sec
 * // 3. After 3 sec visible, call POST /api/ads/view
 * // 4. On tap, call POST /api/ads/click, then open destination_url
 * ```
 */

const ACTIVE_ADS_CACHE_TTL_MS = 30_000;
const DEDUPE_WINDOW_MS = 60 * 60 * 1000;
const CLICK_RATE_WINDOW_MS = 60 * 1000;
const CLICK_RATE_MAX_PER_MIN = 20;

export interface NetworkAdDoc {
  $id: string;
  $createdAt?: string;
  user_id: string;
  username?: string;
  ad_type: NetworkAdType;
  title: string;
  description: string;
  image_url?: string;
  image_id?: string;
  destination_type: string;
  destination_value?: string;
  destination_url: string;
  button_text: string;
  target_apps: string;
  when_to_show?: string;
  when_to_show_value?: string;
  frequency?: string;
  frequency_value?: string;
  show_after_sec?: number;
  close_after_sec?: number;
  days: number;
  credits_per_day: number;
  credits_spent: number;
  status: string;
  is_active: boolean;
  views_count: number;
  clicks_count: number;
  views_by_app_json?: string;
  clicks_by_app_json?: string;
  starts_at?: string;
  expires_at: string;
  last_served_at?: string;
  created_at?: string;
}

interface ActiveAdsCacheEntry {
  docs: NetworkAdDoc[];
  cachedAt: number;
}

let schemaReadyPromise: Promise<boolean> | null = null;
let activeAdsCache: ActiveAdsCacheEntry | null = null;

const recentEventCache = new Map<string, number>();
const deviceClickTimestamps = new Map<string, number[]>();

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function userAdStateDocId(userId: string): string {
  return `uas_${sha256Hex(userId).slice(0, 30)}`;
}

export function invalidateAdsNetworkCache(): void {
  activeAdsCache = null;
}

function isInternalBindHost(host: string): boolean {
  const lower = host.toLowerCase();
  return (
    !lower ||
    lower.startsWith('0.0.0.0') ||
    lower.startsWith('127.0.0.1') ||
    lower.startsWith('localhost')
  );
}

export function getPublicRequestOrigin(
  headers: { get(name: string): string | null },
  fallbackOrigin?: string
): string {
  const forwardedHost = (headers.get('x-forwarded-host') || '').split(',')[0]?.trim();
  const hostHeader = (headers.get('host') || '').split(',')[0]?.trim();
  const rawHost = forwardedHost || hostHeader;

  if (rawHost && !isInternalBindHost(rawHost)) {
    const forwardedProto = (headers.get('x-forwarded-proto') || '').split(',')[0]?.trim().toLowerCase();
    const proto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : 'https';
    return `${proto}://${rawHost}`;
  }

  const envOrigin = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '').trim().replace(/\/$/, '');
  if (envOrigin && /^https?:\/\//i.test(envOrigin)) {
    try {
      const parsed = new URL(envOrigin);
      if (!isInternalBindHost(parsed.host)) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid env URL
    }
  }

  if (fallbackOrigin && /^https?:\/\//i.test(fallbackOrigin)) {
    try {
      const parsed = new URL(fallbackOrigin);
      if (!isInternalBindHost(parsed.host)) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid fallback
    }
  }

  if (rawHost && !rawHost.startsWith('0.0.0.0')) {
    return `http://${rawHost}`;
  }

  return 'https://vimore.cfd';
}

function toSameOriginFilePath(rawUrl: string): string | null {
  const proxyMatch = rawUrl.match(/\/api\/file\/([^/]+)\/([^/?#]+)(\?[^#]*)?/i);
  if (proxyMatch) {
    return `/api/file/${encodeURIComponent(decodeURIComponent(proxyMatch[1]))}/${encodeURIComponent(decodeURIComponent(proxyMatch[2]))}${proxyMatch[3] || ''}`;
  }
  const appwriteMatch = rawUrl.match(/\/storage\/buckets\/([^/]+)\/files\/([^/?#]+)/i);
  if (appwriteMatch) {
    return `/api/file/${encodeURIComponent(decodeURIComponent(appwriteMatch[1]))}/${encodeURIComponent(decodeURIComponent(appwriteMatch[2]))}`;
  }
  return null;
}

export function normalizeExternalUrl(
  rawUrl: string | undefined | null,
  origin: string,
  options?: { keepRelative?: boolean }
): string {
  const val = String(rawUrl || '').trim();
  if (!val) return '';

  const internalFilePath = toSameOriginFilePath(val);
  if (internalFilePath) {
    if (options?.keepRelative) {
      return internalFilePath;
    }
    return `${origin.replace(/\/$/, '')}${internalFilePath}`;
  }

  if (val.startsWith('/')) {
    return options?.keepRelative ? val : `${origin.replace(/\/$/, '')}${val}`;
  }
  return val;
}

export function resolveCanonicalServerMediaUrl(
  rawUrl: unknown,
  origin: string,
  mediaType?: 'image' | 'video'
): string {
  const val = String(rawUrl || '').trim();
  if (!val || isLocalDeviceUri(val) || !isValidServerAdMediaUrl(val)) {
    return '';
  }
  let resolved = normalizeExternalUrl(val, origin, { keepRelative: false });
  if (!resolved || isLocalDeviceUri(resolved)) return '';
  if (mediaType === 'video' && !/media_type=video/i.test(resolved)) {
    resolved += resolved.includes('?') ? '&media_type=video' : '?media_type=video';
  }
  return resolved.slice(0, 2000);
}

export function parseCountMap(jsonRaw: unknown): Record<string, number> {
  if (!jsonRaw || typeof jsonRaw !== 'string') return {};
  try {
    const parsed = JSON.parse(jsonRaw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (k && Number.isFinite(n) && n >= 0) {
        out[k] = Math.floor(n);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function sanitizeAppName(raw: unknown): string {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9 _.-]/g, '').slice(0, 64);
  return clean || 'Unknown';
}

export async function ensureAdsNetworkSchema(db: Databases): Promise<boolean> {
  if (schemaReadyPromise) {
    return schemaReadyPromise;
  }

  schemaReadyPromise = (async () => {
    try {
      const ensureSingle = async (
        collectionId: string,
        name: string,
        attrs: Array<() => Promise<unknown>>,
        indexes: Array<[string, any, string[], string[]]>
      ) => {
        let createdNew = false;
        try {
          await db.getCollection(DATABASE_ID, collectionId);
        } catch (err: any) {
          if (err?.code !== 404) throw err;
          await db.createCollection(DATABASE_ID, collectionId, name, [], false, true);
          createdNew = true;
        }

        if (createdNew) {
          for (const create of attrs) {
            try {
              await create();
            } catch (e: any) {
              if (e?.code !== 409) throw e;
            }
          }

          const deadline = Date.now() + 30_000;
          while (Date.now() < deadline) {
            const col = await db.getCollection(DATABASE_ID, collectionId);
            const allReady = (col.attributes || []).every((a: any) => a.status === 'available');
            if (allReady) break;
            await new Promise((r) => setTimeout(r, 500));
          }

          for (const [key, type, fields, orders] of indexes) {
            try {
              await db.createIndex(DATABASE_ID, collectionId, key, type, fields, orders);
            } catch {
              // ignore duplicate index
            }
          }
        }
      };

      await ensureSingle(
        COL.ADS_NETWORK,
        'Ads Network',
        [
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'user_id', 36, true),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'username', 64, false),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'ad_type', 24, true),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'title', 100, true),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'description', 256, true),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'image_url', 2000, false),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'image_id', 64, false),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'destination_type', 24, false, 'url'),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'destination_value', 512, false),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'destination_url', 1000, true),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'button_text', 32, false, 'Learn More'),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'target_apps', 512, false, 'All Apps'),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'when_to_show', 32, false, 'on_app_open'),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'when_to_show_value', 64, false),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'frequency', 32, false, 'once_per_day'),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'frequency_value', 64, false),
          () => db.createIntegerAttribute(DATABASE_ID, COL.ADS_NETWORK, 'show_after_sec', false, 0, 3600, 0),
          () => db.createIntegerAttribute(DATABASE_ID, COL.ADS_NETWORK, 'close_after_sec', false, 5, 300, 5),
          () => db.createIntegerAttribute(DATABASE_ID, COL.ADS_NETWORK, 'days', false, 1, 90, 1),
          () => db.createIntegerAttribute(DATABASE_ID, COL.ADS_NETWORK, 'credits_per_day', false, 0, 100000, 50),
          () => db.createIntegerAttribute(DATABASE_ID, COL.ADS_NETWORK, 'credits_spent', false, 0, 10000000, 0),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'status', 16, false, 'ACTIVE'),
          () => db.createBooleanAttribute(DATABASE_ID, COL.ADS_NETWORK, 'is_active', false, true),
          () => db.createIntegerAttribute(DATABASE_ID, COL.ADS_NETWORK, 'views_count', false, 0, undefined, 0),
          () => db.createIntegerAttribute(DATABASE_ID, COL.ADS_NETWORK, 'clicks_count', false, 0, undefined, 0),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'views_by_app_json', 2000, false, '{}'),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'clicks_by_app_json', 2000, false, '{}'),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'starts_at', 40, false),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'expires_at', 40, true),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'last_served_at', 40, false),
          () => db.createStringAttribute(DATABASE_ID, COL.ADS_NETWORK, 'created_at', 40, false),
        ],
        [
          ['idx_an_user_id', 'key', ['user_id'], ['ASC']],
          ['idx_an_active_type', 'key', ['is_active', 'ad_type'], ['ASC', 'ASC']],
          ['idx_an_expires_at', 'key', ['expires_at'], ['ASC']],
        ]
      );

      await ensureSingle(
        COL.AD_NETWORK_EVENTS,
        'Ad Network Events',
        [
          () => db.createStringAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'ad_id', 64, true),
          () => db.createStringAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'event_type', 16, true),
          () => db.createStringAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'app_name', 64, true),
          () => db.createStringAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'viewer_key', 128, true),
          () => db.createStringAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'user_id', 128, false),
          () => db.createStringAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'device_id', 128, false),
          () => db.createIntegerAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'shown_for_sec', false, 0, 86400, 0),
          () => db.createIntegerAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'created_at_ms', true),
          () => db.createStringAttribute(DATABASE_ID, COL.AD_NETWORK_EVENTS, 'created_at', 40, false),
        ],
        [
          ['idx_ane_dedupe', 'key', ['ad_id', 'event_type', 'viewer_key', 'created_at_ms'], ['ASC', 'ASC', 'ASC', 'DESC']],
          ['idx_ane_ad_id', 'key', ['ad_id'], ['ASC']],
        ]
      );

      await ensureSingle(
        COL.USER_AD_STATES,
        'User Ad States',
        [
          () => db.createStringAttribute(DATABASE_ID, COL.USER_AD_STATES, 'user_id', 64, true),
          () => db.createIntegerAttribute(DATABASE_ID, COL.USER_AD_STATES, 'last_push_ad_shown_at', false, 0, undefined, 0),
          () => db.createStringAttribute(DATABASE_ID, COL.USER_AD_STATES, 'last_push_ad_id', 64, false),
          () => db.createStringAttribute(DATABASE_ID, COL.USER_AD_STATES, 'updated_at', 40, false),
        ],
        [['idx_uas_user_id', 'key', ['user_id'], ['ASC']]]
      );

      return true;
    } catch {
      schemaReadyPromise = null;
      return false;
    }
  })();

  return schemaReadyPromise;
}

export async function getActiveNetworkAdsCached(db: Databases): Promise<NetworkAdDoc[]> {
  const now = Date.now();
  if (activeAdsCache && now - activeAdsCache.cachedAt < ACTIVE_ADS_CACHE_TTL_MS) {
    return activeAdsCache.docs.filter((doc) => computeNetworkAdStatus(doc) === 'Active');
  }

  await ensureAdsNetworkSchema(db);
  const res = await db.listDocuments(DATABASE_ID, COL.ADS_NETWORK, [
    Query.equal('is_active', true),
    Query.limit(200),
  ]);

  const docs = (res.documents as unknown as NetworkAdDoc[]).filter(
    (doc) => computeNetworkAdStatus(doc) === 'Active'
  );
  activeAdsCache = { docs, cachedAt: now };
  return docs;
}

function buildViewerKey(userId?: string, deviceId?: string, ip?: string): string {
  const uid = String(userId || '').trim().slice(0, 96);
  const did = String(deviceId || '').trim().slice(0, 96);
  const raw = uid ? `u:${uid}` : did ? `d:${did}` : `ip:${String(ip || '0.0.0.0').slice(0, 64)}`;
  return sha256Hex(raw).slice(0, 48);
}

async function hasRecentEventInDb(
  db: Databases,
  adId: string,
  eventType: 'view' | 'click',
  viewerKey: string,
  cutoffMs: number
): Promise<boolean> {
  const memKey = `${adId}:${eventType}:${viewerKey}`;
  const memTs = recentEventCache.get(memKey);
  if (memTs && memTs >= cutoffMs) {
    return true;
  }

  try {
    const existing = await db.listDocuments(DATABASE_ID, COL.AD_NETWORK_EVENTS, [
      Query.equal('ad_id', adId),
      Query.equal('event_type', eventType),
      Query.equal('viewer_key', viewerKey),
      Query.greaterThanEqual('created_at_ms', cutoffMs),
      Query.limit(1),
    ]);
    if (existing.documents.length > 0) {
      const ts = Number((existing.documents[0] as any).created_at_ms || Date.now());
      recentEventCache.set(memKey, ts);
      return true;
    }
  } catch {
    // Fallback to in-memory check only
  }

  return false;
}

export async function selectNextNetworkAd(params: {
  type: 'popup' | 'push';
  app: string;
  userId?: string;
  origin: string;
}) {
  const appToken = normalizeAppToken(params.app);

  // CORE RULE: Fullscreen Pop-up Ads must NEVER be served to ViMore app itself
  if (params.type === 'popup' && appToken === 'vimore') {
    return null;
  }

  const db = getAdminDatabases();
  const activeAds = await getActiveNetworkAdsCached(db);
  const nowMs = Date.now();

  const desiredType: NetworkAdType =
    params.type === 'popup'
      ? 'popup_api'
      : appToken === 'vimore'
      ? 'push_vimore'
      : 'push_api';

  const candidates = activeAds.filter((ad) => {
    if (ad.ad_type !== desiredType) return false;
    if (ad.starts_at) {
      const startMs = Date.parse(ad.starts_at);
      if (Number.isFinite(startMs) && startMs > nowMs) return false;
    }
    if (desiredType !== 'push_vimore') {
      if (!matchesTargetApp(ad.target_apps, params.app)) return false;
    }
    const safeDest = sanitizeDestinationUrl(ad.destination_url);
    if (!safeDest) return false;
    if (desiredType === 'popup_api' && !String(ad.image_url || '').trim()) return false;
    return true;
  });

  if (candidates.length === 0) {
    return null;
  }

  const sorted = [...candidates].sort((a, b) => {
    const viewDiff = (Number(a.views_count) || 0) - (Number(b.views_count) || 0);
    if (viewDiff !== 0) return viewDiff;
    const aServed = a.last_served_at ? Date.parse(a.last_served_at) : 0;
    const bServed = b.last_served_at ? Date.parse(b.last_served_at) : 0;
    return aServed - bServed;
  });

  let picked = sorted[0];

  const cleanUserId = String(params.userId || '').trim();
  if (cleanUserId && sorted.length > 1) {
    const viewerKey = buildViewerKey(cleanUserId);
    const cutoff = nowMs - DEDUPE_WINDOW_MS;
    const unseen = sorted.find((c) => {
      const memTs = recentEventCache.get(`${c.$id}:view:${viewerKey}`);
      return !memTs || memTs < cutoff;
    });
    if (unseen) {
      picked = unseen;
    }
  }

  picked.last_served_at = new Date(nowMs).toISOString();

  const rawImage =
    String(picked.image_url || '').trim() ||
    (picked.image_id ? `/api/file/post_media/${encodeURIComponent(picked.image_id)}` : '');
  const resolvedImageUrl = normalizeExternalUrl(rawImage, params.origin, {
    keepRelative: appToken === 'vimore',
  });
  const resolvedDest = sanitizeDestinationUrl(picked.destination_url);
  const resolvedDestinationUrl =
    appToken === 'vimore' && resolvedDest.startsWith('https://vimore.cfd/')
      ? resolvedDest.replace('https://vimore.cfd', '')
      : resolvedDest.startsWith('/')
      ? normalizeExternalUrl(resolvedDest, params.origin, { keepRelative: appToken === 'vimore' })
      : resolvedDest;

  return {
    ad_id: picked.$id,
    ad_type: picked.ad_type,
    title: picked.title,
    description: picked.description,
    image_url: resolvedImageUrl,
    media_type: isAdMediaVideo(resolvedImageUrl) ? ('video' as const) : ('image' as const),
    button_text: picked.button_text || 'Learn More',
    destination_url: resolvedDestinationUrl,
    show_after_sec: Number(picked.show_after_sec ?? 0),
    when_to_show: picked.when_to_show || 'on_app_open',
    when_to_show_value: picked.when_to_show_value || '',
    frequency: picked.frequency || 'once_per_day',
    frequency_value: picked.frequency_value || '',
    close_after_sec: Math.max(5, Number(picked.close_after_sec ?? 5)),
  };
}

export async function recordNetworkAdView(params: {
  adId: string;
  appName: string;
  userId?: string;
  deviceId?: string;
  shownForSec: number;
  ip: string;
}) {
  if (!Number.isFinite(params.shownForSec) || params.shownForSec < 3) {
    return { ok: true, counted: false, reason: 'shown_for_sec_lt_3' as const };
  }

  const db = getAdminDatabases();
  await ensureAdsNetworkSchema(db);

  const ad = (await db
    .getDocument(DATABASE_ID, COL.ADS_NETWORK, params.adId)
    .catch(() => null)) as NetworkAdDoc | null;

  if (!ad || computeNetworkAdStatus(ad) !== 'Active') {
    return { ok: false, status: 404, error: 'Ad campaign is not active' };
  }

  const appName = sanitizeAppName(params.appName);
  const nowMs = Date.now();
  const cutoffMs = nowMs - DEDUPE_WINDOW_MS;
  const viewerKey = buildViewerKey(params.userId, params.deviceId, params.ip);

  const alreadyViewed = await hasRecentEventInDb(db, params.adId, 'view', viewerKey, cutoffMs);
  if (alreadyViewed) {
    return { ok: true, counted: false, reason: 'duplicate_within_1h' as const };
  }

  recentEventCache.set(`${params.adId}:view:${viewerKey}`, nowMs);

  const nextViews = (Number(ad.views_count) || 0) + 1;
  const viewsByApp = parseCountMap(ad.views_by_app_json);
  viewsByApp[appName] = (viewsByApp[appName] || 0) + 1;

  await Promise.all([
    db.createDocument(DATABASE_ID, COL.AD_NETWORK_EVENTS, ID.unique(), {
      ad_id: params.adId,
      event_type: 'view',
      app_name: appName,
      viewer_key: viewerKey,
      user_id: String(params.userId || '').slice(0, 128),
      device_id: String(params.deviceId || '').slice(0, 128),
      shown_for_sec: Math.round(params.shownForSec),
      created_at_ms: nowMs,
      created_at: new Date(nowMs).toISOString(),
    }),
    db.updateDocument(DATABASE_ID, COL.ADS_NETWORK, params.adId, {
      views_count: nextViews,
      views_by_app_json: JSON.stringify(viewsByApp).slice(0, 2000),
      last_served_at: new Date(nowMs).toISOString(),
    }),
  ]);

  if (activeAdsCache) {
    const cachedDoc = activeAdsCache.docs.find((d) => d.$id === params.adId);
    if (cachedDoc) {
      cachedDoc.views_count = nextViews;
      cachedDoc.views_by_app_json = JSON.stringify(viewsByApp);
    }
  }

  return { ok: true, counted: true, views_count: nextViews, views_by_app: viewsByApp };
}

export async function recordNetworkAdClick(params: {
  adId: string;
  appName: string;
  userId?: string;
  deviceId?: string;
  ip: string;
}) {
  const nowMs = Date.now();
  const rateIdentity = sha256Hex(
    `${String(params.deviceId || '').trim() || 'no-dev'}:${params.ip}`
  ).slice(0, 32);

  const windowStart = nowMs - CLICK_RATE_WINDOW_MS;
  const recentClicks = (deviceClickTimestamps.get(rateIdentity) || []).filter(
    (ts) => ts >= windowStart
  );
  if (recentClicks.length >= CLICK_RATE_MAX_PER_MIN) {
    deviceClickTimestamps.set(rateIdentity, recentClicks);
    return {
      ok: false,
      status: 429,
      counted: false,
      error: 'Too many clicks detected from this device. Please wait.',
    };
  }
  recentClicks.push(nowMs);
  deviceClickTimestamps.set(rateIdentity, recentClicks);

  const db = getAdminDatabases();
  await ensureAdsNetworkSchema(db);

  const ad = (await db
    .getDocument(DATABASE_ID, COL.ADS_NETWORK, params.adId)
    .catch(() => null)) as NetworkAdDoc | null;

  if (!ad || computeNetworkAdStatus(ad) !== 'Active') {
    return { ok: false, status: 404, counted: false, error: 'Ad campaign is not active' };
  }

  const appName = sanitizeAppName(params.appName);
  const cutoffMs = nowMs - DEDUPE_WINDOW_MS;
  const viewerKey = buildViewerKey(params.userId, params.deviceId, params.ip);

  const alreadyClicked = await hasRecentEventInDb(db, params.adId, 'click', viewerKey, cutoffMs);
  if (alreadyClicked) {
    return { ok: true, counted: false, reason: 'duplicate_within_1h' as const };
  }

  recentEventCache.set(`${params.adId}:click:${viewerKey}`, nowMs);

  const nextClicks = (Number(ad.clicks_count) || 0) + 1;
  const clicksByApp = parseCountMap(ad.clicks_by_app_json);
  clicksByApp[appName] = (clicksByApp[appName] || 0) + 1;

  await Promise.all([
    db.createDocument(DATABASE_ID, COL.AD_NETWORK_EVENTS, ID.unique(), {
      ad_id: params.adId,
      event_type: 'click',
      app_name: appName,
      viewer_key: viewerKey,
      user_id: String(params.userId || '').slice(0, 128),
      device_id: String(params.deviceId || '').slice(0, 128),
      shown_for_sec: 0,
      created_at_ms: nowMs,
      created_at: new Date(nowMs).toISOString(),
    }),
    db.updateDocument(DATABASE_ID, COL.ADS_NETWORK, params.adId, {
      clicks_count: nextClicks,
      clicks_by_app_json: JSON.stringify(clicksByApp).slice(0, 2000),
    }),
  ]);

  if (activeAdsCache) {
    const cachedDoc = activeAdsCache.docs.find((d) => d.$id === params.adId);
    if (cachedDoc) {
      cachedDoc.clicks_count = nextClicks;
      cachedDoc.clicks_by_app_json = JSON.stringify(clicksByApp);
    }
  }

  return { ok: true, counted: true, clicks_count: nextClicks, clicks_by_app: clicksByApp };
}

export async function getUserLastPushAdShownAt(db: Databases, userId: string): Promise<number> {
  await ensureAdsNetworkSchema(db);
  try {
    const doc = await db.getDocument(DATABASE_ID, COL.USER_AD_STATES, userAdStateDocId(userId));
    const ts = Number((doc as any).last_push_ad_shown_at || 0);
    return Number.isFinite(ts) && ts > 0 ? ts : 0;
  } catch {
    return 0;
  }
}

export async function setUserLastPushAdShownAt(
  db: Databases,
  userId: string,
  timestampMs: number,
  lastAdId?: string
): Promise<number> {
  await ensureAdsNetworkSchema(db);
  const docId = userAdStateDocId(userId);
  const cleanTs = Math.max(0, Math.floor(timestampMs));
  const payload = {
    user_id: userId,
    last_push_ad_shown_at: cleanTs,
    last_push_ad_id: String(lastAdId || '').slice(0, 64),
    updated_at: new Date().toISOString(),
  };

  try {
    const existing = await db.getDocument(DATABASE_ID, COL.USER_AD_STATES, docId).catch(() => null);
    if (existing) {
      const prevTs = Number((existing as any).last_push_ad_shown_at || 0);
      const nextTs = Math.max(prevTs, cleanTs);
      await db.updateDocument(DATABASE_ID, COL.USER_AD_STATES, docId, {
        ...payload,
        last_push_ad_shown_at: nextTs,
      });
      return nextTs;
    }
    await db.createDocument(DATABASE_ID, COL.USER_AD_STATES, docId, payload);
    return cleanTs;
  } catch {
    return cleanTs;
  }
}

export function formatNetworkAdForDashboard(doc: NetworkAdDoc) {
  const views = Number(doc.views_count || 0);
  const clicks = Number(doc.clicks_count || 0);
  const ctr = views > 0 ? Number(((clicks / views) * 100).toFixed(2)) : 0;
  const computedStatus = computeNetworkAdStatus(doc);
  const expiresMs = Date.parse(doc.expires_at);
  const daysLeft = Number.isFinite(expiresMs)
    ? Math.max(0, Math.ceil((expiresMs - Date.now()) / 86400000))
    : 0;

  return {
    $id: doc.$id,
    kind: 'network' as const,
    ad_type: doc.ad_type,
    title: doc.title,
    description: doc.description,
    image_url: doc.image_url || '',
    media_type: isAdMediaVideo(doc.image_url) ? ('video' as const) : ('image' as const),
    destination_type: doc.destination_type,
    destination_url: doc.destination_url,
    button_text: doc.button_text,
    target_apps: doc.target_apps,
    when_to_show: doc.when_to_show || 'on_app_open',
    when_to_show_value: doc.when_to_show_value || '',
    frequency: doc.frequency || 'once_per_day',
    frequency_value: doc.frequency_value || '',
    show_after_sec: Number(doc.show_after_sec ?? 0),
    close_after_sec: Math.max(5, Number(doc.close_after_sec ?? 5)),
    days: Number(doc.days || 1),
    days_left: daysLeft,
    credits_per_day: Number(doc.credits_per_day || 50),
    credits_spent: Number(doc.credits_spent || 0),
    status: computedStatus,
    is_active: computedStatus === 'Active',
    views,
    clicks,
    ctr,
    views_by_app: parseCountMap(doc.views_by_app_json),
    clicks_by_app: parseCountMap(doc.clicks_by_app_json),
    starts_at: doc.starts_at || doc.created_at || doc.$createdAt,
    expires_at: doc.expires_at,
    created_at: doc.created_at || doc.$createdAt,
  };
}
