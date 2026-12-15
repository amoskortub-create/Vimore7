import { NextRequest, NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { BUCKET, COL, getFileUrl } from '@/lib/appwrite';
import { getAuthenticatedProfile, safeNotify } from '@/lib/server-helpers';
import { mintMtlRtcToken } from '@/lib/mtl-rtc';
import { evaluateLiveEligibility, loadLiveSnapshot, resolveLiveAvatar } from '@/lib/live-server';
import { isUserActivelyVerified } from '@/lib/verification';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = getAdminDatabases();
    const userId = session.authUser.$id;
    const profile = session.profileDoc;

    const eligibility = await evaluateLiveEligibility(db, userId, profile);
    if (!eligibility.canGoLive) {
      return NextResponse.json(
        {
          error: eligibility.message,
          reason: eligibility.reason,
          followerCount: eligibility.followerCount,
          minFollowers: eligibility.minFollowers,
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const title = String(body.title || '').trim() || `${profile.name || profile.username}'s LIVE`;
    const category = String(body.category || 'Just Chatting').trim();
    const description = String(body.description || '').trim().slice(0, 500);
    const coverFileId = String(body.coverFileId || '').trim();
    const coverUrl = coverFileId
      ? getFileUrl(BUCKET.COVERS, coverFileId)
      : String(body.coverUrl || '').trim() ||
        (profile.cover_id ? getFileUrl(BUCKET.COVERS, profile.cover_id) : resolveLiveAvatar(profile));
    const saveReplay = body.saveReplay !== false;
    const lowBandwidthMode = body.lowBandwidthMode !== false;
    const slowModeSeconds = Math.max(0, Math.min(60, Number(body.slowModeSeconds || 0)));
    const profanityFilter = body.profanityFilter !== false;

    // Close any previous dangling LIVE sessions by this host
    try {
      const existingLives = await db.listDocuments(DATABASE_ID, COL.LIVES, [
        Query.equal('host_id', userId),
        Query.equal('status', 'LIVE'),
        Query.limit(10),
      ]);
      for (const old of existingLives.documents) {
        await db.updateDocument(DATABASE_ID, COL.LIVES, old.$id, {
          status: 'ENDED',
          ended_at: new Date().toISOString(),
        }).catch(() => {});
      }
    } catch {}

    const liveId = ID.unique();
    const roomName = `vimore_live_${liveId}`;
    const nowIso = new Date().toISOString();
    const hostUsername = String(profile.username || userId);
    const hostName = String(profile.name || hostUsername);
    const hostAvatar = resolveLiveAvatar(profile);
    const hostVerified = isUserActivelyVerified(profile);

    const liveDoc = await db.createDocument(DATABASE_ID, COL.LIVES, liveId, {
      room_name: roomName,
      host_id: userId,
      host_username: hostUsername,
      host_name: hostName,
      host_avatar: hostAvatar,
      host_verified: hostVerified,
      title: title.slice(0, 140),
      category: category.slice(0, 60),
      description,
      cover_file_id: coverFileId,
      cover_url: coverUrl,
      status: 'LIVE',
      viewer_count: 0,
      peak_viewers: 0,
      total_likes: 0,
      total_gifts: 0,
      total_credits_earned: 0,
      new_followers_count: 0,
      initial_followers_count: eligibility.followerCount,
      slow_mode_seconds: slowModeSeconds,
      profanity_filter: profanityFilter,
      save_replay: saveReplay,
      replay_clip_mode: '',
      replay_post_id: '',
      low_bandwidth_mode: lowBandwidthMode,
      pk_status: 'NONE',
      pk_host_score: 0,
      pk_partner_score: 0,
      started_at: nowIso,
    });

    // Welcome comment in room
    await db.createDocument(DATABASE_ID, COL.LIVE_COMMENTS, ID.unique(), {
      live_id: liveId,
      user_id: 'system',
      username: 'vimore',
      name: 'ViMore Live',
      avatar: '',
      content: `${hostName} started a LIVE! Respect community guidelines and spread good vibes.`,
      type: 'SYSTEM',
      is_pinned: false,
      is_deleted: false,
      created_at: nowIso,
    }).catch(() => {});

    const { token, serverUrl } = await mintMtlRtcToken(roomName, userId, hostName);

    // Notify followers (non-blocking up to 200)
    let followerIds: string[] = [];
    try {
      const followersRes = await db.listDocuments(DATABASE_ID, COL.FOLLOWS, [
        Query.equal('following_id', userId),
        Query.limit(200),
      ]);
      followerIds = followersRes.documents
        .map((f: any) => String(f.follower_id || ''))
        .filter((fid: string) => Boolean(fid) && fid !== userId);

      await Promise.allSettled(
        followerIds.slice(0, 60).map((fid) =>
          safeNotify({
            user_id: fid,
            from_user_id: userId,
            from_user_name: hostName,
            from_user_avatar: hostAvatar,
            type: 'LIVE',
            title: `${hostName} is LIVE now!`,
            content: `${title} · Tap to join the stream`,
            action_href: `/live/${hostUsername}`,
          })
        )
      );
    } catch {}

    const snapshot = await loadLiveSnapshot(db, liveDoc, userId);

    return NextResponse.json({
      ok: true,
      token,
      serverUrl,
      followerIds,
      ...snapshot,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to start LIVE' }, { status: 500 });
  }
}
