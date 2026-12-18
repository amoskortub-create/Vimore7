'use client';

import { useEffect, useState } from 'react';
import { getGiftGifUrl, isBigGift, isGoldenBorderGift } from '@/lib/gift-gifs';
import { cn } from '@/lib/utils';

export interface PostGiftFloatPayload {
  giftId?: string;
  giftName?: string;
  giftEmoji?: string;
  senderName?: string;
  recipientUsername?: string;
  creditCost?: number;
}

interface ActivePostFloat extends PostGiftFloatPayload {
  key: string;
  gifUrl: string;
  isBig: boolean;
  isGolden: boolean;
}

const POST_GIFT_FLOAT_EVENT = 'vimore:post-gift-float';

export function triggerPostGiftFloat(payload: PostGiftFloatPayload) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<PostGiftFloatPayload>(POST_GIFT_FLOAT_EVENT, { detail: payload }));
}

export function PostGiftFloatOverlay() {
  const [floats, setFloats] = useState<ActivePostFloat[]>([]);

  useEffect(() => {
    const onGiftFloat = (ev: Event) => {
      const detail = (ev as CustomEvent<PostGiftFloatPayload>).detail;
      if (!detail) return;
      const key = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const gifUrl = getGiftGifUrl({
        giftId: detail.giftId,
        giftName: detail.giftName,
        giftEmoji: detail.giftEmoji,
      });
      const item: ActivePostFloat = {
        ...detail,
        key,
        gifUrl,
        isBig: isBigGift(detail.creditCost, detail.giftName, detail.giftEmoji),
        isGolden: isGoldenBorderGift(detail.giftName, detail.giftEmoji),
      };
      setFloats((prev) => [...prev.slice(-3), item]);
      window.setTimeout(() => {
        setFloats((prev) => prev.filter((f) => f.key !== key));
      }, 3400);
    };

    window.addEventListener(POST_GIFT_FLOAT_EVENT, onGiftFloat as EventListener);
    return () => {
      window.removeEventListener(POST_GIFT_FLOAT_EVENT, onGiftFloat as EventListener);
    };
  }, []);

  if (floats.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[450] overflow-hidden flex items-center justify-center"
      aria-hidden="true"
    >
      {floats.map((item) => (
        <div
          key={item.key}
          className="vimore-post-gift-float absolute flex flex-col items-center justify-center"
        >
          <div className="relative flex items-center justify-center">
            <div
              className={cn(
                'absolute -inset-6 rounded-full blur-2xl opacity-70',
                item.isGolden ? 'bg-amber-400/50' : item.isBig ? 'bg-purple-500/45' : 'bg-cyan-400/40'
              )}
            />
            <img
              src={item.gifUrl}
              alt={item.giftName || 'Gift'}
              className={cn(
                'relative z-10 object-contain drop-shadow-[0_12px_32px_rgba(0,0,0,0.65)]',
                item.isBig ? 'h-48 w-48 sm:h-56 sm:w-56' : 'h-40 w-40 sm:h-48 sm:w-48'
              )}
            />
          </div>
          {(item.giftName || item.recipientUsername) && (
            <div className="mt-1 rounded-full border border-white/20 bg-black/75 px-3.5 py-1 text-center backdrop-blur-md shadow-lg">
              <p className="text-[11px] font-black uppercase tracking-wider text-white">
                {item.giftName || 'Gift'}
                {item.creditCost ? ` · ${item.creditCost} C` : ''}
              </p>
              {item.recipientUsername && (
                <p className="text-[10px] font-bold text-cyan-300">
                  Sent to @{item.recipientUsername}
                </p>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
