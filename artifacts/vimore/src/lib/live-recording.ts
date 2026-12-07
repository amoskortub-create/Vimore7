import 'server-only';
import { ID, type Databases } from 'node-appwrite';
import { BUCKET, COL } from './appwrite';
import { DATABASE_ID } from './appwrite-server';
import { MAX_REPLAY_DURATION_SEC } from './live-utils';
import { stopMtlRecording } from './mtl-rtc';
import { APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID } from './server-helpers';

const activeEgressByRoom = new Map<string, string>();
const stoppedEgressIds = new Set<string>();

export function extractEgressIdFromLiveDoc(liveDoc: any): string {
  const mode = String(liveDoc?.replay_clip_mode || '').trim();
  if (mode.startsWith('eg:')) {
    return mode.slice(3).trim();
  }
  const roomName = String(liveDoc?.room_name || '').trim();
  if (roomName && activeEgressByRoom.has(roomName)) {
    return activeEgressByRoom.get(roomName) || '';
  }
  return '';
}

export function rememberActiveEgress(roomName: string, egressId: string) {
  if (roomName && egressId) {
    activeEgressByRoom.set(roomName, egressId);
  }
}

export async function ensureStopLiveRecording(
  db: Databases,
  liveDoc: any,
  explicitMode = 'stopped_cap'
): Promise<{ stopped: boolean; egressId?: string; error?: string }> {
  const roomName = String(liveDoc?.room_name || '').trim();
  if (!roomName) return { stopped: false, error: 'Missing room_name' };

  const mode = String(liveDoc?.replay_clip_mode || '').trim();
  if (mode === 'discarded' || mode === 'mtl_saved' || mode === 'stopped_cap' || liveDoc?.replay_post_id) {
    return { stopped: true };
  }

  const egressId = extractEgressIdFromLiveDoc(liveDoc);
  if (!egressId && mode !== 'recording') {
    return { stopped: false };
  }
  if (egressId && stoppedEgressIds.has(egressId)) {
    return { stopped: true, egressId };
  }

  const res = await stopMtlRecording({
    roomName,
    ...(egressId ? { egressId } : {}),
  }).catch((err: any) => ({ ok: false, error: err?.message || 'Stop failed' }));

  if (egressId) stoppedEgressIds.add(egressId);
  activeEgressByRoom.delete(roomName);

  await db
    .updateDocument(DATABASE_ID, COL.LIVES, liveDoc.$id, {
      replay_clip_mode: explicitMode.slice(0, 32),
    })
    .catch(() => {});

  return { stopped: Boolean(res.ok), egressId: egressId || undefined, error: res.error };
}

export async function uploadBufferToAppwriteBucket(params: {
  bucketId: string;
  buffer: Buffer;
  filename: string;
  mimeType: string;
}): Promise<string> {
  const apiKey = process.env.APPWRITE_API_KEY || '';
  if (!apiKey) {
    throw new Error('APPWRITE_API_KEY is not configured for storage upload.');
  }
  if (!params.buffer || params.buffer.byteLength === 0) {
    throw new Error('Cannot upload empty file buffer.');
  }

  const safeName = (params.filename || 'replay.mp4').replace(/[^\w.\-]/g, '_');
  const safeMime = (params.mimeType || 'video/mp4').replace(/[\r\n]/g, '');
  const totalBytes = params.buffer.byteLength;
  const CHUNK_SIZE = 7 * 1024 * 1024; // 7 MB chunks supported by Appwrite storage

  let offset = 0;
  let appwriteFileId = '';

  while (offset < totalBytes) {
    const end = Math.min(offset + CHUNK_SIZE, totalBytes);
    const chunk = params.buffer.subarray(offset, end);
    const isChunked = totalBytes > CHUNK_SIZE;
    const fileIdField = offset === 0 ? 'unique()' : appwriteFileId;

    const boundary = `----ViMoreReplay${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const prefix = Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="fileId"\r\n\r\n` +
        `${fileIdField}\r\n` +
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="${safeName}"\r\n` +
        `Content-Type: ${safeMime}\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const multipartBody = Buffer.concat([prefix, chunk, suffix]);

    const headers: Record<string, string> = {
      'x-appwrite-project': APPWRITE_PROJECT_ID,
      'x-appwrite-key': apiKey,
      'content-type': `multipart/form-data; boundary=${boundary}`,
      'content-length': String(multipartBody.byteLength),
    };

    if (isChunked) {
      headers['content-range'] = `bytes ${offset}-${end - 1}/${totalBytes}`;
      if (appwriteFileId) {
        headers['x-appwrite-id'] = appwriteFileId;
      }
    }

    const res = await fetch(
      `${APPWRITE_ENDPOINT}/storage/buckets/${encodeURIComponent(params.bucketId)}/files`,
      {
        method: 'POST',
        headers,
        body: multipartBody,
        cache: 'no-store',
        signal: AbortSignal.timeout(600_000),
      }
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.$id) {
      throw new Error(data?.message || `Appwrite storage upload failed (${res.status})`);
    }

    appwriteFileId = String(data.$id);
    offset = end;
  }

  if (!appwriteFileId) {
    throw new Error('Appwrite storage did not return a file ID.');
  }
  return appwriteFileId;
}

export async function createLiveReplayPost(params: {
  db: Databases;
  liveDoc: any;
  videoFileId: string;
  durationSec: number;
  clipMode?: string;
}): Promise<{ postId: string; replayTitle: string; duration: number }> {
  const { db, liveDoc, videoFileId } = params;
  const duration = Math.max(1, Math.min(MAX_REPLAY_DURATION_SEC, Math.round(params.durationSec || 60)));
  const replayTitle = `[LIVE REPLAY] ${String(liveDoc.title || 'ViMore LIVE').replace(/^\[LIVE REPLAY\]\s*/i, '')}`;
  const coverFileId = String(liveDoc.cover_file_id || '').trim();

  const basePayload: Record<string, any> = {
    user_id: String(liveDoc.host_id),
    type: 'reel',
    content: replayTitle,
    media_url: videoFileId,
    video_id: videoFileId,
    likes_count: 0,
    unlikes_count: 0,
    comments_count: 0,
    shares_count: 0,
    views_count: 0,
    is_locked: false,
    is_boosted: false,
    boost_current_views: 0,
    comments_disabled: false,
  };

  let postDoc: any;
  try {
    postDoc = await db.createDocument(DATABASE_ID, COL.POSTS, ID.unique(), {
      ...basePayload,
      duration,
      ...(coverFileId ? { reel_cover_file_id: coverFileId } : {}),
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('Unknown attribute') || err?.code === 400) {
      // Retry with core COL.POSTS attributes if optional schema columns differ
      postDoc = await db.createDocument(DATABASE_ID, COL.POSTS, ID.unique(), basePayload);
    } else {
      throw err;
    }
  }

  await db
    .updateDocument(DATABASE_ID, COL.LIVES, liveDoc.$id, {
      replay_clip_mode: String(params.clipMode || 'mtl_saved').slice(0, 32),
      replay_post_id: postDoc.$id,
    })
    .catch(() => {});

  // Increment host posts_count non-fatally
  try {
    const hostDoc = await db.getDocument(DATABASE_ID, COL.USERS, String(liveDoc.host_id));
    await db.updateDocument(DATABASE_ID, COL.USERS, hostDoc.$id, {
      posts_count: Number(hostDoc.posts_count || 0) + 1,
    });
  } catch {}

  return { postId: String(postDoc.$id), replayTitle, duration };
}

export { BUCKET };
