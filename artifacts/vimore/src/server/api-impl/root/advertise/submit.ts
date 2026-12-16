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
import {
  ensureAdsNetworkSchema,
  getPublicRequestOrigin,
  invalidateAdsNetworkCache,
  resolveCanonicalServerMediaUrl,
} from '@/lib/ads-network-server';
import {
  REQUIRED_CLOSE_AFTER_SEC,
  isLocalDeviceUri,
  isValidServerAdMediaUrl,
  sanitizeDestinationUrl,
  serializeTargetApps,
  type FrequencyOption,
  type WhenToShowOption,
} from '@/lib/ads-network-shared';
import { sanitizeAdUrlInput, stripAdsFormatting } from '@/lib/ad-text-sanitize';

const COST_PER_DAY = CREDIT_PRICES.adsBundlePerDay;

const VALID_WHEN_TO_SHOW = new Set<WhenToShowOption>([
  'on_app_open',
  'after_minutes',
  'after_action',
  'custom_time',
  'every_hours',
]);

const VALID_FREQUENCY = new Set<FrequencyOption>([
  'once_per_day',
  'once_per_session',
  'every_30_min',
  'every_1_hour',
  'custom',
]);

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const businessName = stripAdsFormatting(String(body.businessName || ''), { trim: true, maxLength: 120 });
    const details = stripAdsFormatting(String(body.details || ''), { trim: true, maxLength: 1500 });
    const contactType = String(body.contactType || 'url').trim().slice(0, 32);
    const cleanedActionRaw = contactType === 'url'
      ? sanitizeAdUrlInput(String(body.actionUrl || ''))
      : stripAdsFormatting(String(body.actionUrl || ''), { trim: true, maxLength: 512 });
    const actionUrl = sanitizeSafeExternalUrl(cleanedActionRaw, true);
    const actionLabel =
      stripAdsFormatting(String(body.actionLabel || 'Learn More'), { trim: true, maxLength: 60 }) ||
      'Learn More';
    const placement = serializePlacements(body.placements ?? body.placement ?? AD_PLACEMENTS);
    const daysRaw = Math.floor(Number(body.days || 5));
    const days = Number.isFinite(daysRaw) ? Math.min(90, Math.max(1, daysRaw)) : 5;
    const mediaType: 'image' | 'video' =
      String(body.mediaType || '').trim().toLowerCase() === 'image' ? 'image' : 'video';
    const rawMediaUrl = String(body.mediaUrl || '').trim();
    const rawPopupInput = String(body.popupImageUrl || '').trim();

    if (isLocalDeviceUri(rawMediaUrl) || isLocalDeviceUri(rawPopupInput)) {
      return NextResponse.json(
        { error: 'Local device file paths (file://, content://, blob:) cannot be published. Upload media to server first.' },
        { status: 400 }
      );
    }

    const publicOrigin = getPublicRequestOrigin(req.headers, req.nextUrl.origin);
    const mediaUrl = resolveCanonicalServerMediaUrl(
      sanitizeSafeExternalUrl(rawMediaUrl),
      publicOrigin,
      mediaType
    );
    const mediaId = String(body.mediaId || '').trim();

    const resolvedPopup = rawPopupInput
      ? resolveCanonicalServerMediaUrl(sanitizeSafeExternalUrl(rawPopupInput), publicOrigin, 'image')
      : '';
    const popupImageUrl = resolvedPopup || (mediaType === 'image' ? mediaUrl : '');
    const popupImageId = String(
      body.popupImageId || (mediaType === 'image' ? mediaId : '')
    )
      .trim()
      .slice(0, 64);

    if (!businessName || !details || !mediaUrl || !isValidServerAdMediaUrl(mediaUrl)) {
      return NextResponse.json(
        { error: 'Upload failed, please re-pick from Downloads.' },
        { status: 400 }
      );
    }
    if (mediaId && !isValidFileId(mediaId)) {
      return NextResponse.json({ error: 'Invalid mediaId' }, { status: 400 });
    }

    const cost = roundCredits(days * COST_PER_DAY);
    const minBalanceRequired = Math.max(cost, Math.floor(Number(body.minBalanceRequired || 0)));
    const current = getUserBalance(session.profileDoc);

    if (current < minBalanceRequired) {
      return NextResponse.json(
        {
          error: 'INSUFFICIENT_BALANCE',
          current,
          required: minBalanceRequired,
          message: `Insufficient Credits - Go to Credit Hub. You need ${minBalanceRequired} Credits, but your current balance is ${current} Credits.`,
        },
        { status: 400 }
      );
    }

    const db = getAdminDatabases();
    if (popupImageUrl) {
      await ensureAdsNetworkSchema(db);
    }

    const newBalance = roundCredits(current - cost);
    await db.updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
      diamond_balance: newBalance,
      credit_balance: newBalance,
    });

    const nowMs = Date.now();
    const startsAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
    let campaign: any;
    let popupAdDoc: any = null;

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
        type: mediaType,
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

      const safePopupDest = sanitizeDestinationUrl(actionUrl);
      if (popupImageUrl && safePopupDest) {
        const rawTargetApps = Array.isArray(body.targetApps)
          ? body.targetApps.map((a: unknown) => String(a || '').trim()).filter(Boolean)
          : ['All Apps'];
        const serializedOtherAppTargets = serializeTargetApps(
          rawTargetApps.filter((app: string) => app.toLowerCase() !== 'vimore')
        );
        const whenRaw = String(body.whenToShow || 'on_app_open').trim() as WhenToShowOption;
        const whenToShow: WhenToShowOption = VALID_WHEN_TO_SHOW.has(whenRaw) ? whenRaw : 'on_app_open';
        const whenToShowValue = stripAdsFormatting(String(body.whenToShowValue || ''), { trim: true, maxLength: 64 });
        const freqRaw = String(body.frequency || 'once_per_day').trim() as FrequencyOption;
        const frequency: FrequencyOption = VALID_FREQUENCY.has(freqRaw) ? freqRaw : 'once_per_day';
        const frequencyValue = stripAdsFormatting(String(body.frequencyValue || ''), { trim: true, maxLength: 64 });
        const parsedShowAfter = Math.floor(Number(body.showAfterSec ?? 0));
        const showAfterSec = Number.isFinite(parsedShowAfter)
          ? Math.max(0, Math.min(3600, parsedShowAfter))
          : 0;

        popupAdDoc = await db.createDocument(DATABASE_ID, COL.ADS_NETWORK, ID.unique(), {
          user_id: session.authUser.$id,
          username: String(session.profileDoc.username || '').slice(0, 64),
          ad_type: 'popup_api',
          title: businessName.slice(0, 60),
          description: details.slice(0, 140),
          image_url: popupImageUrl,
          image_id: popupImageId,
          destination_type: contactType === 'whatsapp' ? 'whatsapp' : 'url',
          destination_value: actionUrl.slice(0, 512),
          destination_url: safePopupDest,
          button_text: actionLabel.slice(0, 32) || 'Learn More',
          target_apps: serializedOtherAppTargets,
          when_to_show: whenToShow,
          when_to_show_value: whenToShowValue,
          frequency,
          frequency_value: frequencyValue,
          show_after_sec: showAfterSec,
          close_after_sec: REQUIRED_CLOSE_AFTER_SEC,
          days,
          credits_per_day: 0,
          credits_spent: 0,
          status: 'ACTIVE',
          is_active: true,
          views_count: 0,
          clicks_count: 0,
          views_by_app_json: '{}',
          clicks_by_app_json: '{}',
          starts_at: startsAt,
          expires_at: expiresAt,
          created_at: startsAt,
        });
        invalidateAdsNetworkCache();
      }
    } catch (createErr) {
      if (campaign?.$id) {
        await db.deleteDocument(DATABASE_ID, COL.AD_CAMPAIGNS, campaign.$id).catch(() => {});
      }
      if (popupAdDoc?.$id) {
        await db.deleteDocument(DATABASE_ID, COL.ADS_NETWORK, popupAdDoc.$id).catch(() => {});
      }
      await db
        .updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
          diamond_balance: current,
          credit_balance: current,
        })
        .catch(() => {});
      throw createErr;
    }

    return NextResponse.json({
      ok: true,
      campaign,
      popupAd: popupAdDoc ? { $id: popupAdDoc.$id, ad_type: 'popup_api' } : null,
      newBalance,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Ad submission failed' }, { status: 500 });
  }
}
