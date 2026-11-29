import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';

export async function GET(req: NextRequest) {
  try {
    const db = getAdminDatabases();
    const url = new URL(req.url);
    const username = url.searchParams.get('username')?.trim().replace(/^@/, '') || '';
    const hostId = url.searchParams.get('hostId')?.trim() || '';
    const liveId = url.searchParams.get('liveId')?.trim() || '';

    if (liveId) {
      try {
        const doc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId);
        return NextResponse.json({ ok: true, live: doc, lives: [doc] });
      } catch {
        return NextResponse.json({ ok: true, live: null, lives: [] });
      }
    }

    const queries = [Query.equal('status', 'LIVE'), Query.orderDesc('viewer_count'), Query.limit(50)];
    if (username) {
      queries.unshift(Query.equal('host_username', username));
    } else if (hostId) {
      queries.unshift(Query.equal('host_id', hostId));
    }

    const res = await db.listDocuments(DATABASE_ID, COL.LIVES, queries);
    return NextResponse.json({
      ok: true,
      live: res.documents[0] ?? null,
      lives: res.documents,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to fetch active LIVEs' }, { status: 500 });
  }
}
