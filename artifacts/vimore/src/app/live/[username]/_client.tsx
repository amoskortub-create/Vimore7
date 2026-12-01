'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, Radio, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authFetch } from '@/lib/auth-fetch';
import { usePosts } from '@/context/PostContext';
import { LiveHostScreen } from '@/components/live/LiveHostScreen';
import { LiveViewerScreen } from '@/components/live/LiveViewerScreen';

export default function LiveRoomClient({ username }: { username: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, isLoading: authLoading } = usePosts();

  const currentUserId = currentUser?.$id || '';
  const liveIdParam = searchParams?.get('liveId') || '';
  const [joinData, setJoinData] = useState<{
    live: any;
    token: string;
    serverUrl: string;
    snapshot?: any;
    beautyFilter?: string;
    lowBandwidth?: boolean;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadedRoomKeyRef = useRef<string>('');
  const routerRef = useRef(router);
  routerRef.current = router;

  useEffect(() => {
    if (authLoading) return;
    if (!currentUserId) {
      routerRef.current.replace(`/login?redirect=${encodeURIComponent(`/live/${username}`)}`);
      return;
    }

    const roomKey = `${currentUserId}::${liveIdParam}::${username}`;
    if (loadedRoomKeyRef.current === roomKey) {
      return;
    }

    let cancelled = false;
    const connect = async () => {
      setIsLoading(true);
      setErrorMsg(null);

      // 1. Host just launched via GoLiveModal: pick up instant bootstrap token safely (StrictMode-safe)
      if (liveIdParam) {
        try {
          const storageKey = `vimore_live_bootstrap_${liveIdParam}`;
          const cached = sessionStorage.getItem(storageKey);
          if (cached) {
            const parsed = JSON.parse(cached);
            if (!cancelled && parsed?.token && parsed?.snapshot?.live) {
              loadedRoomKeyRef.current = roomKey;
              setJoinData({
                live: parsed.snapshot.live,
                token: parsed.token,
                serverUrl: parsed.serverUrl,
                snapshot: parsed.snapshot,
                beautyFilter: parsed.beautyFilter,
                lowBandwidth: parsed.lowBandwidth,
              });
              setIsLoading(false);
              window.setTimeout(() => {
                try {
                  sessionStorage.removeItem(storageKey);
                } catch {}
              }, 3000);
              return;
            }
          }
        } catch {}
      }

      // 2. Otherwise join via /api/live/join (if currentUser is host, backend skips viewer increment & forces host mode)
      try {
        const res = await authFetch('/api/live/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(liveIdParam ? { liveId: liveIdParam } : {}),
            username: decodeURIComponent(username).replace(/^@/, ''),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.token || !data?.live) {
          throw new Error(data?.error || 'This creator is not LIVE right now.');
        }
        if (!cancelled) {
          loadedRoomKeyRef.current = roomKey;
          setJoinData({
            live: data.live,
            token: data.token,
            serverUrl: data.serverUrl,
            snapshot: data,
          });
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Unable to join LIVE stream.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void connect();
    return () => {
      cancelled = true;
    };
  }, [authLoading, currentUserId, liveIdParam, username]);

  if (isLoading || authLoading) {
    return (
      <div className="fixed inset-0 z-[130] flex flex-col items-center justify-center bg-[#06070c] text-white space-y-4">
        <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl bg-rose-600/20 border border-rose-500/40">
          <Radio className="h-9 w-9 text-rose-500 animate-pulse" />
        </div>
        <div className="flex items-center gap-2 text-sm font-black uppercase tracking-widest">
          <Loader2 className="h-4 w-4 animate-spin text-rose-400" />
          Connecting to @{decodeURIComponent(username)}&apos;s LIVE...
        </div>
      </div>
    );
  }

  if (errorMsg || !joinData) {
    return (
      <div className="fixed inset-0 z-[130] flex flex-col items-center justify-center bg-[#06070c] p-6 text-center text-white">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 text-white/60">
          <Radio className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-black italic uppercase tracking-tight">
          Stream Offline
        </h1>
        <p className="mt-2 max-w-sm text-sm text-white/65">
          {errorMsg || `@${decodeURIComponent(username)} is not streaming right now.`}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href={`/profile/${encodeURIComponent(decodeURIComponent(username).replace(/^@/, ''))}`}>
            <Button variant="outline" className="h-11 rounded-2xl border-white/15 bg-white/5 text-white">
              View Profile
            </Button>
          </Link>
          <Link href="/live">
            <Button className="h-11 rounded-2xl bg-rose-600 px-6 font-black text-white">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Browse Active LIVEs
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  // STRICT SEPARATION: Force Host Screen ONLY when currentUser.$id === live.host_id
  const isHost = Boolean(currentUser?.$id && currentUser.$id === joinData.live.host_id);

  if (isHost) {
    return (
      <LiveHostScreen
        initialLive={joinData.live}
        initialToken={joinData.token}
        initialServerUrl={joinData.serverUrl}
        initialSnapshot={joinData.snapshot}
        initialBeautyFilter={joinData.beautyFilter}
        initialLowBandwidth={joinData.lowBandwidth}
        onExit={() => router.push('/')}
      />
    );
  }

  return (
    <LiveViewerScreen
      initialLive={joinData.live}
      initialToken={joinData.token}
      initialServerUrl={joinData.serverUrl}
      initialSnapshot={joinData.snapshot}
      initialBeautyFilter={joinData.beautyFilter}
      initialLowBandwidth={joinData.lowBandwidth}
      onExit={() => router.push('/')}
    />
  );
}
