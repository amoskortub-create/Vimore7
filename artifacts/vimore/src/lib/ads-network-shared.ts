import { CREDIT_PRICES, CREDIT_LIMITS } from './credit-pricing';

export type NetworkAdType = 'push_vimore' | 'popup_api' | 'push_api';
export type AdTypeChoice = 'feed' | NetworkAdType;

export const NETWORK_AD_TYPES: readonly NetworkAdType[] = [
  'push_vimore',
  'popup_api',
  'push_api',
] as const;

export const AD_TYPE_META: Record<
  AdTypeChoice,
  {
    id: AdTypeChoice;
    label: string;
    shortLabel: string;
    creditsPerDay: number;
    description: string;
  }
> = {
  feed: {
    id: 'feed',
    label: 'Feed Ad',
    shortLabel: 'Feed Ad',
    creditsPerDay: CREDIT_PRICES.adPerDay,
    description: 'Video ad in Home Feed, Reels, Stories & Downloads (75 Credits/day)',
  },
  push_vimore: {
    id: 'push_vimore',
    label: 'In-App Push Ad - ViMore',
    shortLabel: 'Push (ViMore)',
    creditsPerDay: CREDIT_PRICES.pushVimorePerDay,
    description: 'Top sliding in-app notification banner inside ViMore (50 Credits/day)',
  },
  popup_api: {
    id: 'popup_api',
    label: 'Fullscreen Pop-up Ad - Other Apps via API',
    shortLabel: 'Pop-up (API)',
    creditsPerDay: CREDIT_PRICES.popupApiPerDay,
    description: 'Served via ViMore Ads API for external apps (never shown in ViMore)',
  },
  push_api: {
    id: 'push_api',
    label: 'In-App Push Ad - Other Apps via API',
    shortLabel: 'Push (API)',
    creditsPerDay: CREDIT_PRICES.pushApiPerDay,
    description: 'In-app push banner served via ViMore Ads API for external apps',
  },
};

export type AdDestinationType = 'whatsapp' | 'url' | 'vimore_post' | 'vimore_profile';

export const AD_BUTTON_TEXT_OPTIONS = [
  'Shop Now',
  'Learn More',
  'Call Now',
  'View',
] as const;

export const OTHER_APP_TARGETS = [
  'All Apps',
  'AudioWave',
  'TicketLIB',
  'MTL RTC',
  'Hevulex',
] as const;

export type WhenToShowOption =
  | 'on_app_open'
  | 'after_minutes'
  | 'after_action'
  | 'custom_time'
  | 'every_hours';

export const WHEN_TO_SHOW_OPTIONS: { value: WhenToShowOption; label: string }[] = [
  { value: 'on_app_open', label: 'On App Open' },
  { value: 'after_minutes', label: 'After X Minutes in App' },
  { value: 'after_action', label: 'After Specific Action' },
  { value: 'custom_time', label: 'Custom Time (HH:MM)' },
  { value: 'every_hours', label: 'Every X Hours' },
];

export type FrequencyOption =
  | 'once_per_day'
  | 'once_per_session'
  | 'every_30_min'
  | 'every_1_hour'
  | 'custom';

export const FREQUENCY_OPTIONS: { value: FrequencyOption; label: string }[] = [
  { value: 'once_per_day', label: 'Once per user per day' },
  { value: 'once_per_session', label: 'Once per session' },
  { value: 'every_30_min', label: 'Every 30 min' },
  { value: 'every_1_hour', label: 'Every 1 hour' },
  { value: 'custom', label: 'Custom' },
];

export const DELAY_SECONDS_OPTIONS = [0, 5, 10, 30] as const;
export const REQUIRED_CLOSE_AFTER_SEC = 5;
export const NETWORK_AD_MIN_DAYS = 1;
export const NETWORK_AD_MAX_DAYS = 30;
export const PUSH_AD_INTERVAL_MS = 30 * 60 * 1000;

export function getAdTypeDailyRate(type: AdTypeChoice): number {
  return AD_TYPE_META[type]?.creditsPerDay ?? CREDIT_PRICES.pushVimorePerDay;
}

export function calculateCombinedDailyCost(selectedTypes: AdTypeChoice[]): number {
  const unique = Array.from(new Set(selectedTypes));
  return unique.reduce((sum, t) => sum + getAdTypeDailyRate(t), 0);
}

export function formatCreditsUsd(credits: number): string {
  const usd = Math.round(credits * CREDIT_LIMITS.creditUsdRate * 100) / 100;
  return `$${usd.toFixed(2)}`;
}

export function sanitizeDestinationUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return '';
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return '';
    return trimmed.slice(0, 1000);
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return '';
  }
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('tel:')
  ) {
    return trimmed.slice(0, 1000);
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`.slice(0, 1000);
  }
  return '';
}

export function buildNetworkDestinationUrl(
  destinationType: AdDestinationType,
  rawValue: string,
  baseOrigin = 'https://vimore.cfd'
): string {
  const cleanOrigin = baseOrigin.replace(/\/$/, '');
  const val = String(rawValue || '').trim();
  if (!val) return '';

  if (destinationType === 'whatsapp') {
    const digits = val.replace(/\D/g, '');
    if (digits.length < 5) return '';
    return `https://wa.me/${digits}`;
  }

  if (destinationType === 'vimore_post') {
    const match = val.match(/\/post\/([a-zA-Z0-9_-]+)/);
    const postId = match ? match[1] : val.replace(/^#/, '').trim();
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(postId)) return '';
    return `${cleanOrigin}/post/${encodeURIComponent(postId)}`;
  }

  if (destinationType === 'vimore_profile') {
    const match = val.match(/\/profile\/([a-zA-Z0-9_.-]+)/);
    const username = (match ? match[1] : val.replace(/^@/, '').trim()).replace(/[^a-zA-Z0-9_.-]/g, '');
    if (!username) return '';
    return `${cleanOrigin}/profile/${encodeURIComponent(username)}`;
  }

  return sanitizeDestinationUrl(val);
}

export function normalizeAppToken(raw: string): string {
  const s = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s || s === 'all' || s === 'allapps' || s === 'any') return 'all';
  if (s === 'audiowave') return 'audiowave';
  if (s === 'ticketlib') return 'ticketlib';
  if (s === 'mtlrtc' || s === 'mtlrtcdashboard') return 'mtlrtc';
  if (s === 'hevulex' || s === 'hevulexportal') return 'hevulex';
  if (s === 'vimore') return 'vimore';
  return s;
}

export function parseTargetApps(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const cleaned = raw.map((v) => String(v || '').trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned : ['All Apps'];
  }
  const str = String(raw || '').trim();
  if (!str) return ['All Apps'];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.map((v) => String(v || '').trim()).filter(Boolean);
        return cleaned.length > 0 ? cleaned : ['All Apps'];
      }
    } catch {
      /* fallback below */
    }
  }
  const parts = str
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : ['All Apps'];
}

export function serializeTargetApps(apps: string[]): string {
  const unique = Array.from(new Set(apps.map((a) => a.trim()).filter(Boolean)));
  if (unique.length === 0 || unique.some((a) => normalizeAppToken(a) === 'all')) {
    return 'All Apps';
  }
  return unique.join(', ').slice(0, 512);
}

export function matchesTargetApp(targetAppsRaw: unknown, requestedApp: string): boolean {
  const requestedToken = normalizeAppToken(requestedApp);
  if (!requestedToken || requestedToken === 'all') return true;
  const targets = parseTargetApps(targetAppsRaw);
  for (const target of targets) {
    const token = normalizeAppToken(target);
    if (token === 'all' || token === requestedToken) {
      return true;
    }
  }
  return false;
}

export function isNetworkAdType(val: unknown): val is NetworkAdType {
  return val === 'push_vimore' || val === 'popup_api' || val === 'push_api';
}

export function computeNetworkAdStatus(ad: {
  status?: string;
  is_active?: boolean;
  expires_at?: string;
}): 'Active' | 'Paused' | 'Expired' {
  if (ad.expires_at) {
    const exp = Date.parse(String(ad.expires_at));
    if (Number.isFinite(exp) && exp <= Date.now()) {
      return 'Expired';
    }
  }
  const st = String(ad.status || '').toUpperCase();
  if (st === 'EXPIRED') return 'Expired';
  if (st === 'PAUSED' || ad.is_active === false) return 'Paused';
  return 'Active';
}
