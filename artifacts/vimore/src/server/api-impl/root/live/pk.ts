import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile, safeNotify } from '@/lib/server-helpers';
import { PK_BATTLE_DURATION_SEC } from '@/lib/live-utils';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const action = String(body.action || '').trim(); // 'invite' | 'accept' | 'decline' | 'end'
    const targetLiveId = String(body.targetLiveId || '').trim();

    if (!liveId || !action) {
      return NextResponse.json({ error: 'liveId and action required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const myLive = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!myLive || myLive.status !== 'LIVE') {
      return NextResponse.json({ error: 'LIVE stream is not active' }, { status: 404 });
    }
    if (myLive.host_id !== session.authUser.$id) {
      return NextResponse.json({ error: 'Only the host can manage PK battles' }, { status: 403 });
    }

    if (action === 'invite') {
      if (!targetLiveId || targetLiveId === liveId) {
        return NextResponse.json({ error: 'Select another active host for PK battle' }, { status: 400 });
      }
      const partnerLive = await db.getDocument(DATABASE_ID, COL.LIVES, targetLiveId).catch(() => null);
      if (!partnerLive || partnerLive.status !== 'LIVE') {
        return NextResponse.json({ error: 'Target host is no longer LIVE' }, { status: 404 });
      }
      if (partnerLive.pk_status === 'ACTIVE') {
        return NextResponse.json({ error: 'That host is already in a PK battle' }, { status: 400 });
      }

      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        pk_partner_live_id: partnerLive.$id,
        pk_partner_host_id: partnerLive.host_id,
        pk_partner_username: partnerLive.host_username,
        pk_partner_name: partnerLive.host_name,
        pk_partner_avatar: partnerLive.host_avatar || '',
        pk_status: 'PENDING',
        pk_host_score: 0,
        pk_partner_score: 0,
      });

      await db.updateDocument(DATABASE_ID, COL.LIVES, partnerLive.$id, {
        pk_partner_live_id: myLive.$id,
        pk_partner_host_id: myLive.host_id,
        pk_partner_username: myLive.host_username,
        pk_partner_name: myLive.host_name,
        pk_partner_avatar: myLive.host_avatar || '',
        pk_status: 'INCOMING',
        pk_host_score: 0,
        pk_partner_score: 0,
      });

      await safeNotify({
        user_id: partnerLive.host_id,
        from_user_id: myLive.host_id,
        from_user_name: myLive.host_name,
        from_user_avatar: myLive.host_avatar || '',
        type: 'LIVE_PK',
        title: 'PK Battle Challenge!',
        content: `${myLive.host_name} challenged you to a 5-minute LIVE PK gift battle!`,
        action_href: `/live/${partnerLive.host_username}`,
      });

      return NextResponse.json({ ok: true, pkStatus: 'PENDING' });
    }

    if (action === 'accept') {
      const partnerLiveId = String(myLive.pk_partner_live_id || '');
      if (!partnerLiveId) {
        return NextResponse.json({ error: 'No PK battle invite to accept' }, { status: 400 });
      }
      const now = new Date();
      const endsAt = new Date(now.getTime() + PK_BATTLE_DURATION_SEC * 1000).toISOString();
      const nowIso = now.toISOString();

      await Promise.all([
        db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
          pk_status: 'ACTIVE',
          pk_started_at: nowIso,
          pk_ends_at: endsAt,
          pk_host_score: 0,
          pk_partner_score: 0,
        }),
        db.updateDocument(DATABASE_ID, COL.LIVES, partnerLiveId, {
          pk_status: 'ACTIVE',
          pk_started_at: nowIso,
          pk_ends_at: endsAt,
          pk_host_score: 0,
          pk_partner_score: 0,
        }).catch(() => {}),
      ]);

      return NextResponse.json({ ok: true, pkStatus: 'ACTIVE', pkEndsAt: endsAt });
    }

    if (action === 'decline' || action === 'end') {
      const partnerLiveId = String(myLive.pk_partner_live_id || '');
      const nextStatus = action === 'end' && myLive.pk_status === 'ACTIVE' ? 'ENDED' : 'NONE';
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        pk_status: nextStatus,
        ...(nextStatus === 'NONE'
          ? {
              pk_partner_live_id: '',
              pk_partner_host_id: '',
              pk_partner_username: '',
              pk_partner_name: '',
              pk_partner_avatar: '',
              pk_started_at: '',
              pk_ends_at: '',
            }
          : {}),
      });
      if (partnerLiveId) {
        await db.updateDocument(DATABASE_ID, COL.LIVES, partnerLiveId, {
          pk_status: nextStatus,
          ...(nextStatus === 'NONE'
            ? {
                pk_partner_live_id: '',
                pk_partner_host_id: '',
                pk_partner_username: '',
                pk_partner_name: '',
                pk_partner_avatar: '',
                pk_started_at: '',
                pk_ends_at: '',
              }
            : {}),
        }).catch(() => {});
      }
      return NextResponse.json({ ok: true, pkStatus: nextStatus });
    }

    // List available LIVE hosts to challenge
    if (action === 'candidates') {
      const res = await db.listDocuments(DATABASE_ID, COL.LIVES, [
        Query.equal('status', 'LIVE'),
        Query.limit(30),
      ]);
      const candidates = res.documents.filter((l: any) => l.$id !== liveId);
      return NextResponse.json({ ok: true, candidates });
    }

    return NextResponse.json({ error: 'Invalid PK action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'PK battle action failed' }, { status: 500 });
  }
}
