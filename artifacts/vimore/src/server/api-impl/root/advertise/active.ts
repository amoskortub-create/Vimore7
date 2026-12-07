import { NextRequest, NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { isCampaignActiveAndValid } from '@/lib/ad-placement';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getAdminDatabases();
    const res = await db.listDocuments(DATABASE_ID, COL.AD_CAMPAIGNS, [
      Query.equal('is_active', true),
      Query.orderDesc('$createdAt'),
      Query.limit(100),
    ]);

    const active = res.documents.filter((doc: any) => isCampaignActiveAndValid(doc));
    return NextResponse.json(
      { ok: true, campaigns: active },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, campaigns: [], error: err?.message || 'Failed to load active ads' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const campaignId = typeof body.campaignId === 'string' ? body.campaignId.trim() : '';
    const event = body.event === 'click' ? 'click' : body.event === 'impression' ? 'impression' : null;

    if (!campaignId || campaignId.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(campaignId) || !event) {
      return NextResponse.json({ error: 'Invalid tracking payload' }, { status: 400 });
    }

    const db = getAdminDatabases();
    const doc = await db.getDocument(DATABASE_ID, COL.AD_CAMPAIGNS, campaignId).catch(() => null);
    if (!doc || !isCampaignActiveAndValid(doc)) {
      return NextResponse.json({ error: 'Campaign not active' }, { status: 404 });
    }

    const patch =
      event === 'click'
        ? { clicks: (Number((doc as any).clicks) || 0) + 1 }
        : { impressions: (Number((doc as any).impressions) || 0) + 1 };

    await db.updateDocument(DATABASE_ID, COL.AD_CAMPAIGNS, campaignId, patch);
    return NextResponse.json({ ok: true, ...patch });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Tracking failed' }, { status: 500 });
  }
}
