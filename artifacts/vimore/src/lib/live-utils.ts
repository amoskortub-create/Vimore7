export const LIVE_CATEGORIES = [
  'Just Chatting',
  'Music & Afrobeats',
  'Comedy & Skits',
  'Gaming',
  'Business & Hustle',
  'Faith & Community',
  'Beauty & Fashion',
  'Sports & News',
  'Education',
] as const;

export const LIVE_BEAUTY_FILTERS = [
  { id: 'none', label: 'Natural', css: 'none', badge: '✨' },
  { id: 'beauty', label: 'Soft Glow', css: 'brightness(1.08) contrast(0.94) saturate(1.1)', badge: '💖' },
  { id: 'dewy', label: 'Dewy Skin', css: 'brightness(1.14) saturate(1.12) contrast(0.9)', badge: '💧' },
  { id: 'warm', label: 'Sunlit', css: 'sepia(0.28) saturate(1.35) brightness(1.06)', badge: '☀️' },
  { id: 'rosegold', label: 'Rose Gold', css: 'sepia(0.22) hue-rotate(-14deg) saturate(1.3) brightness(1.06)', badge: '🌹' },
  { id: 'cool', label: 'Ice Cool', css: 'saturate(1.2) hue-rotate(190deg) brightness(1.08)', badge: '❄️' },
  { id: 'noir', label: 'Cinema B&W', css: 'grayscale(100%) contrast(1.35) brightness(0.92)', badge: '🎬' },
  { id: 'pop', label: 'Vivid Pop', css: 'contrast(1.18) saturate(1.55) brightness(1.04)', badge: '🎨' },
] as const;

export const LIVE_FACE_STICKERS = [
  { id: 'none', label: 'None', emoji: '🚫' },
  { id: 'crown', label: 'Royal Crown', emoji: '👑' },
  { id: 'shades', label: 'Star Shades', emoji: '🕶️' },
  { id: 'sparkles', label: 'Halo Glow', emoji: '✨' },
  { id: 'fire', label: 'Fire Aura', emoji: '🔥' },
  { id: 'hearts', label: 'Love Ears', emoji: '💖' },
] as const;

export const MIN_LIVE_FOLLOWERS = 1000;
export const MAX_LIVE_GUESTS = 5;
export const MAX_VIDEO_GUESTS = 2;
export const MAX_AUDIO_GUESTS = 3;
export const MAX_REPLAY_DURATION_SEC = 600; // Strictly capped at 10 minutes
export const PK_BATTLE_DURATION_SEC = 300; // 5 minutes

const PROFANITY_WORDS = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'dick', 'pussy', 'whore',
  'slut', 'cunt', 'motherfucker', 'nigger', 'faggot', 'retard', 'scammer',
];

export function filterLiveProfanity(input: string, enabled: boolean): string {
  const clean = String(input || '').trim();
  if (!enabled || !clean) return clean;
  let out = clean;
  for (const word of PROFANITY_WORDS) {
    const rx = new RegExp(`\\b${word}\\b`, 'gi');
    out = out.replace(rx, (m) => m[0] + '*'.repeat(Math.max(2, m.length - 1)));
  }
  return out;
}

export function formatLiveClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function getLiveShareUrl(username: string): string {
  const clean = String(username || '').replace(/^@/, '');
  return `https://vimore.cfd/live/${encodeURIComponent(clean)}`;
}

export interface LiveTopGifter {
  userId: string;
  username: string;
  name: string;
  avatar: string;
  totalCredits: number;
  giftCount: number;
  lastGiftId?: string;
  lastGiftName?: string;
  lastGiftEmoji?: string;
  topGiftCost?: number;
}

export function aggregateTopGifters(gifts: any[], limit = 3): LiveTopGifter[] {
  const byUser = new Map<string, LiveTopGifter>();
  for (const g of gifts || []) {
    const uid = String(g.sender_id || '');
    if (!uid) continue;
    const prev = byUser.get(uid);
    const cost = Number(g.credit_cost || 0);
    const giftId = g.gift_id ? String(g.gift_id) : undefined;
    const giftName = g.gift_name ? String(g.gift_name) : undefined;
    const giftEmoji = g.gift_emoji ? String(g.gift_emoji) : undefined;
    if (prev) {
      prev.totalCredits = Math.round((prev.totalCredits + cost) * 100) / 100;
      prev.giftCount += 1;
      if (cost >= Number(prev.topGiftCost || 0) || !prev.lastGiftName) {
        prev.topGiftCost = cost;
        if (giftId) prev.lastGiftId = giftId;
        if (giftName) prev.lastGiftName = giftName;
        if (giftEmoji) prev.lastGiftEmoji = giftEmoji;
      }
    } else {
      byUser.set(uid, {
        userId: uid,
        username: String(g.sender_username || ''),
        name: String(g.sender_name || g.sender_username || 'Supporter'),
        avatar: String(g.sender_avatar || ''),
        totalCredits: cost,
        giftCount: 1,
        lastGiftId: giftId,
        lastGiftName: giftName,
        lastGiftEmoji: giftEmoji,
        topGiftCost: cost,
      });
    }
  }
  return [...byUser.values()]
    .sort((a, b) => b.totalCredits - a.totalCredits)
    .slice(0, limit);
}

/**
 * Finds the 10-minute (<= 600s) window containing the highest total gift credits.
 * Used when a LIVE exceeds 10 minutes and the host selects "Best 10 mins with most gifts".
 */
export function computeBest10MinWindow(
  startedAtIso: string,
  gifts: Array<{ created_at?: string; $createdAt?: string; credit_cost?: number }>,
  totalDurationSec: number
): { startSec: number; endSec: number; giftCredits: number } {
  const clippedTotal = Math.max(1, Math.floor(totalDurationSec));
  if (clippedTotal <= MAX_REPLAY_DURATION_SEC) {
    const sum = gifts.reduce((acc, g) => acc + Number(g.credit_cost || 0), 0);
    return { startSec: 0, endSec: clippedTotal, giftCredits: sum };
  }

  const startMs = Date.parse(startedAtIso) || Date.now();
  const events = gifts
    .map((g) => {
      const ts = Date.parse(String(g.created_at || g.$createdAt || ''));
      const offset = Number.isFinite(ts) ? Math.max(0, Math.min(clippedTotal, (ts - startMs) / 1000)) : 0;
      return { offset, credits: Number(g.credit_cost || 0) };
    })
    .filter((e) => e.credits > 0)
    .sort((a, b) => a.offset - b.offset);

  if (events.length === 0) {
    return { startSec: 0, endSec: MAX_REPLAY_DURATION_SEC, giftCredits: 0 };
  }

  let bestCredits = -1;
  let bestStart = 0;

  let left = 0;
  let windowCredits = 0;
  for (let right = 0; right < events.length; right++) {
    windowCredits += events[right].credits;
    while (events[right].offset - events[left].offset > MAX_REPLAY_DURATION_SEC) {
      windowCredits -= events[left].credits;
      left++;
    }
    if (windowCredits > bestCredits) {
      bestCredits = windowCredits;
      const center = (events[left].offset + events[right].offset) / 2;
      bestStart = Math.max(0, Math.min(clippedTotal - MAX_REPLAY_DURATION_SEC, Math.floor(center - MAX_REPLAY_DURATION_SEC / 2)));
    }
  }

  return {
    startSec: bestStart,
    endSec: Math.min(clippedTotal, bestStart + MAX_REPLAY_DURATION_SEC),
    giftCredits: Math.max(0, bestCredits),
  };
}
