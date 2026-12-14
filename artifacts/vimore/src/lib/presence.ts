export const PRESENCE_TTL_MS = 90_000;

/**
 * A user is only considered online when `is_online === true` AND they have
 * sent a heartbeat (`last_seen_at`) within the active presence window (90s).
 */
export function hasFreshPresence(isOnline: unknown, lastSeenAt: unknown): boolean {
  if (isOnline !== true) return false;
  if (typeof lastSeenAt !== 'string' || !lastSeenAt.trim()) return false;
  const lastSeenMs = Date.parse(lastSeenAt);
  if (!Number.isFinite(lastSeenMs)) return false;
  const ageMs = Date.now() - lastSeenMs;
  return ageMs >= -60_000 && ageMs <= PRESENCE_TTL_MS;
}
