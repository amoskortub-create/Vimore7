import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { COL } from '@/lib/appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import {
  ensureAdsNetworkSchema,
  formatNetworkAdForDashboard,
  getPublicRequestOrigin,
  invalidateAdsNetworkCache,
  resolveCanonicalServerMediaUrl,
  type NetworkAdDoc,
} from '@/lib/ads-network-server';
import {
  buildNetworkDestinationUrl,
  isLocalDeviceUri,
  isNetworkAdType,
  isValidServerAdMediaUrl,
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
import { sanitizeAdUrlInput, stripAdsFormatting } from '@/lib/ad-text-sanitize';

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
  if (!val || isLocalDeviceUri(val) || !isValidServerAdMediaUrl(val)) return '';
  return val.slice(0, 2000);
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

    const parsedTypes = Array.from(new Set(rawTypes.filter(isNetworkAdType))) as NetworkAdType[];

    // Fullscreen Pop-up Ads are included free inside Ads Bundle (75 Credits/day), never charged separately
    if (parsedTypes.includes('popup_api')) {
      return NextResponse.json(
        {
          error:
            'Fullscreen Pop-up Ads are included inside the Ads Bundle (75 Credits/day) and are not sold separately.',
        },
        { status: 400 }
      );
    }

    const isInAppPushPlan =
      body.plan === 'in_app_push' ||
      parsedTypes.includes('push_vimore') ||
      parsedTypes.includes('push_api');

    if (!isInAppPushPlan) {
      return NextResponse.json(
        { error: 'Please select In-App Push or Ads Bundle.' },
        { status: 400 }
      );
    }

    // Option 2: IN-APP PUSH covers BOTH ViMore + Other Apps for one 50 Credits/day payment
    const adTypes: NetworkAdType[] = ['push_vimore', 'push_api'];

    const title = stripAdsFormatting(String(body.title || ''), { trim: true, maxLength: 60 });
    const description = stripAdsFormatting(String(body.description || ''), { trim: true, maxLength: 120 });
    if (!title || !description) {
      return NextResponse.json(
        { error: 'Ad title (max 60 chars) and description (max 120 chars) are required.' },
        { status: 400 }
      );
    }

    const mediaType = String(body.mediaType || '').trim().toLowerCase() === 'video' ? 'video' : 'image';
    const rawImageUrl = String(body.imageUrl || '').trim();
    if (rawImageUrl && isLocalDeviceUri(rawImageUrl)) {
      return NextResponse.json(
        { error: 'Local device file paths (file://, content://, blob:) cannot be published. Upload media to server first.' },
        { status: 400 }
      );
    }
    const publicOrigin = getPublicRequestOrigin(req.headers, req.nextUrl.origin);
    let imageUrl = sanitizeImageUrl(rawImageUrl);
    if (rawImageUrl && !imageUrl) {
      return NextResponse.json(
        { error: 'Invalid ad media URL. Upload media to server first.' },
        { status: 400 }
      );
    }
    if (imageUrl) {
      imageUrl = resolveCanonicalServerMediaUrl(imageUrl, publicOrigin, mediaType);
    }
    const imageId = String(body.imageId || '').trim().slice(0, 64);

    const destinationTypeRaw = String(body.destinationType || 'url').trim() as AdDestinationType;
    const destinationType: AdDestinationType = VALID_DESTINATION_TYPES.has(destinationTypeRaw)
      ? destinationTypeRaw
      : 'url';
    const rawDestVal = String(body.destinationValue || '');
    const destinationValue = destinationType === 'url'
      ? sanitizeAdUrlInput(rawDestVal)
      : stripAdsFormatting(rawDestVal, { trim: true, maxLength: 512 });
    const destinationUrl = sanitizeDestinationUrl(
      buildNetworkDestinationUrl(
        destinationType,
        destinationValue,
        getPublicRequestOrigin(req.headers, req.nextUrl.origin)
      )
    );

    if (!destinationUrl) {
      return NextResponse.json(
        { error: 'Please provide a valid destination URL, WhatsApp number, post, or profile.' },
        { status: 400 }
      );
    }

    const buttonText =
      stripAdsFormatting(String(body.buttonText || 'Learn More'), { trim: true, maxLength: 32 }) ||
      'Learn More';

    const rawTargetApps = Array.isArray(body.targetApps)
      ? body.targetApps.map((a: unknown) => stripAdsFormatting(String(a || ''), { trim: true, maxLength: 48 })).filter(Boolean)
      : typeof body.targetApps === 'string'
      ? body.targetApps.split(',').map((a: string) => stripAdsFormatting(a, { trim: true, maxLength: 48 })).filter(Boolean)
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

    const daysRaw = Math.floor(Number(body.days ?? 5));
    const days = Number.isFinite(daysRaw)
      ? Math.max(NETWORK_AD_MIN_DAYS, Math.min(NETWORK_AD_MAX_DAYS, daysRaw))
      : 5;

    // ONE charge of 50 Credits/day covers BOTH push_vimore and push_api
    const pushDailyRate = CREDIT_PRICES.inAppPushPerDay;
    const totalCost = roundCredits(pushDailyRate * days);
    const minBalanceRequired = Math.max(
      totalCost,
      Math.floor(Number(body.minBalanceRequired || 0))
    );

    const currentBalance = getUserBalance(session.profileDoc);
    if (currentBalance < minBalanceRequired) {
      return NextResponse.json(
        {
          error: 'INSUFFICIENT_BALANCE',
          current: currentBalance,
          required: minBalanceRequired,
          message: `Insufficient Credits - Go to Credit Hub. Required: ${minBalanceRequired} Credits, available: ${currentBalance} Credits.`,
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
      for (let i = 0; i < adTypes.length; i++) {
        const adType = adTypes[i];
        const isVimorePush = adType === 'push_vimore';
        // Attribute full spend to index 0 only so Analytics never double-counts 50 C/day as 100 C/day
        const creditsPerDay = i === 0 ? pushDailyRate : 0;
        const creditsSpent = i === 0 ? Math.round(totalCost) : 0;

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
