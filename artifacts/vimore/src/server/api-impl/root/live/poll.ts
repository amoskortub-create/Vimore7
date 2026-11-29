import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { getAuthenticatedProfile } from '@/lib/server-helpers';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const action = String(body.action || '').trim(); // 'create_poll' | 'vote_poll' | 'close_poll' | 'create_qa' | 'close_qa'

    if (!liveId || !action) {
      return NextResponse.json({ error: 'liveId and action required' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc || liveDoc.status !== 'LIVE') {
      return NextResponse.json({ error: 'LIVE is not active' }, { status: 404 });
    }

    const userId = session.authUser.$id;
    const isHost = liveDoc.host_id === userId;

    if (action === 'create_poll') {
      if (!isHost) return NextResponse.json({ error: 'Only host can create polls' }, { status: 403 });
      const question = String(body.question || '').trim().slice(0, 140);
      const rawOptions: string[] = Array.isArray(body.options) ? body.options : [];
      const options = rawOptions.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4);
      if (!question || options.length < 2) {
        return NextResponse.json({ error: 'Poll question and at least 2 options required' }, { status: 400 });
      }
      const pollObj = {
        id: ID.unique(),
        question,
        options: options.map((label, i) => ({ id: `opt_${i}`, label, votes: 0 })),
        voterIds: {} as Record<string, string>,
        createdAt: new Date().toISOString(),
      };
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        active_poll_json: JSON.stringify(pollObj),
      });
      return NextResponse.json({ ok: true, activePoll: pollObj });
    }

    if (action === 'vote_poll') {
      const optionId = String(body.optionId || '').trim();
      if (!liveDoc.active_poll_json || !optionId) {
        return NextResponse.json({ error: 'No active poll or missing optionId' }, { status: 400 });
      }
      const poll = JSON.parse(String(liveDoc.active_poll_json));
      poll.voterIds = poll.voterIds || {};
      const prevOption = poll.voterIds[userId];
      if (prevOption === optionId) {
        return NextResponse.json({ ok: true, activePoll: poll });
      }
      poll.options = (poll.options || []).map((o: any) => {
        if (o.id === prevOption) return { ...o, votes: Math.max(0, Number(o.votes || 0) - 1) };
        if (o.id === optionId) return { ...o, votes: Number(o.votes || 0) + 1 };
        return o;
      });
      poll.voterIds[userId] = optionId;
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        active_poll_json: JSON.stringify(poll),
      });
      return NextResponse.json({ ok: true, activePoll: poll });
    }

    if (action === 'close_poll') {
      if (!isHost) return NextResponse.json({ error: 'Only host can close poll' }, { status: 403 });
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, { active_poll_json: '' });
      return NextResponse.json({ ok: true });
    }

    if (action === 'create_qa') {
      if (!isHost) return NextResponse.json({ error: 'Only host can pin Q&A sticker' }, { status: 403 });
      const prompt = String(body.prompt || '').trim().slice(0, 140);
      if (!prompt) return NextResponse.json({ error: 'Q&A prompt required' }, { status: 400 });
      const qaObj = {
        id: ID.unique(),
        prompt,
        authorName: String(body.authorName || liveDoc.host_name || 'Host'),
        createdAt: new Date().toISOString(),
      };
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
        active_qa_json: JSON.stringify(qaObj),
      });
      return NextResponse.json({ ok: true, activeQa: qaObj });
    }

    if (action === 'close_qa') {
      if (!isHost) return NextResponse.json({ error: 'Only host can close Q&A' }, { status: 403 });
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, { active_qa_json: '' });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Invalid poll/QA action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Poll/Q&A action failed' }, { status: 500 });
  }
}
