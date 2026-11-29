'use client';

import Link from 'next/link';
import { Eye, Radio, Play, CheckCircle2, Sparkles } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useLive, type LiveStreamDoc } from '@/context/LiveContext';
import { isMediaUrl } from '@/lib/appwrite';
import { cn } from '@/lib/utils';

export function LiveFollowerBanner() {
  const { followedActiveLives } = useLive();
  if (!followedActiveLives.length) return null;

  const first = followedActiveLives[0];
  const extraCount = followedActiveLives.length - 1;

  return (
    <Link
      href={`/live/${encodeURIComponent(first.host_username)}`}
      className="block rounded-2xl border border-rose-500/30 bg-gradient-to-r from-rose-600/15 via-pink-500/10 to-purple-600/15 p-3.5 shadow-sm transition-transform active:scale-[0.99]"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            <Avatar className="h-11 w-11 ring-2 ring-rose-500 ring-offset-2 ring-offset-background">
              {isMediaUrl(first.host_avatar) && <AvatarImage src={first.host_avatar} />}
              <AvatarFallback>{first.host_name?.[0] || 'V'}</AvatarFallback>
            </Avatar>
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-rose-600 px-1.5 py-0.2 text-[8px] font-black uppercase tracking-wider text-white shadow">
              LIVE
            </span>
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-black text-foreground">
              {first.host_name} is LIVE now!
              {extraCount > 0 && (
                <span className="ml-1.5 text-xs font-bold text-rose-500">
                  +{extraCount} more
                </span>
              )}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {first.title} · {first.viewer_count || 0} watching
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-black uppercase tracking-wider text-white shadow">
          Join
        </span>
      </div>
    </Link>
  );
}

export function LiveHomeCarousel() {
  const { activeLives, openGoLiveFlow } = useLive();

  if (activeLives.length === 0) return null;

  return (
    <section className="rounded-[2rem] border border-rose-500/20 bg-white dark:bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-rose-600 text-white shadow">
            <Radio className="h-4 w-4 animate-pulse" />
          </div>
          <div>
            <p className="text-xs font-black uppercase tracking-tight leading-none">
              LIVE Now on ViMore
            </p>
            <p className="mt-0.5 text-[10px] font-bold uppercase tracking-widest text-rose-500">
              {activeLives.length} streaming
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void openGoLiveFlow()}
            className="rounded-xl bg-rose-600/10 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-rose-600 hover:bg-rose-600/20"
          >
            + Go LIVE
          </button>
          <Link
            href="/live"
            className="text-[10px] font-black uppercase tracking-widest text-primary hover:underline"
          >
            See All
          </Link>
        </div>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
        {activeLives.map((live) => (
          <Link
            key={live.$id}
            href={`/live/${encodeURIComponent(live.host_username)}`}
            className="group relative w-36 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-black aspect-[3/4] shadow-md transition-transform active:scale-95"
          >
            {isMediaUrl(live.cover_url || live.host_avatar) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={live.cover_url || live.host_avatar}
                alt={live.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-br from-rose-600 to-purple-800" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/30" />

            <div className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-white shadow">
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-ping" />
              LIVE
            </div>
            <div className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[9px] font-bold text-white backdrop-blur-sm">
              <Eye className="h-2.5 w-2.5" />
              {live.viewer_count || 0}
            </div>

            <div className="absolute bottom-2 left-2 right-2">
              <div className="flex items-center gap-1.5 mb-1">
                <Avatar className="h-6 w-6 ring-2 ring-rose-500">
                  {isMediaUrl(live.host_avatar) && <AvatarImage src={live.host_avatar} />}
                  <AvatarFallback className="text-[9px]">{live.host_name?.[0] || 'V'}</AvatarFallback>
                </Avatar>
                <span className="truncate text-[11px] font-black text-white">
                  {live.host_name}
                </span>
              </div>
              <p className="line-clamp-1 text-[10px] font-medium text-white/80">
                {live.title}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function LiveProfileCoverOverlay({ live }: { live: LiveStreamDoc }) {
  return (
    <Link
      href={`/live/${encodeURIComponent(live.host_username)}`}
      className="group absolute inset-0 z-20 flex flex-col justify-between overflow-hidden bg-black/65 p-4 text-white backdrop-blur-[2px]"
    >
      {isMediaUrl(live.cover_url || live.host_avatar) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={live.cover_url || live.host_avatar}
          alt={live.title}
          referrerPolicy="no-referrer"
          className="absolute inset-0 -z-10 h-full w-full object-cover opacity-55 transition-transform duration-500 group-hover:scale-105"
        />
      )}
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/30 to-black/50" />

      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1 text-xs font-black uppercase tracking-widest shadow-lg ring-2 ring-rose-400/60 animate-pulse">
          <Radio className="h-3.5 w-3.5" /> LIVE NOW
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs font-bold backdrop-blur-md">
          <Eye className="h-3.5 w-3.5 text-rose-400" /> {live.viewer_count || 0} watching
        </span>
      </div>

      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base sm:text-lg font-black">{live.title}</p>
          <p className="text-xs font-semibold text-white/75">{live.category}</p>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl bg-rose-600 px-4 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-xl group-hover:bg-rose-500">
          <Play className="h-3.5 w-3.5 fill-current" /> Tap to Join
        </span>
      </div>
    </Link>
  );
}

export function LiveReelsCard({ live }: { live: LiveStreamDoc }) {
  return (
    <div className="relative h-full w-full overflow-hidden bg-black text-white">
      {isMediaUrl(live.cover_url || live.host_avatar) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={live.cover_url || live.host_avatar}
          alt={live.title}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover opacity-80"
        />
      ) : (
        <div className="h-full w-full bg-gradient-to-br from-rose-700 via-purple-900 to-black" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/50" />

      <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
        <div className="relative mb-5">
          <div className="absolute -inset-2 rounded-full border-2 border-rose-500 animate-ping opacity-60" />
          <Avatar className="h-24 w-24 border-4 border-rose-500 shadow-2xl">
            {isMediaUrl(live.host_avatar) && <AvatarImage src={live.host_avatar} />}
            <AvatarFallback className="text-2xl">{live.host_name?.[0] || 'V'}</AvatarFallback>
          </Avatar>
          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-rose-600 px-3 py-0.5 text-[10px] font-black uppercase tracking-widest text-white shadow-lg">
            LIVE
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-lg font-black">
          <span>{live.host_name}</span>
          {live.host_verified && <CheckCircle2 className="h-4 w-4 text-cyan-400" />}
        </div>
        <p className="mt-1 text-sm font-bold text-white/90 max-w-xs line-clamp-2">
          {live.title}
        </p>
        <div className="mt-3 flex items-center gap-3 text-xs font-bold text-white/75">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
            <Eye className="h-3.5 w-3.5 text-rose-400" /> {live.viewer_count || 0} watching
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" /> {live.category}
          </span>
        </div>

        <Link href={`/live/${encodeURIComponent(live.host_username)}`} className="mt-6">
          <Button className="h-14 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 px-8 text-sm font-black uppercase tracking-widest text-white shadow-2xl shadow-rose-600/40 hover:opacity-95">
            <Radio className="mr-2 h-4 w-4 animate-pulse" /> Tap to Watch LIVE
          </Button>
        </Link>
      </div>
    </div>
  );
}
