export interface RankFeedOptions {
  currentUserId?: string;
  followingIds: Set<string>;
  friendIds?: Set<string>;
  seed?: number;
}

export function computePostEngagement(doc: any): number {
  const likes = Number(doc?.likes_count ?? doc?.likes ?? 0) || 0;
  const comments = Number(doc?.comments_count ?? doc?.comments ?? 0) || 0;
  const shares = Number(doc?.shares_count ?? doc?.shares ?? 0) || 0;
  const views = Number(doc?.views_count ?? doc?.views ?? 0) || 0;
  const unlikes = Number(doc?.unlikes_count ?? doc?.unlikes ?? 0) || 0;
  return (likes * 3) + (comments * 5) + (shares * 4) + (views * 0.25) - (unlikes * 1.5);
}

function stableTieBreaker(id: string, seed: number): number {
  let h = (2166136261 ^ (seed >>> 0)) >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 10000) / 10000;
}

export function computeFeedRankScore(doc: any, opts: RankFeedOptions): number {
  const authorId = String(doc?.user_id || doc?.user?.$id || '');
  const isSelf = Boolean(opts.currentUserId && authorId === opts.currentUserId);
  const isFollowed = !isSelf && opts.followingIds.has(authorId);
  const isFriend = !isSelf && Boolean(opts.friendIds?.has(authorId));
  const engagement = computePostEngagement(doc);
  const followingBonus = (isFollowed ? 350 : 0) + (isFriend ? 120 : 0);
  const boostActive = Boolean(doc?.is_boosted || doc?.isBoosted) &&
    (!doc?.boost_expiry || new Date(doc.boost_expiry).getTime() > Date.now());
  const boostBonus = boostActive ? 25 : 0;
  return followingBonus + engagement + boostBonus;
}

export function rankFeedDocs<T extends { $id?: string }>(docs: T[], opts: RankFeedOptions): T[] {
  const seed = opts.seed ?? 1;
  const scored = docs.map((doc) => ({
    doc,
    score: computeFeedRankScore(doc, opts),
    tie: stableTieBreaker(String(doc?.$id || ''), seed),
  }));
  scored.sort((a, b) => {
    const diff = b.score - a.score;
    if (Math.abs(diff) > 1e-6) return diff;
    return b.tie - a.tie;
  });
  return scored.map((entry) => entry.doc);
}
