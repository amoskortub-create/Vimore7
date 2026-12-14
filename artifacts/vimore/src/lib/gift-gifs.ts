export const LIKE_PARTICLE_GIFS = [
  '/gifts/like_heart.gif',
  '/gifts/love_heart.gif',
  '/gifts/fire.gif',
  '/gifts/star.gif',
] as const;

export const GIFT_ID_TO_GIF: Record<string, string> = {
  'gift-01': '/gifts/flower_bloom.gif',
  'gift-02': '/gifts/love_heart.gif',
  'gift-03': '/gifts/rose_flower.gif',
  'gift-04': '/gifts/love_letter.gif',
  'gift-05': '/gifts/crown.gif',
  'gift-06': '/gifts/basket_support.gif',
  'gift-07': '/gifts/hands_heart.gif',
  'gift-08': '/gifts/hands_heart.gif',
  'gift-09': '/gifts/bolt_energy.gif',
  'gift-10': '/gifts/love_heart.gif',
  'gift-11': '/gifts/flower_bloom.gif',
  'gift-12': '/gifts/palm_tree.gif',
  'gift-13': '/gifts/palm_tree.gif',
  'gift-14': '/gifts/palm_tree.gif',
  'gift-15': '/gifts/sun_horizon.gif',
  'gift-16': '/gifts/feast_bowl.gif',
  'gift-17': '/gifts/feast_bowl.gif',
  'gift-18': '/gifts/cake.gif',
  'gift-19': '/gifts/cake.gif',
  'gift-20': '/gifts/feast_bowl.gif',
  'gift-21': '/gifts/confetti_popper.gif',
  'gift-22': '/gifts/confetti_popper.gif',
  'gift-23': '/gifts/star.gif',
  'gift-24': '/gifts/victory_bell.gif',
  'gift-25': '/gifts/trophy.gif',
  'gift-26': '/gifts/music_notes.gif',
  'gift-27': '/gifts/music_notes.gif',
  'gift-28': '/gifts/music_notes.gif',
  'gift-29': '/gifts/microphone_live.gif',
  'gift-30': '/gifts/microphone_live.gif',
  'gift-31': '/gifts/gift_box.gif',
  'gift-32': '/gifts/rocket.gif',
  'gift-33': '/gifts/sun_horizon.gif',
  'gift-34': '/gifts/airplane_sky.gif',
  'gift-35': '/gifts/globe_glow.gif',
  'gift-36': '/gifts/trophy.gif',
  'gift-37': '/gifts/star.gif',
  'gift-38': '/gifts/trophy.gif',
  'gift-39': '/gifts/crown.gif',
  'gift-40': '/gifts/credits_coins.gif',
  'gift-41': '/gifts/house.gif',
  'gift-42': '/gifts/fire.gif',
  'gift-43': '/gifts/like_heart.gif',
  'gift-44': '/gifts/money_bag.gif',
  'gift-45': '/gifts/car.gif',
  'gift-46': '/gifts/eagle.gif',
  'gift-47': '/gifts/lion.gif',
  'gift-48': '/gifts/star.gif',
  'gift-49': '/gifts/momo_phone.gif',
  'gift-50': '/gifts/diamond.gif',
};

const EMOJI_TO_GIF: Record<string, string> = {
  '👍': '/gifts/like_heart.gif',
  '❤️': '/gifts/like_heart.gif',
  '🧡': '/gifts/like_heart.gif',
  '💖': '/gifts/love_heart.gif',
  '💗': '/gifts/love_heart.gif',
  '💞': '/gifts/love_heart.gif',
  '🫶': '/gifts/love_heart.gif',
  '🔥': '/gifts/fire.gif',
  '👑': '/gifts/crown.gif',
  '💰': '/gifts/money_bag.gif',
  '🎁': '/gifts/gift_box.gif',
  '🏆': '/gifts/trophy.gif',
  '🥇': '/gifts/trophy.gif',
  '🥈': '/gifts/trophy.gif',
  '🏅': '/gifts/credits_coins.gif',
  '🚀': '/gifts/rocket.gif',
  '📱': '/gifts/momo_phone.gif',
  '🪙': '/gifts/credits_coins.gif',
  '💎': '/gifts/diamond.gif',
  '⭐': '/gifts/star.gif',
  '🌟': '/gifts/star.gif',
  '✨': '/gifts/star.gif',
  '🌹': '/gifts/rose_flower.gif',
  '🌷': '/gifts/flower_bloom.gif',
  '🌼': '/gifts/flower_bloom.gif',
  '🎂': '/gifts/cake.gif',
  '🍫': '/gifts/cake.gif',
  '🚗': '/gifts/car.gif',
  '🏡': '/gifts/house.gif',
  '🏠': '/gifts/house.gif',
  '🦁': '/gifts/lion.gif',
  '🦅': '/gifts/eagle.gif',
  '🕊️': '/gifts/eagle.gif',
  '💌': '/gifts/love_letter.gif',
  '🧺': '/gifts/basket_support.gif',
  '🤝': '/gifts/hands_heart.gif',
  '🙏': '/gifts/hands_heart.gif',
  '⚡': '/gifts/bolt_energy.gif',
  '🌿': '/gifts/palm_tree.gif',
  '🍃': '/gifts/palm_tree.gif',
  '🌴': '/gifts/palm_tree.gif',
  '🌅': '/gifts/sun_horizon.gif',
  '🏖️': '/gifts/sun_horizon.gif',
  '🍲': '/gifts/feast_bowl.gif',
  '🍚': '/gifts/feast_bowl.gif',
  '🍽️': '/gifts/feast_bowl.gif',
  '🎉': '/gifts/confetti_popper.gif',
  '🎊': '/gifts/confetti_popper.gif',
  '🔔': '/gifts/victory_bell.gif',
  '🎵': '/gifts/music_notes.gif',
  '🎧': '/gifts/music_notes.gif',
  '🎶': '/gifts/music_notes.gif',
  '🔊': '/gifts/microphone_live.gif',
  '🎤': '/gifts/microphone_live.gif',
  '✈️': '/gifts/airplane_sky.gif',
  '🎫': '/gifts/rocket.gif',
  '🧳': '/gifts/gift_box.gif',
  '🌍': '/gifts/globe_glow.gif',
  '👏': '/gifts/fire.gif',
  '👨‍👩‍👧‍👦': '/gifts/car.gif',
  '🌊': '/gifts/lion.gif',
  '👁️': '/gifts/momo_phone.gif',
};

const KEYWORD_GIF_RULES: Array<{ test: RegExp; url: string }> = [
  { test: /crown|king|queen/i, url: '/gifts/crown.gif' },
  { test: /trophy|grand finale|first win|silver goal/i, url: '/gifts/trophy.gif' },
  { test: /rocket|airport/i, url: '/gifts/rocket.gif' },
  { test: /diamond|luxury/i, url: '/gifts/diamond.gif' },
  { test: /lion|wave/i, url: '/gifts/lion.gif' },
  { test: /eagle|peace/i, url: '/gifts/eagle.gif' },
  { test: /momo|phone|mindful/i, url: '/gifts/momo_phone.gif' },
  { test: /money|unity/i, url: '/gifts/money_bag.gif' },
  { test: /credit|coin|medal/i, url: '/gifts/credits_coins.gif' },
  { test: /fire|flame|cheer/i, url: '/gifts/fire.gif' },
  { test: /love heart|sweet heart|helping hand/i, url: '/gifts/love_heart.gif' },
  { test: /like|neighborhood/i, url: '/gifts/like_heart.gif' },
  { test: /rose/i, url: '/gifts/rose_flower.gif' },
  { test: /flower|bloom|petal/i, url: '/gifts/flower_bloom.gif' },
  { test: /letter/i, url: '/gifts/love_letter.gif' },
  { test: /cake|cocoa/i, url: '/gifts/cake.gif' },
  { test: /car|together/i, url: '/gifts/car.gif' },
  { test: /house|hometown|home/i, url: '/gifts/house.gif' },
  { test: /star|glow|momentum/i, url: '/gifts/star.gif' },
  { test: /gift|box|travel bag/i, url: '/gifts/gift_box.gif' },
  { test: /bell/i, url: '/gifts/victory_bell.gif' },
  { test: /confetti|party/i, url: '/gifts/confetti_popper.gif' },
  { test: /mic|stage|sound/i, url: '/gifts/microphone_live.gif' },
  { test: /music|beat|vibe|studio/i, url: '/gifts/music_notes.gif' },
  { test: /sky|plane|flight/i, url: '/gifts/airplane_sky.gif' },
  { test: /global|globe/i, url: '/gifts/globe_glow.gif' },
  { test: /sun|horizon|coastline/i, url: '/gifts/sun_horizon.gif' },
  { test: /forest|leaf|palm|rainforest/i, url: '/gifts/palm_tree.gif' },
  { test: /feast|rice|market/i, url: '/gifts/feast_bowl.gif' },
  { test: /bolt|power|boost/i, url: '/gifts/bolt_energy.gif' },
  { test: /basket/i, url: '/gifts/basket_support.gif' },
  { test: /kindness|blessing|hand/i, url: '/gifts/hands_heart.gif' },
];

export function getGiftGifUrl(opts: {
  giftId?: string;
  giftName?: string;
  giftEmoji?: string;
}): string {
  const id = String(opts.giftId || '').trim().toLowerCase();
  if (id && GIFT_ID_TO_GIF[id]) {
    return GIFT_ID_TO_GIF[id];
  }
  const emoji = String(opts.giftEmoji || '').trim();
  if (emoji && EMOJI_TO_GIF[emoji]) {
    return EMOJI_TO_GIF[emoji];
  }
  const name = String(opts.giftName || '').trim();
  if (name) {
    for (const rule of KEYWORD_GIF_RULES) {
      if (rule.test.test(name)) {
        return rule.url;
      }
    }
  }
  return '/gifts/gift_box.gif';
}

export function isGoldenBorderGift(giftName?: string, giftEmoji?: string): boolean {
  const text = `${giftName || ''} ${giftEmoji || ''}`;
  return /crown|trophy|rocket|grand finale|airport|👑|🏆|🚀|🥇/i.test(text);
}

export function isBigGift(creditCost?: number, giftName?: string, giftEmoji?: string): boolean {
  if (Number(creditCost || 0) >= 100) return true;
  const text = `${giftName || ''} ${giftEmoji || ''}`;
  return /lion|eagle|crown|trophy|rocket|diamond|car|house|🦁|🦅|👑|🏆|🚀|💎|🚗|🏡/i.test(text);
}
