import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import {
  consumeRateLimit,
  getAuthenticatedProfile,
  getClientIp,
  isValidFileId,
  safeNotify,
  sanitizeSafeExternalUrl,
  timingSafeCompareSecrets,
} from '@/lib/server-helpers';

const MKT_CLUSTER_RX = /^mkt_([a-zA-Z0-9-]+)_([a-zA-Z0-9_-]{1,100})$/;
const ALLOWED_TYPES = new Set(['text', 'voice', 'photo', 'image', 'product']);

export async function POST(req: NextRequest) {
  try {
    const rl = consumeRateLimit(`mkt-send:${getClientIp(req)}`, 40, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const clusterId = String(body.clusterId || '').trim();
    const match = clusterId.match(MKT_CLUSTER_RX);
    if (!match) {
      return NextResponse.json({ error: 'Valid marketplace clusterId is required' }, { status: 400 });
    }
    const clusterSellerId = match[1];
    const clusterBuyerId = match[2];

    const session = await getAuthenticatedProfile(req);
    const guestToken = (req.headers.get('x-mkt-guest-id') || '').trim();
    const isGuestAuthorized =
      clusterBuyerId.startsWith('guest_') &&
      Boolean(guestToken) &&
      timingSafeCompareSecrets(guestToken, clusterBuyerId);

    let senderId = '';
    let senderName = 'Guest';

    if (session && (session.authUser.$id === clusterSellerId || session.authUser.$id === clusterBuyerId)) {
      senderId = session.authUser.$id;
      senderName = String(
        session.profileDoc?.name || session.profileDoc?.username || body.senderName || 'ViMore User'
      )
        .trim()
        .slice(0, 80);
    } else if (isGuestAuthorized) {
      senderId = clusterBuyerId;
      senderName = String(body.senderName || 'Guest').trim().slice(0, 80) || 'Guest';
    } else if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    } else {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const receiverId = senderId === clusterSellerId ? clusterBuyerId : clusterSellerId;
    const msgType = ALLOWED_TYPES.has(String(body.type || 'text')) ? String(body.type || 'text') : 'text';
    const text = body.text ? String(body.text).slice(0, 2000) : '';
    const mediaUrl = body.mediaUrl ? sanitizeSafeExternalUrl(body.mediaUrl) : '';
    const mediaId = body.mediaId && isValidFileId(String(body.mediaId).trim()) ? String(body.mediaId).trim() : '';
    const voiceDuration = body.voiceDuration ? String(body.voiceDuration).slice(0, 32) : '';

    if (!text.trim() && !mediaUrl && !mediaId) {
      return NextResponse.json({ error: 'Message content is required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const doc = await db.createDocument(DATABASE_ID, COL.MESSAGES, ID.unique(), {
      cluster_id: clusterId,
      sender_id: senderId,
      sender_name: senderName,
      receiver_id: receiverId || senderId,
      text,
      type: msgType,
      media_url: mediaUrl || undefined,
      media_id: mediaId || undefined,
      voice_duration: voiceDuration || undefined,
      is_read: false,
    });

    if (receiverId && !receiverId.startsWith('guest_') && receiverId !== senderId) {
      await safeNotify({
        user_id: receiverId,
        from_user_id: senderId,
        from_user_name: senderName,
        type: 'MESSAGE',
        title: `Marketplace message from ${senderName}`,
        content: text ? text.slice(0, 120) : 'Sent an attachment',
        action_href: '/marketplace',
      });
    }

    return NextResponse.json({ ok: true, message: doc });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Send failed' }, { status: 500 });
  }
}
