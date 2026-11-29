'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, Eye, Radio, Sparkles, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { MainNav } from '@/components/layout/main-nav';
import { RightSidebar } from '@/components/layout/right-sidebar';
import { useLive } from '@/context/LiveContext';
import { usePosts } from '@/context/PostContext';
import { isMediaUrl } from '@/lib/appwrite';
import { cn } from '@/lib/utils';

export default function LiveDirectoryClient() {
  const {
    activeLives,
    isLoadingLives,
    openGoLiveFlow,
    refreshActiveLives,
    getLiveForUserId,
    getLiveForUsername,
  } = useLive();
  const { currentUser } = usePosts();

  useEffect(() => {
    void refreshActiveLives();
    const handleSync = () => {
      if (document.visibilityState === 'visible') {
        void refreshActiveLives();
      }
    };
    window.addEventListener('focus', handleSync);
    document.addEventListener('visibilitychange', handleSync);
    return () => {
      window.removeEventListener('focus', handleSync);
      document.removeEventListener('visibilitychange', handleSync);
    };
  }, [refreshActiveLives]);

  const myActiveLive =
    getLiveForUserId(currentUser?.$id) ?? getLiveForUsername(currentUser?.username);
  const amIBroadcasting = myActiveLive?.status === 'LIVE';

  const liveBroadcasters = activeLives.filter((live) => {
    const realtimeDoc =
      getLiveForUserId(live.host_id) ?? getLiveForUsername(live.host_username) ?? live;
    return realtimeDoc.status === 'LIVE';
  });

  return (
    <div className="flex min-h-screen bg-[#F7F9FC] dark:bg-[#050505] text-foreground">
      <aside className="hidden lg:block w-72 border-r border-border shrink-0 sticky top-0 h-screen">
        <MainNav />
      </aside>

      <main className="flex-1 min-w-0">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-border bg-white/85 dark:bg-card/85 px-4 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <Link href="/">
              <Button variant="ghost" size="icon" className="rounded-full">
                <ArrowLeft className="h-5 w-5" />
              </Button>
            </Link>
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-rose-600 text-white shadow">
                <Radio className="h-4 w-4 animate-pulse" />
                {liveBroadcasters.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-3 w-3">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
                    <span className="relative inline-flex h-3 w-3 rounded-full border-2 border-white bg-rose-500" />
                  </span>
                )}
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-lg font-black italic uppercase tracking-tight leading-none">
                    ViMore LIVE
                  </h1>
                  {liveBroadcasters.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-600/15 border border-rose-500/30 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-rose-500">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                      Live
                    </span>
                  )}
                </div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-rose-500">
                  {liveBroadcasters.length} broadcasting now
                </p>
              </div>
            </div>
          </div>

          {amIBroadcasting && myActiveLive ? (
            <Link
              href={`/live/${encodeURIComponent(myActiveLive.host_username)}?liveId=${encodeURIComponent(myActiveLive.$id)}`}
            >
              <Button className="h-10 rounded-2xl bg-rose-600 px-4 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-rose-600/30 hover:bg-rose-500">
                <span className="mr-2 flex h-2 w-2 rounded-full bg-white animate-ping" />
                Back to LIVE
              </Button>
            </Link>
          ) : (
            <Button
              onClick={() => void openGoLiveFlow()}
              className="h-10 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 px-4 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-rose-600/25"
            >
              <Radio className="mr-1.5 h-3.5 w-3.5" /> Go LIVE
            </Button>
          )}
        </header>

        <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
          {/* Self Broadcast Banner if logged-in user is currently LIVE */}
          {amIBroadcasting && myActiveLive && (
            <Link
              href={`/live/${encodeURIComponent(myActiveLive.host_username)}?liveId=${encodeURIComponent(myActiveLive.$id)}`}
              className="flex items-center justify-between gap-3 rounded-3xl border border-rose-500/35 bg-gradient-to-r from-rose-600/15 via-pink-600/10 to-transparent p-3.5 shadow-sm transition-colors hover:border-rose-500/60"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <Avatar className="h-12 w-12 ring-2 ring-rose-500 ring-offset-2 ring-offset-background animate-pulse">
                    {isMediaUrl(myActiveLive.host_avatar) && (
                      <AvatarImage src={myActiveLive.host_avatar} alt={myActiveLive.host_name} />
                    )}
                    <AvatarFallback>{myActiveLive.host_name?.[0] || 'V'}</AvatarFallback>
                  </Avatar>
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-rose-600 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider text-white shadow">
                    LIVE
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex h-2 w-2 rounded-full bg-rose-500 animate-ping" />
                    <p className="text-xs font-black uppercase tracking-wider text-rose-500">
                      You are broadcasting LIVE
                    </p>
                  </div>
                  <p className="truncate text-sm font-bold text-foreground">
                    {myActiveLive.title}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-rose-600 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-white">
                Open Studio
              </span>
            </Link>
          )}

          {/* Active Broadcasters Tray with Pulsating Rings & LIVE Badges */}
          {!isLoadingLives && liveBroadcasters.length > 0 && (
            <section aria-label="Users currently broadcasting">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-80" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-600" />
                  </span>
                  Currently Broadcasting
                </h2>
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {liveBroadcasters.length} live {liveBroadcasters.length === 1 ? 'host' : 'hosts'}
                </span>
              </div>

              <div className="flex gap-3 overflow-x-auto pb-1">
                {liveBroadcasters.map((live) => {
                  const realtimeDoc =
                    getLiveForUserId(live.host_id) ??
                    getLiveForUsername(live.host_username) ??
                    live;
                  const isBroadcasting = realtimeDoc.status === 'LIVE';
                  return (
                    <Link
                      key={`tray-${realtimeDoc.$id}`}
                      href={`/live/${encodeURIComponent(realtimeDoc.host_username)}?liveId=${encodeURIComponent(realtimeDoc.$id)}`}
                      className="group flex w-20 shrink-0 flex-col items-center gap-1.5 text-center"
                    >
                      <div className="relative">
                        {isBroadcasting && (
                          <span className="absolute -inset-1 rounded-full bg-gradient-to-tr from-rose-600 via-pink-500 to-amber-400 opacity-75 blur-[2px] animate-pulse" />
                        )}
                        <Avatar
                          className={cn(
                            'relative h-14 w-14 border-2 border-background transition-transform group-hover:scale-105',
                            isBroadcasting && 'ring-2 ring-rose-500'
                          )}
                        >
                          {isMediaUrl(realtimeDoc.host_avatar) && (
                            <AvatarImage
                              src={realtimeDoc.host_avatar}
                              alt={realtimeDoc.host_name}
                            />
                          )}
                          <AvatarFallback>{realtimeDoc.host_name?.[0] || 'V'}</AvatarFallback>
                        </Avatar>
                        {isBroadcasting && (
                          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full border border-background bg-rose-600 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider text-white shadow">
                            <span className="h-1 w-1 rounded-full bg-white animate-ping" />
                            LIVE
                          </span>
                        )}
                      </div>
                      <span className="w-full truncate text-[11px] font-bold text-foreground">
                        {realtimeDoc.host_name}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {isLoadingLives ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="aspect-[3/4] animate-pulse rounded-3xl bg-muted" />
              ))}
            </div>
          ) : liveBroadcasters.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-border bg-card px-6 py-20 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-500">
                <Radio className="h-8 w-8" />
              </div>
              <h2 className="text-xl font-black italic uppercase tracking-tight">
                No Active LIVE Streams Right Now
              </h2>
              <p className="mt-2 max-w-sm text-sm text-muted-foreground">
                Be the first to go LIVE and connect with followers in real time with multi-guest stages and gifts!
              </p>
              <Button
                onClick={() => void openGoLiveFlow()}
                className="mt-6 h-12 rounded-2xl bg-rose-600 px-7 font-black uppercase tracking-widest text-white"
              >
                Start a LIVE
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {liveBroadcasters.map((live) => {
                const liveStatus =
                  getLiveForUserId(live.host_id) ??
                  getLiveForUsername(live.host_username) ??
                  live;
                const isBroadcasting = liveStatus.status === 'LIVE';

                return (
                  <Link
                    key={liveStatus.$id}
                    href={`/live/${encodeURIComponent(liveStatus.host_username)}?liveId=${encodeURIComponent(liveStatus.$id)}`}
                    className="group relative aspect-[3/4] overflow-hidden rounded-3xl border border-white/10 bg-black shadow-lg transition-transform hover:-translate-y-1"
                  >
                    {isMediaUrl(liveStatus.cover_url || liveStatus.host_avatar) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={liveStatus.cover_url || liveStatus.host_avatar}
                        alt={liveStatus.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-rose-600 via-purple-700 to-black" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/40" />

                    {isBroadcasting && (
                      <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white shadow-lg shadow-rose-600/40">
                        <span className="relative flex h-2 w-2">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-90" />
                          <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
                        </span>
                        LIVE
                      </div>
                    )}
                    <div className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                      <Eye className="h-3 w-3 text-rose-400" /> {liveStatus.viewer_count || 0}
                    </div>

                    <div className="absolute bottom-3 left-3 right-3 space-y-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[9px] font-bold text-white backdrop-blur-sm">
                        <Sparkles className="h-2.5 w-2.5 text-amber-300" /> {liveStatus.category}
                      </span>
                      <div className="flex items-center gap-2">
                        <div className="relative shrink-0">
                          <Avatar
                            className={cn(
                              'h-7 w-7',
                              isBroadcasting
                                ? 'ring-2 ring-rose-500 animate-pulse'
                                : 'ring-1 ring-white/40'
                            )}
                          >
                            {isMediaUrl(liveStatus.host_avatar) && (
                              <AvatarImage
                                src={liveStatus.host_avatar}
                                alt={liveStatus.host_name}
                              />
                            )}
                            <AvatarFallback>{liveStatus.host_name?.[0] || 'V'}</AvatarFallback>
                          </Avatar>
                          {isBroadcasting && (
                            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-black bg-rose-500 animate-pulse" />
                          )}
                        </div>
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="truncate text-xs font-black text-white">
                            {liveStatus.host_name}
                          </span>
                          {liveStatus.host_verified && (
                            <CheckCircle2 className="h-3 w-3 text-cyan-400 shrink-0" />
                          )}
                          {isBroadcasting && (
                            <span className="shrink-0 rounded bg-rose-600/90 px-1 py-0.5 text-[8px] font-black uppercase tracking-wider text-white">
                              LIVE
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="line-clamp-2 text-xs font-medium text-white/85">
                        {liveStatus.title}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </main>

      <aside className="hidden xl:block w-80 border-l border-border shrink-0 sticky top-0 h-screen overflow-y-auto">
        <RightSidebar />
      </aside>
    </div>
  );
}
