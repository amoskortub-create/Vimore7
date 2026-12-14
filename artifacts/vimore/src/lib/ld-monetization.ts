export const GIFT_CATEGORIES = [
  { id: 'love', label: 'Love', emoji: '💞' },
  { id: 'nature', label: 'Nature', emoji: '🌿' },
  { id: 'food', label: 'Food', emoji: '🍽️' },
  { id: 'celebration', label: 'Celebration', emoji: '🎉' },
  { id: 'support', label: 'Support', emoji: '🤝' },
  { id: 'music', label: 'Music', emoji: '🎵' },
  { id: 'travel', label: 'Travel', emoji: '✈️' },
  { id: 'achievement', label: 'Achievement', emoji: '🏆' },
  { id: 'community', label: 'Community', emoji: '🌍' },
  { id: 'wellness', label: 'Wellness', emoji: '✨' },
] as const;

export const GIFT_ITEMS = [
  { id: 'gift-01', name: 'Like Heart', emoji: '❤️', gifUrl: '/gifts/like_heart.gif', priceCredits: 2, category: 'love' },
  { id: 'gift-02', name: 'Love Heart', emoji: '💖', gifUrl: '/gifts/love_heart.gif', priceCredits: 10, category: 'love' },
  { id: 'gift-03', name: 'Rose Flower', emoji: '🌹', gifUrl: '/gifts/rose_flower.gif', priceCredits: 25, category: 'love' },
  { id: 'gift-04', name: 'Love Letter', emoji: '💌', gifUrl: '/gifts/love_letter.gif', priceCredits: 60, category: 'love' },
  { id: 'gift-05', name: 'Crown', emoji: '👑', gifUrl: '/gifts/crown.gif', priceCredits: 120, category: 'love' },
  { id: 'gift-06', name: 'Gift Box', emoji: '🎁', gifUrl: '/gifts/gift_box.gif', priceCredits: 15, category: 'support' },
  { id: 'gift-07', name: 'MoMo Phone', emoji: '📱', gifUrl: '/gifts/momo_phone.gif', priceCredits: 50, category: 'support' },
  { id: 'gift-08', name: 'Credits Coins', emoji: '🪙', gifUrl: '/gifts/credits_coins.gif', priceCredits: 75, category: 'support' },
  { id: 'gift-09', name: 'Fire', emoji: '🔥', gifUrl: '/gifts/fire.gif', priceCredits: 20, category: 'support' },
  { id: 'gift-10', name: 'Money Bag', emoji: '💰', gifUrl: '/gifts/money_bag.gif', priceCredits: 200, category: 'support' },
  { id: 'gift-11', name: 'Sunrise Petal', emoji: '🌼', gifUrl: '/gifts/flower_bloom.gif', priceCredits: 2, category: 'nature' },
  { id: 'gift-12', name: 'Forest Calm', emoji: '🌿', gifUrl: '/gifts/leaf_nature.gif', priceCredits: 12, category: 'nature' },
  { id: 'gift-13', name: 'Leaf Blessing', emoji: '🍃', gifUrl: '/gifts/leaf_nature.gif', priceCredits: 35, category: 'nature' },
  { id: 'gift-14', name: 'Rainforest Glow', emoji: '🌴', gifUrl: '/gifts/leaf_nature.gif', priceCredits: 85, category: 'nature' },
  { id: 'gift-15', name: 'Golden Horizon', emoji: '🌅', gifUrl: '/gifts/star.gif', priceCredits: 180, category: 'nature' },
  { id: 'gift-16', name: 'Market Feast', emoji: '🍲', gifUrl: '/gifts/food_feast.gif', priceCredits: 4, category: 'food' },
  { id: 'gift-17', name: 'Palm Rice', emoji: '🍚', gifUrl: '/gifts/food_feast.gif', priceCredits: 15, category: 'food' },
  { id: 'gift-18', name: 'Cake', emoji: '🎂', gifUrl: '/gifts/cake.gif', priceCredits: 45, category: 'food' },
  { id: 'gift-19', name: 'Cocoa Joy', emoji: '🍫', gifUrl: '/gifts/food_feast.gif', priceCredits: 110, category: 'food' },
  { id: 'gift-20', name: 'Feast Table', emoji: '🍽️', gifUrl: '/gifts/food_feast.gif', priceCredits: 250, category: 'food' },
  { id: 'gift-21', name: 'Party Pop', emoji: '🎉', gifUrl: '/gifts/party_pop.gif', priceCredits: 8, category: 'celebration' },
  { id: 'gift-22', name: 'Confetti Burst', emoji: '🎊', gifUrl: '/gifts/party_pop.gif', priceCredits: 30, category: 'celebration' },
  { id: 'gift-23', name: 'Star', emoji: '⭐', gifUrl: '/gifts/star.gif', priceCredits: 75, category: 'celebration' },
  { id: 'gift-24', name: 'Victory Bell', emoji: '🔔', gifUrl: '/gifts/bell_win.gif', priceCredits: 160, category: 'celebration' },
  { id: 'gift-25', name: 'Trophy', emoji: '🏆', gifUrl: '/gifts/trophy.gif', priceCredits: 350, category: 'celebration' },
  { id: 'gift-26', name: 'Street Beat', emoji: '🎵', gifUrl: '/gifts/music_note.gif', priceCredits: 5, category: 'music' },
  { id: 'gift-27', name: 'Studio Spark', emoji: '🎧', gifUrl: '/gifts/music_note.gif', priceCredits: 25, category: 'music' },
  { id: 'gift-28', name: 'Vibe Mix', emoji: '🎶', gifUrl: '/gifts/music_note.gif', priceCredits: 70, category: 'music' },
  { id: 'gift-29', name: 'Sound Wave', emoji: '🔊', gifUrl: '/gifts/music_note.gif', priceCredits: 150, category: 'music' },
  { id: 'gift-30', name: 'Live Stage', emoji: '🎤', gifUrl: '/gifts/music_note.gif', priceCredits: 300, category: 'music' },
  { id: 'gift-31', name: 'Travel Bag', emoji: '🧳', gifUrl: '/gifts/gift_box.gif', priceCredits: 10, category: 'travel' },
  { id: 'gift-32', name: 'Airport Pass', emoji: '🎫', gifUrl: '/gifts/airplane.gif', priceCredits: 40, category: 'travel' },
  { id: 'gift-33', name: 'Coastline Escape', emoji: '🏖️', gifUrl: '/gifts/wave_water.gif', priceCredits: 100, category: 'travel' },
  { id: 'gift-34', name: 'Rocket', emoji: '🚀', gifUrl: '/gifts/rocket.gif', priceCredits: 220, category: 'travel' },
  { id: 'gift-35', name: 'Eagle', emoji: '🦅', gifUrl: '/gifts/eagle.gif', priceCredits: 400, category: 'travel' },
  { id: 'gift-36', name: 'First Win', emoji: '🥇', gifUrl: '/gifts/medal.gif', priceCredits: 15, category: 'achievement' },
  { id: 'gift-37', name: 'Momentum Star', emoji: '🌟', gifUrl: '/gifts/star.gif', priceCredits: 55, category: 'achievement' },
  { id: 'gift-38', name: 'Silver Goal', emoji: '🥈', gifUrl: '/gifts/medal.gif', priceCredits: 140, category: 'achievement' },
  { id: 'gift-39', name: 'Lion', emoji: '🦁', gifUrl: '/gifts/lion.gif', priceCredits: 450, category: 'achievement' },
  { id: 'gift-40', name: 'Legend Medal', emoji: '🏅', gifUrl: '/gifts/medal.gif', priceCredits: 280, category: 'achievement' },
  { id: 'gift-41', name: 'House', emoji: '🏠', gifUrl: '/gifts/house.gif', priceCredits: 180, category: 'community' },
  { id: 'gift-42', name: 'Community Cheer', emoji: '👏', gifUrl: '/gifts/clap_hands.gif', priceCredits: 28, category: 'community' },
  { id: 'gift-43', name: 'Neighborhood Lift', emoji: '🧡', gifUrl: '/gifts/love_heart.gif', priceCredits: 80, category: 'community' },
  { id: 'gift-44', name: 'Unity Circle', emoji: '🤝', gifUrl: '/gifts/clap_hands.gif', priceCredits: 190, category: 'community' },
  { id: 'gift-45', name: 'Car', emoji: '🚗', gifUrl: '/gifts/car.gif', priceCredits: 320, category: 'community' },
  { id: 'gift-46', name: 'Peace Euphoria', emoji: '🕊️', gifUrl: '/gifts/sparkles_glow.gif', priceCredits: 10, category: 'wellness' },
  { id: 'gift-47', name: 'Calm Wave', emoji: '🌊', gifUrl: '/gifts/wave_water.gif', priceCredits: 50, category: 'wellness' },
  { id: 'gift-48', name: 'Glow Ritual', emoji: '✨', gifUrl: '/gifts/sparkles_glow.gif', priceCredits: 150, category: 'wellness' },
  { id: 'gift-49', name: 'Mindful Crown', emoji: '👑', gifUrl: '/gifts/crown.gif', priceCredits: 300, category: 'wellness' },
  { id: 'gift-50', name: 'Diamond', emoji: '💎', gifUrl: '/gifts/diamond.gif', priceCredits: 500, category: 'wellness' },
] as const;

export function validateCreatorEligibility(followerCount: number | string, minimumFollowers: number | string = 1000): boolean {
  const count = Number(followerCount || 0);
  return Number.isFinite(count) && count >= Number(minimumFollowers || 0);
}

export function isValidOrangeMoneyNumber(value: string): boolean {
  if (!value || typeof value !== 'string') return false;
  const cleaned = value.trim().replace(/\s+/g, '');
  if (!cleaned) return false;
  if (cleaned.startsWith('+231')) {
    const tail = cleaned.slice(4);
    return /^\d{8,11}$/.test(tail) && tail.length >= 8 && tail.length <= 11;
  }
  if (cleaned.startsWith('07') || cleaned.startsWith('08') || cleaned.startsWith('05')) {
    return /^0\d{8,12}$/.test(cleaned) && cleaned.length >= 9 && cleaned.length <= 13;
  }
  return false;
}

export default {
  GIFT_CATEGORIES,
  GIFT_ITEMS,
  validateCreatorEligibility,
  isValidOrangeMoneyNumber,
};
