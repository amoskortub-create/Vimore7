import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { CREDIT_PRICES } from '@/lib/credit-pricing';
import { roundCredits } from '@/lib/transaction-fee';
import {
  getAuthenticatedProfile,
  getUserBalance,
  isValidFileId,
  sanitizeSafeExternalUrl,
} from '@/lib/server-helpers';
import { AD_PLACEMENTS, serializePlacements } from '@/lib/ad-placement';

const COST_PER_DAY = CREDIT_PRICES.adPerDay;

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const businessName = String(body.businessName || '').trim().slice(0, 120);
    const details = String(body.details || '').trim().slice(0, 1500);
    const actionUrl = sanitizeSafeExternalUrl(body.actionUrl, true);
    const actionLabel = String(body.actionLabel || 'Learn More').trim().slice(0, 60) || 'Learn More';
    const placement = serializePlacements(body.placements ?? body.placement ?? AD_PLACEMENTS);
    const days = Math.min(90, Math.max(5, Math.floor(Number(body.days || 5))));
    const mediaUrl = sanitizeSafeExternalUrl(body.mediaUrl);
    const mediaId = String(body.mediaId || '').trim();
    const contactType = String(body.contactType || 'url').trim().slice(0, 32);

    if (!businessName || !details || !mediaUrl) {
      return NextResponse.json({ error: 'Missing required campaign fields' }, { status: 400 });
    }
    if (mediaId && !isValidFileId(mediaId)) {
      return NextResponse.json({ error: 'Invalid mediaId' }, { status: 400 });
    }

    const cost = roundCredits(days * COST_PER_DAY);
    const current = getUserBalance(session.profileDoc);

    if (current < cost) {
      return NextResponse.json(
        {
          error: 'INSUFFICIENT_BALANCE',
          current,
          required: cost,
          message: `You need ${cost} Credits for a ${days}-day campaign, but your current balance is ${current} Credits.`,
        },
        { status: 400 }
      );
    }

    const db = getAdminDatabases();
    const newBalance = roundCredits(current - cost);
    await db.updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
      diamond_balance: newBalance,
      credit_balance: newBalance,
    });

    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    let campaign: any;
    try {
      campaign = await db.createDocument(DATABASE_ID, COL.AD_CAMPAIGNS, ID.unique(), {
        user_id: session.authUser.$id,
        username: session.profileDoc.username || '',
        title: businessName,
        content: details,
        business_name: businessName,
        details,
        action_url: actionUrl,
        action_label: actionLabel,
        placement,
        type: 'video',
        days_purchased: days,
        days,
        credits_spent: Math.round(cost),
        diamonds_spent: cost,
        budget: cost,
        cost,
        media_url: mediaUrl,
        media_id: mediaId,
        contact_type: contactType,
        status: 'ACTIVE',
        is_active: true,
        impressions: 0,
        clicks: 0,
        expires_at: expiresAt,
      });
    } catch (createErr) {
      await db.updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
        diamond_balance: current,
        credit_balance: current,
      }).catch(() => {});
      throw createErr;
    }

    return NextResponse.json({ ok: true, campaign, newBalance });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Ad submission failed' }, { status: 500 });
  }
}
