export type AdPlacement = 'feed' | 'reel' | 'story' | 'download';

export const AD_PLACEMENTS: readonly AdPlacement[] = ['feed', 'reel', 'story', 'download'] as const;

export const AD_PLACEMENT_META: Record<
  AdPlacement,
  { id: AdPlacement; label: string; shortLabel: string; description: string }
> = {
  feed: {
    id: 'feed',
    label: 'Home Feed',
    shortLabel: 'Feed',
    description: 'Appears in random positions on the Home Feed',
  },
  reel: {
    id: 'reel',
    label: 'Reels',
    shortLabel: 'Reels',
    description: 'Full-screen video ad at random reel intervals',
  },
  story: {
    id: 'story',
    label: 'Between Stories',
    shortLabel: 'Stories',
    description: 'Plays automatically between user stories',
  },
  download: {
    id: 'download',
    label: 'Downloads',
    shortLabel: 'Downloads',
    description: 'Shows randomly when users tap download',
  },
};

const VALID_SET = new Set<string>(AD_PLACEMENTS);

export function normalizeSinglePlacement(raw: string): AdPlacement | null {
  const token = raw.trim().toLowerCase();
  if (token === 'feed' || token === 'home' || token === 'home_feed') return 'feed';
  if (token === 'reel' || token === 'reels') return 'reel';
  if (token === 'story' || token === 'stories') return 'story';
  if (token === 'download' || token === 'downloads' || token === 'apk') return 'download';
  return null;
}

export function parsePlacements(placementRaw?: unknown): AdPlacement[] {
  if (Array.isArray(placementRaw)) {
    const out = new Set<AdPlacement>();
    for (const item of placementRaw) {
      if (typeof item === 'string') {
        const norm = normalizeSinglePlacement(item);
        if (norm) out.add(norm);
      }
    }
    return out.size > 0 ? Array.from(out) : [...AD_PLACEMENTS];
  }

  const str = String(placementRaw || '').trim().toLowerCase();
  if (!str || str === 'all') return [...AD_PLACEMENTS];

  const out = new Set<AdPlacement>();
  for (const part of str.split(/[,\s|]+/)) {
    if (!part) continue;
    if (part === 'all') return [...AD_PLACEMENTS];
    const norm = normalizeSinglePlacement(part);
    if (norm && VALID_SET.has(norm)) {
      out.add(norm);
    }
  }
  return out.size > 0 ? Array.from(out) : ['feed'];
}

/**
 * Serializes placements cleanly within Appwrite's 32-character limit
 * ('feed,reel,story,download' is 24 chars).
 */
export function serializePlacements(placementsInput: unknown): string {
  const parsed = parsePlacements(placementsInput);
  const ordered = AD_PLACEMENTS.filter((p) => parsed.includes(p));
  return ordered.length > 0 ? ordered.join(',') : 'feed';
}

export function matchesAdPlacement(campaign: any, target: AdPlacement): boolean {
  if (!campaign) return false;
  const parsed = parsePlacements(campaign.placements ?? campaign.placement);
  return parsed.includes(target);
}

export function formatPlacementLabels(placementRaw?: unknown): string {
  const parsed = parsePlacements(placementRaw);
  if (parsed.length === AD_PLACEMENTS.length) {
    return 'All Placements';
  }
  return parsed.map((p) => AD_PLACEMENT_META[p].shortLabel).join(' · ');
}

export function isCampaignActiveAndValid(campaign: any): boolean {
  if (!campaign || !campaign.is_active) return false;
  if (campaign.status && String(campaign.status).toUpperCase() === 'PAUSED') return false;
  if (campaign.expires_at) {
    const expMs = Date.parse(String(campaign.expires_at));
    if (Number.isFinite(expMs) && expMs <= Date.now()) return false;
  }
  return true;
}

export function isCampaignVideo(campaign: any): boolean {
  const type = String(campaign?.type || '').toLowerCase();
  if (type === 'video') return true;
  const mediaUrl = String(campaign?.media_url || '');
  return /\.(mp4|mov|webm|m4v)(\?|$)/i.test(mediaUrl);
}

export function seededShuffle<T>(arr: T[], seed: number): T[] {
  const result = [...arr];
  let s = seed | 0;
  for (let i = result.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    const j = (s >>> 0) % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function pickRandomCampaign<T extends { $id?: string }>(
  list: T[],
  excludeId?: string | null
): T | null {
  if (!list || list.length === 0) return null;
  if (list.length === 1) return list[0];
  const pool = excludeId ? list.filter((c) => c.$id !== excludeId) : list;
  const source = pool.length > 0 ? pool : list;
  const idx = Math.floor(Math.random() * source.length);
  return source[idx] ?? source[0];
}

const memoryDeckSeen = new Map<string, string[]>();
const memoryDeckLast = new Map<string, string>();

/**
 * Fair shuffled-deck selector for imperative ad triggers (Downloads, Between Stories).
 * Tracks seen ad IDs in sessionStorage (with in-memory fallback) so EVERY active ad
 * is shown randomly once before any ad repeats.
 */
export function pickNextFairRandomCampaign<T extends { $id?: string }>(
  list: T[],
  placementKey: AdPlacement | string
): T | null {
  if (!list || list.length === 0) return null;
  if (list.length === 1) return list[0];

  const seenStorageKey = `vm_seen_ads_${placementKey}`;
  const lastStorageKey = `vm_last_ad_${placementKey}`;

  let seenIds: string[] = memoryDeckSeen.get(seenStorageKey) || [];
  let lastId: string | null = memoryDeckLast.get(lastStorageKey) || null;

  if (typeof window !== 'undefined') {
    try {
      const rawSeen = window.sessionStorage.getItem(seenStorageKey);
      if (rawSeen) {
        const parsed = JSON.parse(rawSeen);
        if (Array.isArray(parsed)) seenIds = parsed.filter((x) => typeof x === 'string');
      }
      lastId = window.sessionStorage.getItem(lastStorageKey) || lastId;
    } catch {
      /* ignore storage errors */
    }
  }

  const seenSet = new Set(seenIds);
  let pool = list.filter((c) => c.$id && !seenSet.has(c.$id));
  let nextSeenIds = [...seenIds];

  // Start a fresh cycle once every active ad has been shown
  if (pool.length === 0) {
    nextSeenIds = [];
    const withoutLast = lastId ? list.filter((c) => c.$id !== lastId) : list;
    pool = withoutLast.length > 0 ? withoutLast : list;
  }

  const picked = pool[Math.floor(Math.random() * pool.length)] ?? list[0];
  const pickedId = picked?.$id;

  if (pickedId) {
    const updatedSeen = [...nextSeenIds.filter((id) => id !== pickedId), pickedId];
    memoryDeckSeen.set(seenStorageKey, updatedSeen);
    memoryDeckLast.set(lastStorageKey, pickedId);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(seenStorageKey, JSON.stringify(updatedSeen));
        window.sessionStorage.setItem(lastStorageKey, pickedId);
      } catch {
        /* ignore storage errors */
      }
    }
  }

  return picked;
}

/**
 * Shared randomized injection schedule used by BOTH Home Feed and Reels
 * so ads appear at matching organic randomized slots per session instead of
 * a fixed modulo pattern.
 */
function seededUnit(seed: number, step: number): number {
  let x = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(step + 1, 0xc2b2ae35)) | 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function buildRandomAdSlots(
  totalOrganicItems: number,
  sessionSeed: number,
  minGap = 2,
  maxGap = 5
): Set<number> {
  const slots = new Set<number>();
  if (totalOrganicItems < minGap) return slots;

  let step = 0;
  let cursor = minGap + Math.floor(seededUnit(sessionSeed, step) * (maxGap - minGap + 1));
  while (cursor <= totalOrganicItems) {
    slots.add(cursor);
    step += 1;
    const gap = minGap + Math.floor(seededUnit(sessionSeed, step + 101) * (maxGap - minGap + 1));
    cursor += Math.max(minGap, gap);
  }
  return slots;
}

/**
 * Fair shuffled-deck slot selector: cycles through a randomly shuffled deck of ALL
 * active campaigns before repeating any campaign, and avoids back-to-back repeats
 * across cycle boundaries.
 */
export function pickCampaignForSlot<T extends { $id?: string }>(
  campaigns: T[],
  slotOrdinal: number,
  sessionSeed: number
): T | null {
  if (!campaigns || campaigns.length === 0) return null;
  if (campaigns.length === 1) return campaigns[0];

  const len = campaigns.length;
  const cycle = Math.floor(slotOrdinal / len);
  const offset = slotOrdinal % len;

  const deck = seededShuffle(campaigns, sessionSeed + cycle * 10007 + 7919);

  if (cycle > 0 && offset === 0) {
    const prevDeck = seededShuffle(campaigns, sessionSeed + (cycle - 1) * 10007 + 7919);
    const prevLastId = prevDeck[len - 1]?.$id;
    if (prevLastId && deck[0]?.$id === prevLastId) {
      [deck[0], deck[1]] = [deck[1], deck[0]];
    }
  }

  return deck[offset] ?? campaigns[0];
}
