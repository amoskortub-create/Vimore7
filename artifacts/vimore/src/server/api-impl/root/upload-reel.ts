import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile, isValidFileId } from '@/lib/server-helpers';

const ALLOWED_VISIBILITIES = new Set(['public', 'followers', 'friends', 'private']);

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const videoFileId = String(body.videoFileId || '').trim();
    const coverFileId = body.coverFileId ? String(body.coverFileId).trim() : '';

    if (!isValidFileId(videoFileId)) {
      return NextResponse.json({ error: 'Valid videoFileId is required' }, { status: 400 });
    }
    if (coverFileId && !isValidFileId(coverFileId)) {
      return NextResponse.json({ error: 'Invalid coverFileId' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const rawVisibility = String(body.visibility || 'public').trim().toLowerCase();
    const visibility = ALLOWED_VISIBILITIES.has(rawVisibility) ? rawVisibility : 'public';
    const rawDuration = Number(body.totalDuration || 0);
    const duration = Number.isFinite(rawDuration) ? Math.max(0, Math.min(7200, Math.round(rawDuration))) : 0;
    const rawEffect = String(body.effect || '').trim().slice(0, 50);

    const sound = body.selectedSound && typeof body.selectedSound === 'object' ? body.selectedSound : null;
    const rawSoundId = sound?.fileId || sound?.id ? String(sound.fileId || sound.id).trim().slice(0, 36) : '';
    const rawSoundTitle = sound?.title || sound?.name ? String(sound.title || sound.name).trim().slice(0, 128) : '';
    const rawSoundArtist = sound?.artist ? String(sound.artist).trim().slice(0, 128) : '';
    const rawSoundStart = Number(sound?.startTime ?? 0);

    const corePayload: Record<string, any> = {
      user_id: session.authUser.$id,
      type: 'reel',
      content: String(body.caption || '').trim().slice(0, 5000),
      media_url: videoFileId,
      video_id: videoFileId,
      comments_disabled: body.allowComments === false,
      likes_count: 0,
      unlikes_count: 0,
      comments_count: 0,
      shares_count: 0,
      views_count: 0,
      is_locked: false,
      is_boosted: false,
      boost_current_views: 0,
    };

    const fullPayload: Record<string, any> = {
      ...corePayload,
      duration,
      visibility,
      allow_duet: body.allowDuet !== false,
      allow_downloads: body.allowDownloads !== false,
      ...(coverFileId ? { reel_cover_file_id: coverFileId } : {}),
      ...(rawEffect && rawEffect !== 'none' ? { effects_applied: [rawEffect] } : {}),
      ...(rawSoundId ? { sound_id: rawSoundId } : {}),
      ...(rawSoundTitle ? { sound_title: rawSoundTitle } : {}),
      ...(rawSoundArtist ? { sound_artist: rawSoundArtist } : {}),
      ...(Number.isFinite(rawSoundStart) && rawSoundStart > 0 ? { sound_start_time: rawSoundStart } : {}),
    };

    let postDoc: any;
    try {
      postDoc = await db.createDocument(DATABASE_ID, COL.POSTS, ID.unique(), fullPayload);
    } catch (createErr: any) {
      const msg = String(createErr?.message || '');
      if (msg.includes('Unknown attribute') || createErr?.code === 400) {
        postDoc = await db.createDocument(DATABASE_ID, COL.POSTS, ID.unique(), corePayload);
      } else {
        throw createErr;
      }
    }

    void db
      .updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
        posts_count: Number(session.profileDoc.posts_count || 0) + 1,
      })
      .catch(() => {});

    return NextResponse.json({ ok: true, postId: postDoc.$id, post: postDoc });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Reel upload failed' }, { status: 500 });
  }
}
