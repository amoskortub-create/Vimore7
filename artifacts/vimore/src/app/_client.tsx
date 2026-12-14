
"use client";

import { useMemo, useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Header } from "@/components/layout/header";
import { SubHeader } from "@/components/layout/sub-header";
import { PostCard } from "@/components/post/post-card";
import { Stories } from "@/components/feed/stories";
import { SuggestedFollows } from "@/components/feed/suggested-follows";
import { RightSidebar } from "@/components/layout/right-sidebar";
import { MainNav } from "@/components/layout/main-nav";
import { usePosts } from "@/context/PostContext";
import { useTranslation } from "@/context/LanguageContext";
import { cn } from "@/lib/utils";
import { Rocket, Loader2, Mail, ChevronDown, WifiOff, CheckCircle2, Sparkles, Store } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { account } from "@/lib/appwrite";
import { Button } from "@/components/ui/button";
import { CreateStoryModal } from "@/components/feed/create-story-modal";
import { useFeedSignal } from "@/context/FeedSignalContext";
import { AcronymRibbon } from "@/components/branding/acronym-meaning";
import { listAllStores, isStoreBoosted, getStoreLogoUrl } from "@/lib/stores";
import { cached } from "@/lib/client-cache";
import { useNetwork } from "@/context/NetworkContext";
import { getAdaptivePreview } from "@/lib/adaptive-media";
import { LiveFollowerBanner, LiveHomeCarousel } from "@/components/live/LivePreviewWidgets";
import {
  buildRandomAdSlots,
  isCampaignActiveAndValid,
  isCampaignVideo,
  matchesAdPlacement,
  pickCampaignForSlot,
  seededShuffle,
} from "@/lib/ad-placement";

function FeedStoreStrip() {
  const router = useRouter();
  const { tier } = useNetwork();
  const [boostedStores, setBoostedStores] = useState<any[]>([]);
  const [isNearViewport, setIsNearViewport] = useState(false);
  const sectionRef = useRef<HTMLDivElement>(null);
  const seed = useRef(Math.floor(Math.random() * 0x7fffffff));

  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: tier === 'lite' ? '250px' : '600px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [tier]);

  useEffect(() => {
    if (!isNearViewport) return;
    cached('feed:boosted-stores', () => listAllStores(tier === 'lite' ? 30 : 60), 2 * 60 * 1000)
      .then((all) => {
        const boosted = all.filter(isStoreBoosted);
        setBoostedStores(seededShuffle(boosted, seed.current));
      })
      .catch(() => {});
  }, [isNearViewport, tier]);

  if (!isNearViewport || boostedStores.length === 0) return <div ref={sectionRef} className="min-h-2" aria-hidden="true" />;

  return (
    <div ref={sectionRef} className="bg-white dark:bg-card rounded-[2rem] overflow-hidden border border-border/40 shadow-sm">
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow">
            <Sparkles className="h-3.5 w-3.5 text-white" />
          </div>
          <div>
            <p className="text-[12px] font-black uppercase tracking-tight leading-none">Featured Stores</p>
            <p className="text-[9px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest mt-0.5">Boosted to top</p>
          </div>
        </div>
        <Link href="/marketplace" className="text-[10px] font-black text-primary uppercase tracking-widest hover:underline">
          See All
        </Link>
      </div>
      <div className="overflow-x-auto pb-4 pt-2 px-4 scrollbar-none">
        <div className="flex gap-3 w-max">
          {boostedStores.map((store) => (
            <button
              key={store.$id}
              onClick={() => router.push(`/marketplace/store/${store.$id}`)}
              className="flex flex-col items-start w-[140px] group active:scale-95 transition-transform"
            >
              <div className="relative w-[140px] h-[100px] rounded-2xl overflow-hidden bg-gradient-to-br from-amber-400/10 to-orange-500/10 border border-amber-200/40 dark:border-amber-700/30 mb-2 flex items-center justify-center">
                {store.logo_file_id ? (
                  <Image src={getStoreLogoUrl(store.logo_file_id)} alt={store.store_name} fill className="object-cover" sizes="140px" />
                ) : (
                  <Store className="w-8 h-8 text-amber-500/50" />
                )}
                <div className="absolute top-1.5 right-1.5">
                  <span className="text-[7px] font-black uppercase tracking-widest bg-amber-400 text-white px-1.5 py-0.5 rounded-full">
                    ✨ Featured
                  </span>
                </div>
              </div>
              <p className="text-[11px] font-black truncate w-full text-left leading-tight">{store.store_name}</p>
              <p className="text-[9px] text-muted-foreground truncate w-full text-left">{store.category}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function EmailVerificationGate({ email }: { email?: string }) {
  const [resendLoading, setResendLoading] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const { logout } = usePosts();
  const { t } = useTranslation();

  const handleResend = async () => {
    setResendLoading(true);
    try {
      const verifyUrl = window.location.origin + '/auth/verify';
      await account.createVerification(verifyUrl);
      setResendSent(true);
    } catch { /* ignore */ } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center p-6 text-center">
      <div className="w-full max-w-sm space-y-8 animate-in fade-in zoom-in-95 duration-500">
        <div className="h-24 w-24 bg-amber-500/10 rounded-full flex items-center justify-center mx-auto border-2 border-amber-500/20">
          <Mail className="h-12 w-12 text-amber-400" />
        </div>
        <div className="space-y-3">
          <h2 className="text-2xl font-black italic uppercase tracking-tighter text-white">{t('home_verify_title')}</h2>
          <p className="text-white/60 font-medium text-sm leading-relaxed">
            Your account is not verified yet.{email && <> Check <span className="font-bold text-white">{email}</span> for</>} the verification link we sent when you signed up.
          </p>
          <p className="text-white/30 text-xs font-medium">Check your spam folder if you don't see it.</p>
        </div>
        {resendSent ? (
          <div className="flex items-center justify-center gap-2 bg-green-500/10 border border-green-500/20 rounded-2xl p-4">
            <CheckCircle2 className="h-5 w-5 text-green-400" />
            <span className="text-sm font-bold text-green-400">Verification email sent! Check your inbox.</span>
          </div>
        ) : (
          <Button
            onClick={handleResend}
            disabled={resendLoading}
            className="w-full h-12 rounded-2xl bg-primary text-white font-black italic uppercase tracking-widest text-sm"
          >
            {resendLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : t('home_resend_btn')}
          </Button>
        )}
        <button
          onClick={() => logout()}
          className="w-full text-sm font-bold text-white/30 hover:text-white/60 transition-colors py-1"
        >
          {t('home_sign_out')}
        </button>
      </div>
    </div>
  );
}

const FEED_CACHE_KEY = 'vimore_feed_cache_v1';
const MAX_CACHED_POSTS = 15;

export default function Home() {
  const router = useRouter();
  const { t } = useTranslation();
  const { posts, campaigns, isLoading, initError, followingUsernames, followingUserIds, friendUsernames, seenPostIds, isAuthenticated, isOffline, currentUser, triggerHaptic, loadMoreFeed, hasMoreFeed, isFeedLoading, feedLoadError, settings, blockedUsernames, mutedUserNames } = usePosts();
  const { tier } = useNetwork();
  const { newFollowingPostsCount, clearNewPosts, uploadProgress } = useFeedSignal();
  const [isStoryModalOpen, setIsStoryModalOpen] = useState(false);
  const [activeStream, setActiveStream] = useState<'foryou' | 'following'>(settings.defaultStream || 'foryou');
  const hasUserSwitchedStreamRef = useRef(false);

  useEffect(() => {
    if (!hasUserSwitchedStreamRef.current && settings.defaultStream) {
      setActiveStream(settings.defaultStream);
    }
  }, [settings.defaultStream]);

  const [cachedPosts, setCachedPosts] = useState<any[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const saved = localStorage.getItem(FEED_CACHE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const loadTriggerRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const weights = useRef<Record<string, number>>({});
  const sessionSeen = useRef<Set<string>>(new Set());
  const feedSessionSeedRef = useRef<number>(Math.floor(Math.random() * 0x7fffffff));
  const isLoadingMoreRef = useRef(false);
  const feedInsertionPositionsRef = useRef<{
    userId: string;
    storePos: number;
    suggestPos: number;
  } | null>(null);
  const feedRelationsRef = useRef<{
    userId: string;
    following: Set<string>;
    followingIds: Set<string>;
    friends: Set<string>;
  }>({ userId: '', following: new Set(), followingIds: new Set(), friends: new Set() });

  // Snapshot following/friends once loaded so social graph actions don't abruptly jump visible cards
  if (
    !isLoading &&
    currentUser &&
    (feedRelationsRef.current.userId !== currentUser.$id ||
      (feedRelationsRef.current.following.size === 0 && followingUsernames.size > 0) ||
      (feedRelationsRef.current.followingIds.size === 0 && followingUserIds.size > 0))
  ) {
    feedRelationsRef.current = {
      userId: currentUser.$id,
      following: new Set(followingUsernames),
      followingIds: new Set(followingUserIds),
      friends: new Set(friendUsernames),
    };
  }

  useEffect(() => {
    if (!isLoading && sessionSeen.current.size === 0) {
      seenPostIds.forEach(id => sessionSeen.current.add(id));
    }
  }, [isLoading, seenPostIds]);

  useEffect(() => {
    if (posts.length === 0 || isOffline) return;
    const timer = window.setTimeout(() => {
      try {
        const toCache = posts.slice(0, MAX_CACHED_POSTS).map((p: any) => ({
          $id: p.$id,
          user: p.user,
          content: p.content,
          image: p.image,
          videoUrl: p.videoUrl,
          likes: p.likes,
          unlikes: p.unlikes,
          comments: p.comments,
          views: p.views,
          time: p.time,
          type: p.type,
          isBoosted: p.isBoosted,
          isLocked: p.isLocked,
          unlockPrice: p.unlockPrice,
          linkPreview: p.linkPreview,
        }));
        localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(toCache));
        setCachedPosts(toCache);
      } catch {}
    }, 350);
    return () => window.clearTimeout(timer);
  }, [posts, isOffline]);

  const visiblePosts = useMemo(() => {
    const blocked = new Set(blockedUsernames);
    const muted = new Set(mutedUserNames);
    return posts.filter(p => {
      const uname = p.user?.username || '';
      const name = p.user?.name || '';
      if (blocked.has(uname) || muted.has(uname) || muted.has(name)) return false;
      if (activeStream === 'following') {
        const isOwn = (currentUser?.$id && p.user?.$id === currentUser.$id) || (currentUser?.username && uname === currentUser.username);
        const isFol = followingUsernames.has(uname) || followingUserIds.has(p.user?.$id || '') || friendUsernames.has(uname);
        return Boolean(isOwn || isFol);
      }
      return true;
    });
  }, [posts, blockedUsernames, mutedUserNames, activeStream, currentUser?.$id, currentUser?.username, followingUsernames, followingUserIds, friendUsernames]);

  const shuffledBoostedRegular = useMemo(() => {
    const boosted = visiblePosts.filter(p => p.isBoosted && p.type !== 'reel' && !p.isFeedAppend);
    return seededShuffle(boosted, feedSessionSeedRef.current + 1);
  }, [visiblePosts]);

  const shuffledBoostedReels = useMemo(() => {
    const boosted = visiblePosts.filter(p => p.isBoosted && p.type === 'reel' && !p.isFeedAppend);
    return seededShuffle(boosted, feedSessionSeedRef.current + 2);
  }, [visiblePosts]);

  // Keep posts strictly newest-first + appended order (no random re-sorting that jumps scrolled posts)
  const organicSorted = useMemo(() => {
    const seen = new Set<string>();
    return visiblePosts.filter((p) => {
      if ((p as any).isExtraBoost) return false;
      if (seen.has(p.$id)) return false;
      seen.add(p.$id);
      return true;
    });
  }, [visiblePosts]);

  const shuffledFeedCampaigns = useMemo(() => {
    const active = campaigns.filter((c: any) => isCampaignActiveAndValid(c) && matchesAdPlacement(c, 'feed'));
    return seededShuffle(active, feedSessionSeedRef.current + 3);
  }, [campaigns]);

  const feedItems = useMemo(() => {
    if (visiblePosts.length === 0) return [];
    const result: any[] = [];
    let totalOrganicCount = 0;
    let organicPostCount = 0;
    let organicReelCount = 0;
    let boostedRegularIdx = 0;
    let boostedReelIdx = 0;
    let campaignIdx = 0;
    let suggestionsInserted = false;
    let storeStripInserted = false;
    const adSlots = buildRandomAdSlots(organicSorted.length, feedSessionSeedRef.current, 2, 5);

    const seededUnit = (slot: number) => {
      const h = ((feedSessionSeedRef.current ^ (slot * 2654435761)) >>> 0) % 1000;
      return h / 1000;
    };

    // Keep insertions in fixed random positions so feed updates do not move existing cards.
    const userId = currentUser?.$id || '';
    if (!feedInsertionPositionsRef.current || feedInsertionPositionsRef.current.userId !== userId) {
      const totalLen = Math.max(organicSorted.length, 30);
      const third = Math.floor(totalLen / 3);
      feedInsertionPositionsRef.current = {
        userId,
        storePos: 3 + Math.floor(seededUnit(101) * Math.max(1, third - 3)),
        suggestPos: third + Math.floor(seededUnit(102) * Math.max(1, third)),
      };
    }
    const { storePos, suggestPos } = feedInsertionPositionsRef.current;

    const triggerOrganicIndex = Math.max(0, organicSorted.length - 2);

    for (let i = 0; i < organicSorted.length; i++) {
      if (hasMoreFeed && i === triggerOrganicIndex) {
        result.push({ type: 'load-trigger', id: 'load-trigger-two-left' });
      }
      const item = organicSorted[i];
      const isReel = item.type === 'reel';
      result.push({ type: 'post', data: item });
      totalOrganicCount++;

      // Random placement for suggestion strips
      if (totalOrganicCount >= storePos && !storeStripInserted) {
        result.push({ type: 'store-strip', id: 'store-strip-rand' });
        storeStripInserted = true;
      }
      if (totalOrganicCount >= suggestPos && !suggestionsInserted) {
        result.push({ type: 'suggestions', id: 'suggested-follows-rand' });
        suggestionsInserted = true;
      }

      // Ads come in synchronized randomized slots across Home Feed & Reels
      if (adSlots.has(totalOrganicCount) && shuffledFeedCampaigns.length > 0) {
        const chosen = pickCampaignForSlot(shuffledFeedCampaigns, campaignIdx, feedSessionSeedRef.current);
        if (chosen) {
          result.push({ type: 'campaign', data: chosen });
          campaignIdx++;
        }
      }

      // Boosted posts/reels come in their same stable random positions
      if (isReel) {
        organicReelCount++;
        if (organicReelCount > 2 && shuffledBoostedReels.length > 0 && seededUnit(1000 + i) < 0.2) {
          result.push({ type: 'boost', data: shuffledBoostedReels[boostedReelIdx % shuffledBoostedReels.length] });
          boostedReelIdx++;
        }
      } else {
        organicPostCount++;
        if (organicPostCount > 2 && shuffledBoostedRegular.length > 0 && seededUnit(2000 + i) < 0.2) {
          result.push({ type: 'boost', data: shuffledBoostedRegular[boostedRegularIdx % shuffledBoostedRegular.length] });
          boostedRegularIdx++;
        }
      }
    }

    if (hasMoreFeed && organicSorted.length === 0) {
      result.push({ type: 'load-trigger', id: 'load-trigger-end' });
    }

    return result;
  }, [organicSorted, visiblePosts.length, shuffledFeedCampaigns, shuffledBoostedRegular, shuffledBoostedReels, currentUser?.$id, hasMoreFeed]);

  // Preload the next batch when the user scrolls to 2 posts left before bottom.
  useEffect(() => {
    const el = loadTriggerRef.current;
    if (!el || !hasMoreFeed) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && hasMoreFeed && !isFeedLoading && !isLoadingMoreRef.current) {
        isLoadingMoreRef.current = true;
        triggerHaptic(5);
        loadMoreFeed().finally(() => { isLoadingMoreRef.current = false; });
      }
    }, { threshold: 0.01, rootMargin: '150px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [feedItems, hasMoreFeed, isFeedLoading, loadMoreFeed, triggerHaptic]);

  // Redirect unauthenticated users to login once loading finishes
  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isOffline) {
      router.push('/login');
    }
  }, [isLoading, isAuthenticated, isOffline, router]);

  // MANDATORY HANDSHAKE: Do not materialize feed if profile fetch is pending or failed
  if (isLoading) {
    return null; // Let the AppLoadingGate handle the kinetic splash
  }

  // If a critical vault error occurred, the AppLoadingGate will show it.
  if (initError) {
    return null;
  }

  // Not authenticated and not in offline mode — redirect handled by effect above
  if (!isAuthenticated) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[#F0F2F5] dark:bg-[#080808] flex flex-col items-center transition-colors duration-300">
      <Header />
      <SubHeader />

      {isOffline && (
        <div className="w-full bg-amber-500/10 border-b border-amber-500/20 px-4 py-3 flex items-center justify-center gap-2">
          <WifiOff className="h-4 w-4 text-amber-500 shrink-0" />
          <span className="text-[11px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">
            {cachedPosts.length > 0
              ? `No internet access — showing ${cachedPosts.length} cached posts`
              : t('home_offline')}
          </span>
        </div>
      )}
      
      <div className={cn(
        "w-full max-w-[1440px] grid grid-cols-1 lg:grid-cols-[280px_1fr_360px] gap-8 px-4 transition-all duration-300",
        "pt-6"
      )}>
        <aside className={cn(
          "hidden lg:block sticky h-[calc(100vh-132px)] overflow-y-auto transition-all duration-300",
          "top-[132px]"
        )}>
          <MainNav />
        </aside>

        <main className="flex flex-col gap-4 w-full max-w-[680px] mx-auto">
          <LiveFollowerBanner />
          <LiveHomeCarousel />
          <Stories onOpenCreate={() => setIsStoryModalOpen(true)} />

          <div className="flex items-center gap-1.5 bg-white/80 dark:bg-card/80 backdrop-blur-md p-1 rounded-2xl border border-border/50 w-fit mx-auto shadow-sm">
            <button
              onClick={() => { triggerHaptic(10); hasUserSwitchedStreamRef.current = true; setActiveStream('foryou'); }}
              className={cn(
                "px-4 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                activeStream === 'foryou' ? "bg-primary text-white shadow" : "text-muted-foreground hover:text-foreground"
              )}
            >
              For You
            </button>
            <button
              onClick={() => { triggerHaptic(10); hasUserSwitchedStreamRef.current = true; setActiveStream('following'); }}
              className={cn(
                "px-4 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                activeStream === 'following' ? "bg-primary text-white shadow" : "text-muted-foreground hover:text-foreground"
              )}
            >
              Following
            </button>
          </div>

          {uploadProgress !== null && (
            <div className="px-4 pb-1 animate-in fade-in duration-300">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-black uppercase tracking-widest text-primary">
                  {uploadProgress < 100 ? "Syncing node to vault..." : "Node synchronized!"}
                </span>
                <span className="text-[10px] font-black text-primary tabular-nums">{uploadProgress}%</span>
              </div>
              <Progress value={uploadProgress} className="h-1" />
            </div>
          )}

          {/* New Posts floating pill */}
          {newFollowingPostsCount > 0 && (
            <div className="sticky top-[76px] z-30 flex justify-center pointer-events-none">
              <button
                className="pointer-events-auto flex items-center gap-2 bg-primary text-white text-[11px] font-black uppercase tracking-[0.15em] px-5 py-2.5 rounded-full shadow-xl shadow-primary/30 animate-badge-pop hover:scale-105 active:scale-95 transition-transform"
                onClick={() => {
                  clearNewPosts();
                  endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                }}
              >
                <ChevronDown className="h-3.5 w-3.5" />
                {newFollowingPostsCount} New {newFollowingPostsCount === 1 ? 'Post' : 'Posts'}
              </button>
            </div>
          )}

          <div className="flex flex-col gap-1">
            {visiblePosts.length > 0 ? (
              <>
                {feedItems.map((item, idx) => {
                  if (item.type === 'suggestions') return <SuggestedFollows key={item.id} />;

                  if (item.type === 'store-strip') return <FeedStoreStrip key={item.id} />;

                  if (item.type === 'load-trigger') {
                    return <div key={item.id} ref={loadTriggerRef} className="h-1" />;
                  }

                  if (item.type === 'campaign') {
                    const isVid = isCampaignVideo(item.data);
                    return (
                      <PostCard
                        key={`campaign-${item.data.$id}-${idx}`}
                        $id={item.data.$id}
                        isCampaign={true}
                        user={{ name: "ViMore Official", username: "vimore", avatar: "/icon.svg", isVerified: true, role: "Global Node" }}
                        content={item.data.content || item.data.details || ''}
                        image={!isVid ? item.data.media_url : undefined}
                        videoUrl={isVid ? item.data.media_url : undefined}
                        campaignTitle={item.data.title || item.data.business_name}
                        actionUrl={item.data.action_url}
                        actionLabel={item.data.action_label}
                        likes={item.data.impressions || 0}
                        unlikes={0}
                        comments={0}
                        views={item.data.impressions || 0}
                        time="Now"
                      />
                    );
                  }

                  if (item.type === 'boost') {
                    return <PostCard key={`boost-${item.data.$id}-${idx}`} {...item.data} />;
                  }

                  return <PostCard key={`post-${item.data.$id}`} {...item.data} />;
                })}
                {isFeedLoading && (
                  <div className="py-5 flex items-center justify-center gap-2 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    <span className="text-xs font-bold">Loading more...</span>
                  </div>
                )}
                {!isFeedLoading && feedLoadError && (
                  <div className="py-5 flex flex-col items-center justify-center gap-1.5 text-center">
                    <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                      <WifiOff className="h-4 w-4" />
                      <span className="text-xs font-bold">No connection</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isLoadingMoreRef.current) {
                          isLoadingMoreRef.current = true;
                          loadMoreFeed().finally(() => { isLoadingMoreRef.current = false; });
                        }
                      }}
                      className="text-[11px] font-bold text-primary hover:underline"
                    >
                      Tap to retry
                    </button>
                  </div>
                )}
                <div ref={endRef} className="h-10 flex items-center justify-center">
                  {!isFeedLoading && !hasMoreFeed && !feedLoadError && (
                    <div className="text-muted-foreground/60 text-xs font-bold">No more posts</div>
                  )}
                </div>
                {!isFeedLoading && !hasMoreFeed && !feedLoadError && (
                  <AcronymRibbon className="mt-4 rounded-[1.5rem]" />
                )}
              </>
            ) : isOffline && cachedPosts.length > 0 ? (
              <>
                {cachedPosts.map((post: any) => (
                  <PostCard key={`cached-${post.$id}`} {...post} />
                ))}
                <div className="py-6 flex flex-col items-center gap-2 text-center">
                  <WifiOff className="h-6 w-6 text-amber-500/50" />
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/40">
                    End of cached feed — connect to load more
                  </p>
                </div>
              </>
            ) : !isLoading && (
              <div className="py-32 text-center bg-white dark:bg-card rounded-[2.5rem] border border-dashed border-primary/10 shadow-sm flex flex-col items-center justify-center space-y-6 px-12 animate-in fade-in zoom-in duration-700">
                <div className="h-24 w-24 bg-primary/5 rounded-[2rem] flex items-center justify-center border-2 border-dashed border-primary/20">
                  <Rocket className="h-10 w-10 text-primary/40 animate-pulse" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-2xl font-black italic uppercase tracking-tighter">{t('home_empty_title')}</h3>
                  <p className="text-muted-foreground text-sm font-medium uppercase tracking-widest">{t('home_empty_desc')}</p>
                </div>
              </div>
            )}
          </div>
        </main>

        <aside className={cn(
          "hidden lg:block sticky h-[calc(100vh-132px)] overflow-y-auto transition-all duration-300",
          "top-[132px]"
        )}>
          <RightSidebar />
        </aside>
      </div>

      <CreateStoryModal isOpen={isStoryModalOpen} onClose={() => setIsStoryModalOpen(false)} />
    </div>
  );
}
