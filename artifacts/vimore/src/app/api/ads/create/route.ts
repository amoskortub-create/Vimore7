import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import {
  ensureAdsNetworkSchema,
  formatNetworkAdForDashboard,
  invalidateAdsNetworkCache,
  type NetworkAdDoc,
} from '@/lib/ads-network-server';
import {
  buildNetworkDestinationUrl,
  isNetworkAdType,
  NETWORK_AD_MAX_DAYS,
  NETWORK_AD_MIN_DAYS,
  REQUIRED_CLOSE_AFTER_SEC,
  sanitizeDestinationUrl,
  serializeTargetApps,
  type AdDestinationType,
  type FrequencyOption,
  type NetworkAdType,
  type WhenToShowOption,
} from '@/lib/ads-network-shared';
import { CREDIT_PRICES } from '@/lib/credit-pricing';
import { getAuthenticatedProfile, getUserBalance } from '@/lib/server-helpers';
import { roundCredits } from '@/lib/transaction-fee';

const VALID_DESTINATION_TYPES = new Set<AdDestinationType>([
  'whatsapp',
  'url',
  'vimore_post',
  'vimore_profile',
]);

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

function sanitizeImageUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('/api/file/')) return val.slice(0, 2000);
  if (val.startsWith('https://') || val.startsWith('http://')) return val.slice(0, 2000);
  return '';
}

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const rawTypes: unknown[] = Array.isArray(body.adTypes)
      ? body.adTypes
      : body.adType
      ? [body.adType]
      : [];

    const adTypes = Array.from(new Set(rawTypes.filter(isNetworkAdType))) as NetworkAdType[];
    if (adTypes.length === 0) {
      return NextResponse.json(
        { error: 'Please select at least one Push or Pop-up Ad type.' },
        { status: 400 }
      );
    }

    const title = String(body.title || '').trim().slice(0, 60);
    const description = String(body.description || '').trim().slice(0, 140);
    if (!title || !description) {
      return NextResponse.json(
        { error: 'Ad title (max 60 chars) and description (max 140 chars) are required.' },
        { status: 400 }
      );
    }

    const imageUrl = sanitizeImageUrl(body.imageUrl);
    const imageId = String(body.imageId || '').trim().slice(0, 64);
    if (adTypes.includes('popup_api') && !imageUrl) {
      return NextResponse.json(
        { error: 'An ad image is required for Fullscreen Pop-up Ads.' },
        { status: 400 }
      );
    }

    const destinationTypeRaw = String(body.destinationType || 'url').trim() as AdDestinationType;
    const destinationType: AdDestinationType = VALID_DESTINATION_TYPES.has(destinationTypeRaw)
      ? destinationTypeRaw
      : 'url';
    const destinationValue = String(body.destinationValue || '').trim().slice(0, 512);
    const destinationUrl = sanitizeDestinationUrl(
      buildNetworkDestinationUrl(destinationType, destinationValue, req.nextUrl.origin)
    );

    if (!destinationUrl) {
      return NextResponse.json(
        { error: 'Please provide a valid destination URL, WhatsApp number, post, or profile.' },
        { status: 400 }
      );
    }

    const buttonText = String(body.buttonText || 'Learn More').trim().slice(0, 32) || 'Learn More';

    const rawTargetApps = Array.isArray(body.targetApps)
      ? body.targetApps.map((a: unknown) => String(a || '').trim()).filter(Boolean)
      : typeof body.targetApps === 'string'
      ? body.targetApps.split(',').map((a: string) => a.trim()).filter(Boolean)
      : ['All Apps'];

    const serializedOtherAppTargets = serializeTargetApps(
      rawTargetApps.filter((app: string) => app.toLowerCase() !== 'vimore')
    );

    const whenRaw = String(body.whenToShow || 'on_app_open').trim() as WhenToShowOption;
    const whenToShow: WhenToShowOption = VALID_WHEN_TO_SHOW.has(whenRaw) ? whenRaw : 'on_app_open';
    const whenToShowValue = String(body.whenToShowValue || '').trim().slice(0, 64);

    const freqRaw = String(body.frequency || 'once_per_day').trim() as FrequencyOption;
    const frequency: FrequencyOption = VALID_FREQUENCY.has(freqRaw) ? freqRaw : 'once_per_day';
    const frequencyValue = String(body.frequencyValue || '').trim().slice(0, 64);

    const parsedShowAfter = Math.floor(Number(body.showAfterSec ?? 0));
    const showAfterSec = Number.isFinite(parsedShowAfter)
      ? Math.max(0, Math.min(3600, parsedShowAfter))
      : 0;

    const daysRaw = Math.floor(Number(body.days ?? 1));
    const days = Number.isFinite(daysRaw)
      ? Math.max(NETWORK_AD_MIN_DAYS, Math.min(NETWORK_AD_MAX_DAYS, daysRaw))
      : NETWORK_AD_MIN_DAYS;

    const perTypeRateMap: Record<NetworkAdType, number> = {
      push_vimore: CREDIT_PRICES.pushVimorePerDay,
      popup_api: CREDIT_PRICES.popupApiPerDay,
      push_api: CREDIT_PRICES.pushApiPerDay,
    };

    const perTypeTotalCosts = adTypes.map((t) => roundCredits(perTypeRateMap[t] * days));
    const totalCost = roundCredits(perTypeTotalCosts.reduce((s, c) => s + c, 0));

    const currentBalance = getUserBalance(session.profileDoc);
    if (currentBalance < totalCost) {
      return NextResponse.json(
        {
          error: 'INSUFFICIENT_BALANCE',
          current: currentBalance,
          required: totalCost,
          message: `Insufficient Credits - Go to Credit Hub. Required: ${totalCost} Credits, available: ${currentBalance} Credits.`,
        },
        { status: 400 }
      );
    }

    const db = getAdminDatabases();
    await ensureAdsNetworkSchema(db);

    const newBalance = roundCredits(currentBalance - totalCost);
    await db.updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
      diamond_balance: newBalance,
      credit_balance: newBalance,
    });

    const nowMs = Date.now();
    const startsAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
    const createdDocs: NetworkAdDoc[] = [];

    try {
      for (const adType of adTypes) {
        const creditsPerDay = perTypeRateMap[adType];
        const creditsSpent = Math.round(creditsPerDay * days);
        const isVimorePush = adType === 'push_vimore';

        const doc = (await db.createDocument(DATABASE_ID, COL.ADS_NETWORK, ID.unique(), {
          user_id: session.authUser.$id,
          username: String(session.profileDoc.username || '').slice(0, 64),
          ad_type: adType,
          title,
          description,
          image_url: imageUrl,
          image_id: imageId,
          destination_type: destinationType,
          destination_value: destinationValue,
          destination_url: destinationUrl,
          button_text: buttonText,
          target_apps: isVimorePush ? 'ViMore' : serializedOtherAppTargets,
          when_to_show: isVimorePush ? 'every_hours' : whenToShow,
          when_to_show_value: isVimorePush ? '0.5' : whenToShowValue,
          frequency: isVimorePush ? 'every_30_min' : frequency,
          frequency_value: isVimorePush ? '30m' : frequencyValue,
          show_after_sec: isVimorePush ? 0 : showAfterSec,
          close_after_sec: REQUIRED_CLOSE_AFTER_SEC,
          days,
          credits_per_day: creditsPerDay,
          credits_spent: creditsSpent,
          status: 'ACTIVE',
          is_active: true,
          views_count: 0,
          clicks_count: 0,
          views_by_app_json: '{}',
          clicks_by_app_json: '{}',
          starts_at: startsAt,
          expires_at: expiresAt,
          created_at: startsAt,
        })) as unknown as NetworkAdDoc;

        createdDocs.push(doc);
      }
    } catch (createErr) {
      for (const doc of createdDocs) {
        await db.deleteDocument(DATABASE_ID, COL.ADS_NETWORK, doc.$id).catch(() => {});
      }
      await db
        .updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
          diamond_balance: currentBalance,
          credit_balance: currentBalance,
        })
        .catch(() => {});
      throw createErr;
    }

    invalidateAdsNetworkCache();

    return NextResponse.json({
      ok: true,
      ads: createdDocs.map(formatNetworkAdForDashboard),
      totalCost,
      newBalance,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to create ad campaign' },
      { status: 500 }
    );
  }
}
