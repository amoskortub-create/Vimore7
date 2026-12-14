export const GIF_CATEGORIES = [
  'Trending',
  'Reactions',
  'Chat',
  'Liberia',
  'ViMore',
  'Feelings',
  'Greetings',
] as const;

export type GifCategory = (typeof GIF_CATEGORIES)[number];

export interface VimoreGifItem {
  $id?: string;
  name: string;
  category: GifCategory;
  file_url: string;
  tags: string;
  is_active: boolean;
  order: number;
}

export const DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1uv1hEymElhhxzAlC1ERGXiVYUJXnEcNS';

export const driveViewUrl = (fileId: string): string =>
  `https://drive.google.com/uc?export=view&id=${fileId}`;

export const MISSING_DRIVE_GIFS = ['09_sad.gif'] as const;

export const VIMORE_GIFS: VimoreGifItem[] = [
  // ── Trending ───────────────────────────────────────────────────────────────
  {
    name: 'like.gif',
    category: 'Trending',
    file_url: driveViewUrl('1vbUoGHpcq6Rh12vPEI7GvlmZd_Ac_qrq'),
    tags: 'like thumbs up approve good nice yes trending',
    is_active: true,
    order: 1,
  },
  {
    name: 'love.gif',
    category: 'Trending',
    file_url: driveViewUrl('1Fs4IZhtpZ4r62Htve7m1HHWanah4z2KO'),
    tags: 'love heart romance crush adore affection trending',
    is_active: true,
    order: 2,
  },
  {
    name: 'laugh.gif',
    category: 'Trending',
    file_url: driveViewUrl('1Wcl4uqhWQXZJnGgp1bJnNGPZV4QBQYSy'),
    tags: 'laugh haha lol funny lmao comedy trending',
    is_active: true,
    order: 3,
  },
  {
    name: 'fire.gif',
    category: 'Trending',
    file_url: driveViewUrl('1ldKOB7AD2K7qlqNutzFMtn964bbpbIFh'),
    tags: 'fire lit flame hot burn amazing hype trending',
    is_active: true,
    order: 4,
  },
  {
    name: 'party.gif',
    category: 'Trending',
    file_url: driveViewUrl('1MzA7EGtiKlytZPg5JXhydJOZxu5VdIfU'),
    tags: 'party celebrate confetti turn up vibe trending',
    is_active: true,
    order: 5,
  },
  {
    name: 'crown.gif',
    category: 'Trending',
    file_url: driveViewUrl('1yPyPbK5SLK6xpezg33L2s-PWEcX_ZKzZ'),
    tags: 'crown king queen royalty boss vip winner trending',
    is_active: true,
    order: 6,
  },

  // ── Reactions ──────────────────────────────────────────────────────────────
  {
    name: '24_wow.gif',
    category: 'Reactions',
    file_url: driveViewUrl('1CZrFa_9KTH-30m0906NB-ccbvKDV-qKw'),
    tags: 'wow amazed shocked omg surprise reaction',
    is_active: true,
    order: 7,
  },
  {
    name: '10_angry.gif',
    category: 'Reactions',
    file_url: driveViewUrl('1rSV5-fcW6Rlq-IIeRjdUE3Tgzebv9Q0u'),
    tags: 'angry mad vex upset annoyed reaction',
    is_active: true,
    order: 8,
  },
  {
    name: '11_clap.gif',
    category: 'Reactions',
    file_url: driveViewUrl('1TPOhTMRP03EtPzyKWwvkFa-w9F6xgZOP'),
    tags: 'clap applause bravo congrats well done reaction',
    is_active: true,
    order: 9,
  },
  {
    name: '12_thanks.gif',
    category: 'Reactions',
    file_url: driveViewUrl('1En-HynDKdoHVc5TYjU3qv-epOPmNjr6S'),
    tags: 'thanks thank you grateful appreciate reaction',
    is_active: true,
    order: 10,
  },

  // ── Chat ───────────────────────────────────────────────────────────────────
  {
    name: '13_yes.gif',
    category: 'Chat',
    file_url: driveViewUrl('1zMAodZgPCamOPgGxu6bH81wrdn5rvake'),
    tags: 'yes yeah yep sure okay agree chat',
    is_active: true,
    order: 11,
  },
  {
    name: '14_no.gif',
    category: 'Chat',
    file_url: driveViewUrl('1QhwbMYydRdKD7JTiccC2sEtdXOYqvCZ0'),
    tags: 'no nope nah never disagree chat',
    is_active: true,
    order: 12,
  },
  {
    name: '15_please.gif',
    category: 'Chat',
    file_url: driveViewUrl('1Mo8Vq7haPTXwpNks9rrP1Fo0g9uRRCf1'),
    tags: 'please pls kindly beg ask chat',
    is_active: true,
    order: 13,
  },
  {
    name: '19_welcome.gif',
    category: 'Chat',
    file_url: driveViewUrl('1JPWGFFw44WkrAnitgVtZ3y3pxzFZqloI'),
    tags: 'welcome hello greet enter chat',
    is_active: true,
    order: 14,
  },
  {
    name: '26_follow.gif',
    category: 'Chat',
    file_url: driveViewUrl('1-Ea1mEaptwWcCA3QQqTOraB3mam9AP3t'),
    tags: 'follow subscribe connect friend chat',
    is_active: true,
    order: 15,
  },
  {
    name: '27_comment.gif',
    category: 'Chat',
    file_url: driveViewUrl('13PXTzjbsvK5SlxPMTx605HQT4dQviLkd'),
    tags: 'comment reply talk message chat',
    is_active: true,
    order: 16,
  },
  {
    name: '28_share.gif',
    category: 'Chat',
    file_url: driveViewUrl('1k9Xyd1N3ISiLllJVBT5Xh6BTDCjTpi3F'),
    tags: 'share repost spread forward chat',
    is_active: true,
    order: 17,
  },
  {
    name: '45_like_back.gif',
    category: 'Chat',
    file_url: driveViewUrl('12B3aBXRpBljP_Cp0T53YGnnHhO0Rbcv8'),
    tags: 'like back follow back mutual support chat',
    is_active: true,
    order: 18,
  },
  {
    name: '41_thinking.gif',
    category: 'Chat',
    file_url: driveViewUrl('18boIfbm3WI0ssZ2HktUHFqBRYw7YPNpv'),
    tags: 'thinking hmm wonder consider curious chat',
    is_active: true,
    order: 19,
  },

  // ── Liberia ────────────────────────────────────────────────────────────────
  {
    name: 'liberia.gif',
    category: 'Liberia',
    file_url: driveViewUrl('1Csmnnrkl4cog1MuCkvFEYb9lizpnbssP'),
    tags: 'liberia flag monrovia lone star 231 mama liberia',
    is_active: true,
    order: 20,
  },
  {
    name: '48_na_true.gif',
    category: 'Liberia',
    file_url: driveViewUrl('15A5tdxufDE5EJgLa5hV-DKobaNCbTwDI'),
    tags: 'na true facts real talk liberia slang',
    is_active: true,
    order: 21,
  },
  {
    name: '49_ehn.gif',
    category: 'Liberia',
    file_url: driveViewUrl('1mS7eUUs0eTYpQAe_OOd3CVXb2RXUmdR5'),
    tags: 'ehn really what liberia expression slang',
    is_active: true,
    order: 22,
  },
  {
    name: '43_you_sabi.gif',
    category: 'Liberia',
    file_url: driveViewUrl('1U7Kgx6AB40L13de4Vhv4pyBB6osjpwwT'),
    tags: 'you sabi smart know pro liberia slang',
    is_active: true,
    order: 23,
  },
  {
    name: '42_wahala.gif',
    category: 'Liberia',
    file_url: driveViewUrl('1encCZZC7NFIlC5oOjwxMaNXZzv3d_oFe'),
    tags: 'wahala trouble drama problem liberia slang',
    is_active: true,
    order: 24,
  },
  {
    name: '47_abeg.gif',
    category: 'Liberia',
    file_url: driveViewUrl('1z1yUO5d4QObDsZHeJtUn4JsA3QwpIkNY'),
    tags: 'abeg please excuse me liberia slang',
    is_active: true,
    order: 25,
  },
  {
    name: '38_county.gif',
    category: 'Liberia',
    file_url: driveViewUrl('1RgZHW4R38b4thR3jgLGs85335QKOfepV'),
    tags: 'county montserrado nimba bong grand bassa liberia',
    is_active: true,
    order: 26,
  },
  {
    name: '44_goal.gif',
    category: 'Liberia',
    file_url: driveViewUrl('12mgAU68xEZ3bZGR9lRnFU-BZqm-sdPYZ'),
    tags: 'goal score football soccer win liberia',
    is_active: true,
    order: 27,
  },
  {
    name: '23_football.gif',
    category: 'Liberia',
    file_url: driveViewUrl('1bJrfzvBL46KT9j1sJ_1UU1HtuLDxbhQ9'),
    tags: 'football soccer lone star match sport liberia',
    is_active: true,
    order: 28,
  },

  // ── ViMore / Money ─────────────────────────────────────────────────────────
  {
    name: '50_vimore_heart.gif',
    category: 'ViMore',
    file_url: driveViewUrl('1LNpa9wh8Au2Bv_xtVIT_18GDJbxfZxkD'),
    tags: 'vimore heart purple love platform community',
    is_active: true,
    order: 29,
  },
  {
    name: 'music.gif',
    category: 'ViMore',
    file_url: driveViewUrl('1llx8P9TaubLQjlrGN-krxsLolNs8WxPU'),
    tags: 'music beat song audio rhythm vimore',
    is_active: true,
    order: 30,
  },
  {
    name: '20_money.gif',
    category: 'ViMore',
    file_url: driveViewUrl('16tZGRuZIMBzrVhgVOHsrH95OrQPD3S-q'),
    tags: 'money cash dollar ld earn rich vimore',
    is_active: true,
    order: 31,
  },
  {
    name: '37_momo.gif',
    category: 'ViMore',
    file_url: driveViewUrl('1G2mulRPyTeoAiBJkVgPXirkN_dl7h5FL'),
    tags: 'momo mtn mobile money payment cashout vimore',
    is_active: true,
    order: 32,
  },
  {
    name: '25_credits.gif',
    category: 'ViMore',
    file_url: driveViewUrl('1CTdmsj42-nnsBpmgya2mzVbKICzTGQGO'),
    tags: 'credits coins vault topup reward vimore',
    is_active: true,
    order: 33,
  },
  {
    name: '21_gift.gif',
    category: 'ViMore',
    file_url: driveViewUrl('1SSUSIW_NCq-UNF9LwRPiojtTPx6nVHt-'),
    tags: 'gift present surprise reward creator vimore',
    is_active: true,
    order: 34,
  },
  {
    name: '36_trophy.gif',
    category: 'ViMore',
    file_url: driveViewUrl('1Tz7q7M5sKiQdhqMsT3iqsc6SyNlvp9HM'),
    tags: 'trophy champion win award creator vimore',
    is_active: true,
    order: 35,
  },
  {
    name: '40_rocket.gif',
    category: 'ViMore',
    file_url: driveViewUrl('1L07vmN321Y5cTOJ-SWD9SHec_c4MliXe'),
    tags: 'rocket boost launch moon fast vimore',
    is_active: true,
    order: 36,
  },
  {
    name: '39_2027.gif',
    category: 'ViMore',
    file_url: driveViewUrl('1YDghrT1iQF-sTBMcYiX7t9zmU4wEdQbu'),
    tags: '2027 future vision year vimore',
    is_active: true,
    order: 37,
  },

  // ── Feelings ───────────────────────────────────────────────────────────────
  {
    name: '22_hug.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1_OyHJRm4M7bKIByHO12-NaWU03D9UcUe'),
    tags: 'hug embrace care comfort feelings',
    is_active: true,
    order: 38,
  },
  {
    name: '29_miss_you.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1eZFfHpc9kbt1DI8jU6VUakfXUMsakxi8'),
    tags: 'miss you love thinking of you feelings',
    is_active: true,
    order: 39,
  },
  {
    name: '30_sorry.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1KLQC8iy_n3iK6t464WxAVNG7bpuSNsCt'),
    tags: 'sorry apologize forgive me feelings',
    is_active: true,
    order: 40,
  },
  {
    name: '31_god_bless.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1mDd6IVtVFY-dBzs6EjAqVKBEKLHvlW2X'),
    tags: 'god bless amen pray grace feelings',
    is_active: true,
    order: 41,
  },
  {
    name: '32_chill.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1Yn0t9DfKx4kS9xtfBecUgXUEQMvgpyWn'),
    tags: 'chill relax cool calm vibe feelings',
    is_active: true,
    order: 42,
  },
  {
    name: '33_sleep.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1K-V8HFN0wKoKjDwRANF7pMc5Iyy5cOz1'),
    tags: 'sleep tired sleepy nap bed feelings',
    is_active: true,
    order: 43,
  },
  {
    name: '34_hungry.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1aLn3yDD3bwvWJGuu39bn9IV2kA97KSC8'),
    tags: 'hungry food eat starving chop feelings',
    is_active: true,
    order: 44,
  },
  {
    name: '35_dance.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1mR6Fe2_P1eujkoy7MsDZDgmf7Ox-OSR5'),
    tags: 'dance party move happy groove feelings',
    is_active: true,
    order: 45,
  },
  {
    name: '46_begging.gif',
    category: 'Feelings',
    file_url: driveViewUrl('1RbNPiYvKPRHZ4lR16IW7jw1ND1rvLH-I'),
    tags: 'begging please puppy eyes ask feelings',
    is_active: true,
    order: 46,
  },

  // ── Greetings ──────────────────────────────────────────────────────────────
  {
    name: '16_good_morning.gif',
    category: 'Greetings',
    file_url: driveViewUrl('1x0Oqb4O-BJy-KMx0PMtB0JMJmUB6pDtl'),
    tags: 'good morning gm sunrise greetings',
    is_active: true,
    order: 47,
  },
  {
    name: '17_good_night.gif',
    category: 'Greetings',
    file_url: driveViewUrl('1Kzjd3LiT298pEGt54TnOUSiRb8SWxwLG'),
    tags: 'good night gn sweet dreams moon greetings',
    is_active: true,
    order: 48,
  },
  {
    name: '18_birthday.gif',
    category: 'Greetings',
    file_url: driveViewUrl('1akN4s_Du41CH6Z2dPKikprdtU1ftXM0Z'),
    tags: 'happy birthday cake celebrate bday greetings',
    is_active: true,
    order: 49,
  },
];

export const RECENT_GIFS_STORAGE_KEY = 'vimore_recent_gifs_v1';
export const GIF_CATALOG_CACHE_KEY = 'vimore_gifs_catalog_v1';
const MAX_RECENT_GIFS = 10;

const VALID_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,128}$/;

export function extractDriveFileId(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();

  // /api/gifs/image?id=<FILE_ID>
  const localProxyMatch = trimmed.match(/\/api\/gifs\/image\?(?:.*&)?id=([a-zA-Z0-9_-]+)/i);
  if (localProxyMatch && VALID_DRIVE_ID_RE.test(localProxyMatch[1])) {
    return localProxyMatch[1];
  }

  // https://lh3.googleusercontent.com/d/<FILE_ID>
  const lh3Match = trimmed.match(/^https?:\/\/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)(?:[=?/].*)?$/i);
  if (lh3Match && VALID_DRIVE_ID_RE.test(lh3Match[1])) {
    return lh3Match[1];
  }

  // https://drive.google.com/uc?export=view&id=<FILE_ID> (or export=download / thumbnail?id=)
  const driveUcMatch = trimmed.match(/^https?:\/\/(?:drive\.google\.com|drive\.usercontent\.google\.com)\/(?:uc|download|thumbnail)\?(?:.*&)?id=([a-zA-Z0-9_-]+)/i);
  if (driveUcMatch && VALID_DRIVE_ID_RE.test(driveUcMatch[1])) {
    return driveUcMatch[1];
  }

  // https://drive.google.com/file/d/<FILE_ID>/view
  const driveFileMatch = trimmed.match(/^https?:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveFileMatch && VALID_DRIVE_ID_RE.test(driveFileMatch[1])) {
    return driveFileMatch[1];
  }

  return null;
}

export function resolveGifRenderUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  const driveId = extractDriveFileId(url);
  if (driveId) {
    return `https://lh3.googleusercontent.com/d/${driveId}`;
  }
  return url.trim();
}

export function resolveGifFallbackUrl(url?: string | null): string | null {
  const driveId = extractDriveFileId(url);
  if (!driveId) return null;
  return `/api/gifs/image?id=${encodeURIComponent(driveId)}`;
}

export function getGifDisplayLabel(name: string): string {
  return name
    .replace(/\.gif$/i, '')
    .replace(/^\d+_/, '')
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatGifCommentText(gif: Pick<VimoreGifItem, 'name' | 'file_url'>): string {
  return `[[gif:${gif.name}|${gif.file_url}]]`;
}

export function parseGifCommentText(
  text?: string | null
): { isGif: true; name: string; fileUrl: string } | { isGif: false } {
  if (!text || typeof text !== 'string') return { isGif: false };
  const trimmed = text.trim();

  const tokenMatch = trimmed.match(/^\[\[gif:([^|\]]+)\|((?:https?:\/\/|\/api\/gifs\/image)[^\]\s]+)\]\]$/i);
  if (tokenMatch) {
    return {
      isGif: true,
      name: tokenMatch[1],
      fileUrl: resolveGifRenderUrl(tokenMatch[2]),
    };
  }

  const driveId = extractDriveFileId(trimmed);
  if (driveId) {
    const found = VIMORE_GIFS.find((g) => extractDriveFileId(g.file_url) === driveId);
    return {
      isGif: true,
      name: found?.name || 'vimore.gif',
      fileUrl: resolveGifRenderUrl(trimmed),
    };
  }

  if (/^https?:\/\/\S+\.gif(\?\S*)?$/i.test(trimmed)) {
    return {
      isGif: true,
      name: trimmed.split('/').pop()?.split('?')[0] || 'gif',
      fileUrl: trimmed,
    };
  }

  return { isGif: false };
}

export function getRecentGifs(): VimoreGifItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RECENT_GIFS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((g) => g && typeof g.file_url === 'string' && typeof g.name === 'string').slice(0, MAX_RECENT_GIFS);
  } catch {
    return [];
  }
}

export function recordRecentGif(gif: VimoreGifItem): VimoreGifItem[] {
  if (typeof window === 'undefined') return [];
  const current = getRecentGifs().filter((g) => g.file_url !== gif.file_url && g.name !== gif.name);
  const next = [gif, ...current].slice(0, MAX_RECENT_GIFS);
  try {
    localStorage.setItem(RECENT_GIFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota */
  }
  return next;
}

export function saveGifCatalogCache(items: VimoreGifItem[]): void {
  if (typeof window === 'undefined' || !items.length) return;
  try {
    localStorage.setItem(GIF_CATALOG_CACHE_KEY, JSON.stringify(items));
  } catch {
    /* ignore */
  }
}

export function loadGifCatalogCache(): VimoreGifItem[] {
  if (typeof window === 'undefined') return VIMORE_GIFS;
  try {
    const raw = localStorage.getItem(GIF_CATALOG_CACHE_KEY);
    if (!raw) return VIMORE_GIFS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    /* ignore */
  }
  return VIMORE_GIFS;
}
