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
    return out.size > 0 ? Array.from(out) : ['feed'];
  }

  const str = String(placementRaw || '').trim().toLowerCase();
  if (!str) return ['feed'];
  if (str === 'all') return [...AD_PLACEMENTS];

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
  return String(campaign?.type || '').toLowerCase() === 'video';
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

export function pickCampaignForSlot<T extends { $id?: string }>(
  campaigns: T[],
  slotOrdinal: number,
  sessionSeed: number
): T | null {
  if (!campaigns || campaigns.length === 0) return null;
  if (campaigns.length === 1) return campaigns[0];
  const idx = Math.floor(seededUnit(sessionSeed + 7919, slotOrdinal) * campaigns.length);
  return campaigns[idx % campaigns.length] ?? campaigns[0];
}
