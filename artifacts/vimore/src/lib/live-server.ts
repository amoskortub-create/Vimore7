import 'server-only';
import { Query, type Databases } from 'node-appwrite';
import { DATABASE_ID } from './appwrite-server';
import { COL, BUCKET, getFileUrl } from './appwrite';
import { aggregateTopGifters, MIN_LIVE_FOLLOWERS } from './live-utils';

export function resolveLiveAvatar(doc: any): string {
  if (!doc) return '';
  if (doc.avatar_id) return getFileUrl(BUCKET.AVATARS, String(doc.avatar_id));
  return String(doc.avatar || '');
}

export async function getUserFollowerCount(
  db: Databases,
  userId: string,
  profileDoc?: any
): Promise<number> {
  try {
    const res = await db.listDocuments(DATABASE_ID, COL.FOLLOWS, [
      Query.equal('following_id', userId),
      Query.limit(1),
    ]);
    return Number(res.total || 0);
  } catch {
    const raw = profileDoc?.followers_count ?? profileDoc?.followers ?? 0;
    return Number.isFinite(Number(raw)) ? Number(raw) : 0;
  }
}

export async function getLiveGlobalSettings(db: Databases) {
  const [configRes, bypassRes, bansRes] = await Promise.allSettled([
    db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
      Query.equal('doc_type', 'CONFIG'),
      Query.limit(1),
    ]),
    db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
      Query.equal('doc_type', 'BYPASS'),
      Query.equal('status', 'ACTIVE'),
      Query.limit(200),
    ]),
    db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
      Query.equal('doc_type', 'BAN'),
      Query.equal('status', 'ACTIVE'),
      Query.limit(200),
    ]),
  ]);

  const configDoc = configRes.status === 'fulfilled' ? configRes.value.documents[0] ?? null : null;
  const testingEnabled = Boolean(configDoc?.testing_enabled);
  const bypassDocs = bypassRes.status === 'fulfilled' ? bypassRes.value.documents : [];
  const banDocs = bansRes.status === 'fulfilled' ? bansRes.value.documents : [];

  return {
    configDoc,
    testingEnabled,
    bypassDocs,
    bypassUserIds: new Set(bypassDocs.map((d: any) => String(d.target_user_id || '')).filter(Boolean)),
    banDocs,
    bannedUserIds: new Set(banDocs.map((d: any) => String(d.target_user_id || '')).filter(Boolean)),
  };
}

export async function evaluateLiveEligibility(
  db: Databases,
  userId: string,
  profileDoc: any
) {
  const role = String(profileDoc?.role || 'USER').toUpperCase();
  const isSuperAdmin = role === 'SUPER';

  const [followerCount, settings] = await Promise.all([
    getUserFollowerCount(db, userId, profileDoc),
    getLiveGlobalSettings(db),
  ]);

  const isBannedFromLive = settings.bannedUserIds.has(userId) && !isSuperAdmin;
  if (isBannedFromLive) {
    return {
      canGoLive: false,
      isBannedFromLive: true,
      followerCount,
      minFollowers: MIN_LIVE_FOLLOWERS,
      isSuperAdmin,
      testingEnabled: settings.testingEnabled,
      isBypassedUser: false,
      reason: 'banned_from_live',
      message: 'Your account is currently restricted from hosting LIVE streams.',
    };
  }

  const isBypassedUser = settings.bypassUserIds.has(userId);
  const canGoLive =
    isSuperAdmin ||
    settings.testingEnabled ||
    isBypassedUser ||
    followerCount >= MIN_LIVE_FOLLOWERS;

  return {
    canGoLive,
    isBannedFromLive: false,
    followerCount,
    minFollowers: MIN_LIVE_FOLLOWERS,
    isSuperAdmin,
    testingEnabled: settings.testingEnabled,
    isBypassedUser,
    reason: isSuperAdmin
      ? 'super_admin'
      : settings.testingEnabled
      ? 'testing_enabled'
      : isBypassedUser
      ? 'bypass'
      : followerCount >= MIN_LIVE_FOLLOWERS
      ? 'followers'
      : 'insufficient_followers',
    message: canGoLive
      ? 'Eligible to go LIVE'
      : 'You need 1,000 followers to go LIVE. Keep posting to grow!',
  };
}

export async function getRoomModerationLists(db: Databases, liveId: string) {
  try {
    const res = await db.listDocuments(DATABASE_ID, COL.LIVE_SETTINGS, [
      Query.equal('live_id', liveId),
      Query.equal('status', 'ACTIVE'),
      Query.limit(200),
    ]);
    const mutedUserIds: string[] = [];
    const blockedUserIds: string[] = [];
    for (const d of res.documents) {
      if (d.doc_type === 'ROOM_MUTE' && d.target_user_id) {
        mutedUserIds.push(String(d.target_user_id));
      } else if (d.doc_type === 'ROOM_BLOCK' && d.target_user_id) {
        blockedUserIds.push(String(d.target_user_id));
      }
    }
    return {
      mutedUserIds: [...new Set(mutedUserIds)],
      blockedUserIds: [...new Set(blockedUserIds)],
      docs: res.documents,
    };
  } catch {
    return { mutedUserIds: [], blockedUserIds: [], docs: [] };
  }
}

export async function loadLiveSnapshot(
  db: Databases,
  liveDoc: any,
  viewerUserId?: string
) {
  const liveId = liveDoc.$id;
  const [guestsRes, requestsRes, commentsRes, giftsRes, modLists, followRes, hostFollowRes] =
    await Promise.allSettled([
      db.listDocuments(DATABASE_ID, COL.LIVE_GUESTS, [
        Query.equal('live_id', liveId),
        Query.equal('status', 'ACTIVE'),
        Query.orderAsc('slot_index'),
        Query.limit(10),
      ]),
      db.listDocuments(DATABASE_ID, COL.LIVE_REQUESTS, [
        Query.equal('live_id', liveId),
        Query.equal('status', 'PENDING'),
        Query.orderAsc('created_at'),
        Query.limit(50),
      ]),
      db.listDocuments(DATABASE_ID, COL.LIVE_COMMENTS, [
        Query.equal('live_id', liveId),
        Query.equal('is_deleted', false),
        Query.orderDesc('$createdAt'),
        Query.limit(80),
      ]),
      db.listDocuments(DATABASE_ID, COL.LIVE_GIFTS, [
        Query.equal('live_id', liveId),
        Query.orderDesc('$createdAt'),
        Query.limit(200),
      ]),
      getRoomModerationLists(db, liveId),
      viewerUserId && liveDoc.host_id
        ? db.listDocuments(DATABASE_ID, COL.FOLLOWS, [
            Query.equal('follower_id', viewerUserId),
            Query.equal('following_id', liveDoc.host_id),
            Query.limit(1),
          ])
        : Promise.resolve({ total: 0, documents: [] }),
      liveDoc.host_id
        ? db.listDocuments(DATABASE_ID, COL.FOLLOWS, [
            Query.equal('following_id', liveDoc.host_id),
            Query.limit(1),
          ])
        : Promise.resolve({ total: 0, documents: [] }),
    ]);

  const guests =
    guestsRes.status === 'fulfilled'
      ? guestsRes.value.documents.filter((g: any) => String(g.user_id || '') !== String(liveDoc.host_id || ''))
      : [];
  const requests =
    requestsRes.status === 'fulfilled'
      ? requestsRes.value.documents.filter((r: any) => String(r.user_id || '') !== String(liveDoc.host_id || ''))
      : [];
  const comments =
    commentsRes.status === 'fulfilled' ? [...commentsRes.value.documents].reverse() : [];
  const gifts = giftsRes.status === 'fulfilled' ? giftsRes.value.documents : [];
  const moderation =
    modLists.status === 'fulfilled'
      ? { mutedUserIds: modLists.value.mutedUserIds, blockedUserIds: modLists.value.blockedUserIds }
      : { mutedUserIds: [], blockedUserIds: [] };

  const isFollowing =
    followRes.status === 'fulfilled' ? Number(followRes.value.total || 0) > 0 : false;
  const hostFollowerCount =
    hostFollowRes.status === 'fulfilled' ? Number(hostFollowRes.value.total || 0) : 0;

  let activePoll: any = null;
  if (liveDoc.active_poll_json) {
    try {
      activePoll = JSON.parse(String(liveDoc.active_poll_json));
    } catch {}
  }

  let activeQa: any = null;
  if (liveDoc.active_qa_json) {
    try {
      activeQa = JSON.parse(String(liveDoc.active_qa_json));
    } catch {}
  }

  // If PK battle has expired while live, compute auto-complete info for UI
  const pkEndsAtMs = liveDoc.pk_ends_at ? Date.parse(String(liveDoc.pk_ends_at)) : 0;
  const pkExpired =
    liveDoc.pk_status === 'ACTIVE' && Number.isFinite(pkEndsAtMs) && pkEndsAtMs > 0 && Date.now() >= pkEndsAtMs;

  return {
    live: {
      ...liveDoc,
      active_poll: activePoll,
      active_qa: activeQa,
      pk_expired: pkExpired,
    },
    guests,
    requests,
    comments,
    gifts: gifts.slice(0, 20),
    topGifters: aggregateTopGifters(gifts, 3),
    mutedUserIds: moderation.mutedUserIds,
    blockedUserIds: moderation.blockedUserIds,
    isFollowing,
    hostFollowerCount,
  };
}
