
"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { MainNav } from "@/components/layout/main-nav";
import { RightSidebar } from "@/components/layout/right-sidebar";
import { PostCard } from "@/components/post/post-card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useRouter } from "next/navigation";
import { 
  ArrowLeft, 
  MoreHorizontal, 
  Volume2, 
  Play, 
  UserPlus, 
  UserMinus, 
  MessageCircle, 
  Zap, 
  Languages, 
  UserCheck, 
  CheckCircle2,
  Flag,
  Gem,
  Loader2,
  ShieldCheck,
  Share2,
  EyeOff,
  UserRoundPlus,
  UserRoundCheck,
  UserRoundX,
  X,
  Check,
  ShoppingBag,
  Film,
  Ban,
  Radio,
  WifiOff,
} from "lucide-react";
import { UserListings } from "@/components/marketplace/UserListings";
import Link from "next/link";
import { usePosts, User, Post } from "@/context/PostContext";
import { useLive } from "@/context/LiveContext";
import { LiveProfileCoverOverlay } from "@/components/live/LivePreviewWidgets";
import { useNotifications } from "@/context/NotificationContext";
import { aiTranslatePostAction } from "@/app/actions/ai";
import Image from "next/image";
import { cn, parseFollowerCount, isTextForeignToUser } from "@/lib/utils";
import { CREDIT_LIMITS } from "@/lib/credit-pricing";
import { client, databases, DATABASE_ID, COL, Query, getFileUrl, isMediaUrl, BUCKET } from "@/lib/appwrite";
import { useNetwork } from "@/context/NetworkContext";
import { getAdaptivePreview } from "@/lib/adaptive-media";
import { isUserActivelyVerified } from "@/lib/verification";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useTranslation } from "@/context/LanguageContext";

export default function UserProfilePage({ username }: { username: string }) {
  const { currentUser, connections, isFriend, isRequestSent, isRequestReceived, sendFriendRequest, confirmFriendRequest, cancelFriendRequest, unfriendUser, isSubscribed, subscribeToCreator, cancelSubscription, fetchProfileByUsername, fetchProfilePosts, settings, followerUsernames, friendUsernames, sendMessageRequest, blockedUsernames, blockUser, unblockUser, triggerHaptic } = usePosts();
  const { getLiveForUserId, getLiveForUsername } = useLive();
  const { tier } = useNetwork();
  const { addSignal } = useNotifications();
  const { t } = useTranslation();
  const router = useRouter();
  
  const [displayUser, setDisplayUser] = useState<User | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [profilePosts, setProfilePosts] = useState<Post[]>([]);
  const [isLoadingProfilePosts, setIsLoadingProfilePosts] = useState(false);
  const [profileCursor, setProfileCursor] = useState<string | null>(null);
  const [hasMoreProfilePosts, setHasMoreProfilePosts] = useState(true);
  const [profilePostsError, setProfilePostsError] = useState<string | null>(null);
  const profileLoadMoreRef = useRef<HTMLDivElement>(null);
  const isLoadingProfilePostsRef = useRef(false);

  const isMe = currentUser && username === currentUser.username;
  
  const { toast } = useToast();
  const [isPlayingIntro, setIsPlayingIntro] = useState(false);
  const [translatedBio, setTranslatedBio] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [deviceLanguage, setDeviceLanguage] = useState<string | null>(null);
  
  const [confirmUser, setConfirmUser] = useState<any | null>(null);
  const [confirmType, setConfirmType] = useState<"unfriend" | "cancel">("unfriend");
  const [showMsgDialog, setShowMsgDialog] = useState(false);
  const [msgText, setMsgText] = useState("");
  const [isSendingMsg, setIsSendingMsg] = useState(false);

  const [liveFollowers, setLiveFollowers] = useState<number | null>(null);
  const [liveFollowing, setLiveFollowing] = useState<number | null>(null);
  const [livePosts, setLivePosts] = useState<number | null>(null);

  const [reelsPosts, setReelsPosts] = useState<{ $id: string; video_id?: string; media_url?: string; content?: string; caption?: string }[]>([]);
  const [isLoadingReels, setIsLoadingReels] = useState(false);
  const [directMediaPosts, setDirectMediaPosts] = useState<{ $id: string; image_id?: string; image_ids?: string[] }[]>([]);
  const [isLoadingMedia, setIsLoadingMedia] = useState(false);

  const amIFriend = isFriend(username);
  const sent = isRequestSent(username);
  const received = isRequestReceived(username);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') setDeviceLanguage(window.navigator.language.split('-')[0]);
  }, []);

  useEffect(() => {
    const syncProfile = async () => {
      setIsLoadingProfile(true);
      const profile = await fetchProfileByUsername(username);
      if (profile) setDisplayUser(profile);
      else setDisplayUser(null);
      setIsLoadingProfile(false);
    };
    syncProfile();
  }, [username, fetchProfileByUsername]);

  useEffect(() => { if (isMe) router.replace('/profile'); }, [isMe, router]);

  useEffect(() => {
    if (!displayUser?.$id) return;
    const userId = displayUser.$id;

    setLiveFollowers(null);
    setLiveFollowing(null);
    setLivePosts(null);

    const fetchCounts = async () => {
      const [followersRes, followingRes, postsRes] = await Promise.allSettled([
        databases.listDocuments(DATABASE_ID, COL.FOLLOWS, [Query.equal('following_id', userId), Query.limit(1)]),
        databases.listDocuments(DATABASE_ID, COL.FOLLOWS, [Query.equal('follower_id', userId), Query.limit(1)]),
        databases.listDocuments(DATABASE_ID, COL.POSTS, [Query.equal('user_id', userId), Query.limit(1)]),
      ]);
      if (followersRes.status === 'fulfilled') setLiveFollowers(followersRes.value.total);
      if (followingRes.status === 'fulfilled') setLiveFollowing(followingRes.value.total);
      if (postsRes.status === 'fulfilled') setLivePosts(postsRes.value.total);
    };
    fetchCounts();

    const unsubFollows = client.subscribe(
      `databases.${DATABASE_ID}.collections.${COL.FOLLOWS}.documents`,
      (response) => {
        const payload = response.payload as any;
        if (payload.following_id === userId || payload.follower_id === userId) {
          fetchCounts();
        }
      }
    );

    const unsubPosts = client.subscribe(
      `databases.${DATABASE_ID}.collections.${COL.POSTS}.documents`,
      (response) => {
        const payload = response.payload as any;
        if (payload.user_id === userId) {
          fetchCounts();
        }
      }
    );

    return () => { unsubFollows(); unsubPosts(); };
  }, [displayUser?.$id]);

  useEffect(() => {
    if (!displayUser?.$id) return;
    setProfilePosts([]);
    setProfileCursor(null);
    setHasMoreProfilePosts(true);
    setProfilePostsError(null);
    setIsLoadingProfilePosts(true);
    isLoadingProfilePostsRef.current = true;
    fetchProfilePosts(displayUser.$id, null).then(({ posts, cursor, hasMore, error }) => {
      if (error) {
        setProfilePostsError(error);
        return;
      }
      setProfilePosts(posts);
      setProfileCursor(cursor);
      setHasMoreProfilePosts(hasMore);
    }).finally(() => {
      setIsLoadingProfilePosts(false);
      isLoadingProfilePostsRef.current = false;
    });
  }, [displayUser?.$id, fetchProfilePosts]);

  const loadMoreProfilePosts = useCallback(() => {
    if (!hasMoreProfilePosts || isLoadingProfilePostsRef.current || !displayUser?.$id || !profileCursor) return;
    isLoadingProfilePostsRef.current = true;
    setIsLoadingProfilePosts(true);
    setProfilePostsError(null);
    fetchProfilePosts(displayUser.$id, profileCursor).then(({ posts, cursor, hasMore, error }) => {
      if (error) {
        setProfilePostsError(error);
        return;
      }
      setProfilePosts(prev => {
        const existingIds = new Set(prev.map(p => p.$id));
        const uniqueNew = posts.filter(p => !existingIds.has(p.$id));
        return uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
      });
      if (cursor) setProfileCursor(cursor);
      setHasMoreProfilePosts(hasMore);
    }).catch(() => {
      setProfilePostsError('No connection');
    }).finally(() => {
      setIsLoadingProfilePosts(false);
      isLoadingProfilePostsRef.current = false;
    });
  }, [hasMoreProfilePosts, displayUser?.$id, profileCursor, fetchProfilePosts]);

  useEffect(() => {
    const el = profileLoadMoreRef.current;
    if (!el || !hasMoreProfilePosts) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && hasMoreProfilePosts && !isLoadingProfilePostsRef.current && !profilePostsError) {
        loadMoreProfilePosts();
      }
    }, { threshold: 0.01, rootMargin: '150px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [profilePosts.length, hasMoreProfilePosts, profilePostsError, loadMoreProfilePosts]);

  useEffect(() => {
    if (!displayUser?.$id) return;
    let cancelled = false;
    setIsLoadingReels(true);
    setReelsPosts([]);
    const loadUserReels = () => {
      databases.listDocuments(DATABASE_ID, COL.POSTS, [
        Query.equal('user_id', displayUser.$id),
        Query.equal('type', 'reel'),
        Query.orderDesc('$createdAt'),
        Query.limit(50),
      ]).then(res => {
        if (!cancelled) setReelsPosts(res.documents as any);
      }).catch(() => {}).finally(() => { if (!cancelled) setIsLoadingReels(false); });
    };
    loadUserReels();

    const unsubReels = client.subscribe(
      `databases.${DATABASE_ID}.collections.${COL.POSTS}.documents`,
      (response) => {
        const payload = response.payload as any;
        if (payload?.user_id === displayUser.$id && payload?.type === 'reel') {
          loadUserReels();
        }
      }
    );

    return () => {
      cancelled = true;
      unsubReels();
    };
  }, [displayUser?.$id]);

  useEffect(() => {
    if (!displayUser?.$id) return;
    let cancelled = false;
    setIsLoadingMedia(true);
    setDirectMediaPosts([]);
    databases.listDocuments(DATABASE_ID, COL.POSTS, [
      Query.equal('user_id', displayUser.$id),
      Query.isNotNull('image_id'),
      Query.orderDesc('$createdAt'),
      Query.limit(60),
    ]).then(res => {
      if (!cancelled) setDirectMediaPosts(res.documents as any);
    }).catch(() => {}).finally(() => { if (!cancelled) setIsLoadingMedia(false); });
    return () => { cancelled = true; };
  }, [displayUser?.$id]);

  const isEliteCreator = useMemo(() => {
    if (!displayUser) return false;
    if (liveFollowers !== null) return liveFollowers >= 10000;
    return parseFollowerCount(displayUser.followers) >= 10000;
  }, [displayUser, liveFollowers]);

  const handleHandshakeAction = () => {
    if (!displayUser) return;
    if (amIFriend) { 
      triggerHaptic(15); 
      setConfirmType("unfriend"); 
      setConfirmUser(displayUser); 
    } else if (sent) {
      triggerHaptic(10);
      setConfirmType("cancel");
      setConfirmUser(displayUser);
    } else if (received) {
      triggerHaptic(25);
      confirmFriendRequest(username);
    } else {
      triggerHaptic(20);
      sendFriendRequest(username);
    }
  };

  const handleSubscribeHandshake = async () => {
    if (isSubscribing || amISubscribed || !displayUser || !currentUser) return;
    setIsSubscribing(true);
    triggerHaptic(50);

    try {
      await subscribeToCreator(displayUser.username, CREDIT_LIMITS.subscriptionMonthly);
      addSignal({ type: 'SYSTEM', title: 'Subscription Active', content: `Subscribed to **${displayUser.name}** for **${CREDIT_LIMITS.subscriptionMonthly} Credits/month**.`, avatar: displayUser.avatar });
      addSignal({ type: 'SOCIAL', title: 'New VIP Node', content: `**${currentUser.name}** just subscribed!`, avatar: currentUser.avatar });
    } catch (e: any) {
      toast({ variant: "destructive", title: "Subscription Failed", description: e.message });
    } finally {
      setIsSubscribing(false);
    }
  };

  const handleTranslateBio = async () => {
    if (!displayUser?.bio) return;
    if (translatedBio) { setTranslatedBio(null); return; }
    triggerHaptic(); setIsTranslating(true);
    try {
      const lang = deviceLanguage || 'en';
      const targetLang = new Intl.DisplayNames([lang], { type: 'language' }).of(lang) || 'English';
      const res = await aiTranslatePostAction({ postContent: displayUser.bio, targetLanguage: targetLang });
      setTranslatedBio(res.translation);
    }
    catch (e) { toast({ variant: "destructive", description: "Translation failed" }); }
    finally { setIsTranslating(false); }
  };

  const togglePlayIntro = () => {
    if (!displayUser?.introUrl) { toast({ title: "No Intro", description: `${displayUser?.name || 'User'} hasn't uploaded a sonic signature yet.` }); return; }
    triggerHaptic(15);
    if (isPlayingIntro) { audioRef.current?.pause(); setIsPlayingIntro(false); return; }
    if (!audioRef.current) { audioRef.current = new Audio(displayUser.introUrl); audioRef.current.onended = () => setIsPlayingIntro(false); }
    audioRef.current.play().catch(e => { toast({ variant: "destructive", description: "Failed to stream sonic signature." }); });
    setIsPlayingIntro(true);
  };

  const confirmAction = () => {
    if (confirmUser) { 
      triggerHaptic(30); 
      const user = { ...confirmUser }; 
      document.body.style.pointerEvents = 'auto'; 
      setConfirmUser(null); 
      if (confirmType === "unfriend") unfriendUser(user.username);
      else cancelFriendRequest(user.username);
    }
  };

  // Unified Pulse Metrics — sourced from FOLLOWS + POSTS collections, not user document counters
  const combinedFollowers = useMemo(() => {
    if (!displayUser) return 0;
    if (liveFollowers !== null) return liveFollowers;
    return parseFollowerCount(displayUser.followers);
  }, [displayUser, liveFollowers]);

  const combinedFollowing = useMemo(() => {
    if (!displayUser) return 0;
    if (liveFollowing !== null) return liveFollowing;
    return typeof displayUser.following === 'number' ? displayUser.following : parseFollowerCount(displayUser.following);
  }, [displayUser, liveFollowing]);

  if (isLoadingProfile) {
    return <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4"><Loader2 className="h-10 w-10 animate-spin text-primary" /><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Fetching Node Vault...</p></div>;
  }

  if (!displayUser) {
    return <div className="min-h-screen bg-background flex flex-col items-center justify-center p-8 text-center space-y-6"><div className="h-20 w-20 bg-secondary/30 rounded-2xl flex items-center justify-center opacity-20"><Zap className="h-10 w-10" /></div><div className="space-y-2"><h2 className="text-2xl font-black italic uppercase tracking-tighter">Node Not Materialized</h2><p className="text-muted-foreground text-sm max-w-xs uppercase font-bold">This identity signature does not exist.</p></div><Link href="/"><Button className="bg-primary rounded-xl font-black uppercase text-[10px] h-12 px-8">Return to Hub</Button></Link></div>;
  }

  const amISubscribed = isSubscribed(username);

  let btnLabel = t('friends_add_friend');
  let Icon = UserRoundPlus;
  let variant: "default" | "secondary" | "outline" = "default";

  if (amIFriend) {
    btnLabel = "Friends";
    Icon = UserRoundCheck;
    variant = "secondary";
  } else if (sent) {
    btnLabel = t('friends_request_sent');
    Icon = Check;
    variant = "outline";
  } else if (received) {
    btnLabel = t('friends_confirm').split(' ')[0];
    Icon = UserPlus;
    variant = "default";
  }

  const activeLive = getLiveForUserId(displayUser.$id) || getLiveForUsername(displayUser.username);

  return (
    <div className="min-h-screen bg-[#F0F2F5] dark:bg-background flex justify-center">
      <div className="max-w-[1440px] w-full grid grid-cols-1 md:grid-cols-[280px_1fr] lg:grid-cols-[280px_1fr_360px] gap-8 px-0 md:px-4">
        <aside className={cn("hidden md:block sticky h-screen border-r border-border/50 transition-all duration-300", "top-0")}><MainNav /></aside>
        <main className={cn("w-full bg-white dark:bg-card min-h-screen shadow-sm transition-all duration-300", "pt-0")}>
          <header className="sticky top-0 z-50 bg-white/95 dark:bg-card/95 backdrop-blur-sm border-b border-border h-14 px-4 flex items-center justify-between">
            <div className="flex items-center gap-3"><Link href="/"><Button variant="ghost" size="icon" className="rounded-full"><ArrowLeft className="h-5 w-5" /></Button></Link><div className="flex items-center gap-1"><span className="font-bold text-lg truncate">{displayUser.name}</span>{isUserActivelyVerified(displayUser) && <CheckCircle2 className="h-3 w-3 text-primary fill-primary text-white" />}</div></div>
            <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="rounded-full"><MoreHorizontal className="h-5 w-5" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-48 rounded-xl p-1.5">
              {!isMe && (
                <>
                  <DropdownMenuItem
                    className="gap-2 text-destructive focus:text-destructive"
                    onClick={async () => {
                      triggerHaptic(15);
                      const isBlocked = blockedUsernames.includes(username);
                      if (isBlocked) {
                        await unblockUser(username);
                        toast({ title: "User Unblocked", description: `@${username} has been unblocked.` });
                      } else {
                        await blockUser(username);
                        toast({ title: "User Blocked", description: `You will no longer see posts from @${username}.` });
                      }
                    }}
                  >
                    <Ban className="h-4 w-4" />
                    {blockedUsernames.includes(username) ? "Unblock User" : "Block User"}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="gap-2 text-destructive focus:text-destructive" onClick={() => toast({ title: "Report Sent" })}><Flag className="h-4 w-4" /> Report Node</DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem className="gap-2" onClick={() => { triggerHaptic(); navigator.clipboard.writeText(window.location.href); toast({ title: "Link Copied" }); }}><Share2 className="h-4 w-4" /> Share Profile</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
          </header>
          <div className="relative">
            <div className="relative h-48 sm:h-64 bg-gradient-to-r from-primary/20 via-accent/10 to-primary/20 overflow-hidden">
              {settings.isFreeMode ? <div className="absolute inset-0 bg-secondary/20 flex items-center justify-center"><EyeOff className="h-10 w-10 text-muted-foreground/20" /></div> : displayUser.cover ? <Image src={displayUser.cover} alt="Cover" fill className="object-cover dark:brightness-75" /> : <div className="absolute inset-0 flex items-center justify-center opacity-10"><img src="/icon.svg" alt="ViMore" className="h-24 w-24" /></div>}
              {activeLive && <LiveProfileCoverOverlay live={activeLive} />}
            </div>
            <div className="px-4 pb-4">
              <div className="relative inline-block -mt-16 sm:-mt-24 ml-0 sm:ml-2 z-30">
                <Avatar className={cn(
                  "w-32 h-32 sm:w-44 sm:h-44 border-4 border-white dark:border-card shadow-xl",
                  activeLive ? "ring-4 ring-rose-500 animate-pulse" : "ring-2 ring-primary/5"
                )}>
                  <AvatarImage src={displayUser.avatar} /><AvatarFallback>{displayUser.name[0]}</AvatarFallback>
                </Avatar>
                {activeLive && (
                  <Link
                    href={`/live/${encodeURIComponent(activeLive.host_username)}`}
                    className="absolute -bottom-2 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1 rounded-full bg-rose-600 px-3 py-0.5 text-[10px] font-black uppercase tracking-widest text-white shadow-lg"
                  >
                    <Radio className="h-3 w-3 animate-pulse" /> LIVE
                  </Link>
                )}
              </div>
              <div className="mt-2 space-y-1 px-1">
                <div className="flex items-center flex-wrap justify-between gap-4">
                  <div className="flex flex-col">
                    <div className="flex items-center gap-2"><h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{displayUser.name}</h1><Button variant="ghost" size="sm" className={cn("h-7 px-2 rounded-full gap-1.5 font-bold text-[11px] transition-all", isPlayingIntro ? "bg-primary text-white scale-105" : "bg-secondary/40")} onClick={togglePlayIntro}>{isPlayingIntro ? <Volume2 className="h-3.5 w-3.5 animate-pulse" /> : <Play className="h-3.5 w-3.5" />} Intro</Button></div>
                    <div className="flex items-center gap-6 py-2">
                      <div className="flex flex-col items-start"><span className="font-bold text-lg leading-none">{combinedFollowers.toLocaleString()}</span><span className="text-[11px] text-muted-foreground uppercase font-bold tracking-wider mt-1">Followers</span></div>
                      <div className="flex flex-col items-start"><span className="font-bold text-lg leading-none">{combinedFollowing.toLocaleString()}</span><span className="text-[11px] text-muted-foreground uppercase font-bold tracking-wider mt-1">Following</span></div>
                      <div className="flex flex-col items-start"><span className="font-bold text-lg leading-none">{livePosts ?? displayUser.posts ?? 0}</span><span className="text-[11px] text-muted-foreground uppercase font-bold tracking-wider mt-1">Posts</span></div>
                    </div>
                  </div>
                  {isEliteCreator && !isMe && (
                    <Dialog>
                      <DialogTrigger asChild><Button className={cn("rounded-2xl h-14 px-8 font-black italic uppercase tracking-widest text-xs gap-3 shadow-2xl transition-all active:scale-95", amISubscribed ? "bg-cyan-500/10 text-cyan-500" : "bg-gradient-to-br from-cyan-500 to-blue-600 text-white")}>{amISubscribed ? <><CheckCircle2 className="h-5 w-5" /> Subscribed</> : <><Gem className="h-5 w-5 animate-pulse" /> Subscribe</>}</Button></DialogTrigger>
                      <DialogContent className="rounded-[2.5rem] p-0 overflow-hidden border-cyan-500/10 bg-white/95 dark:bg-[#050505]/95 backdrop-blur-3xl sm:max-w-[400px]"><div className="p-8 space-y-8 flex flex-col items-center text-center"><div className="relative"><div className="absolute -inset-4 bg-cyan-500/20 blur-2xl rounded-full animate-pulse" /><div className="h-24 w-24 bg-cyan-500 rounded-[2rem] flex items-center justify-center text-white shadow-2xl relative z-10"><Gem className="h-12 w-12" /></div></div><div className="space-y-2"><DialogTitle className="text-3xl font-black italic uppercase tracking-tighter">Subscribe</DialogTitle><DialogDescription className="text-sm text-muted-foreground font-medium uppercase tracking-widest">Subscribe to {displayUser.name} with Credits</DialogDescription></div><div className="bg-secondary/40 w-full p-6 rounded-3xl border border-white/5 space-y-4"><div className="flex items-center justify-between"><span className="text-[10px] font-black uppercase text-muted-foreground">Monthly price</span><span className="text-2xl font-black tabular-nums text-cyan-500">{CREDIT_LIMITS.subscriptionMonthly} Credits</span></div><div className="h-px bg-white/5" /><p className="text-left text-[11px] font-bold uppercase tracking-tight text-foreground/80">Deducts {CREDIT_LIMITS.subscriptionMonthly} Credits from your balance (80% goes to the creator, 20% platform fee).</p></div><Button className="w-full h-16 rounded-2xl bg-cyan-600 text-white font-black italic uppercase text-lg shadow-2xl active:scale-95" onClick={handleSubscribeHandshake} disabled={isSubscribing || amISubscribed}>{isSubscribing ? <Loader2 className="mr-2 h-6 w-6 animate-spin" /> : amISubscribed ? "NODE ACTIVE" : `SUBSCRIBE · ${CREDIT_LIMITS.subscriptionMonthly} CREDITS`}</Button></div></DialogContent>
                    </Dialog>
                  )}
                </div>
                <div className="flex items-start gap-4 py-2 group"><p className="text-[15px] leading-relaxed flex-1">{translatedBio || displayUser.bio}</p>{(deviceLanguage && displayUser.bio && isTextForeignToUser(displayUser.bio, deviceLanguage)) && <Button variant="ghost" size="icon" className={cn("h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity", translatedBio && "text-primary opacity-100")} onClick={handleTranslateBio} disabled={isTranslating}>{isTranslating ? <Zap className="h-3.5 w-3.5 animate-spin" /> : <Languages className="h-3.5 w-3.5" />}</Button>}</div>
                <div className="mt-4 flex gap-2">
                  <Button 
                    onClick={handleHandshakeAction} 
                    variant={variant}
                    className={cn(
                      "flex-1 rounded-lg gap-2 h-11 font-bold transition-all shadow-lg group/btn min-w-[140px]", 
                      variant === "default" && "bg-primary text-white shadow-primary/20",
                      (amIFriend || sent) && "hover:bg-destructive hover:text-white"
                    )}
                  >
                    <span className={cn((amIFriend || sent) && "group-hover/btn:hidden")}>
                      <Icon className="h-5 w-5 inline mr-1" />
                      {btnLabel}
                    </span>
                    {(amIFriend || sent) && (
                      <span className="hidden group-hover/btn:inline flex items-center gap-2">
                        <UserRoundX className="h-5 w-5" /> {amIFriend ? "Unfriend" : "Cancel"}
                      </span>
                    )}
                  </Button>
                  {amIFriend ? (
                    <Link href={`/messages?open=${displayUser.username}`} className="flex-1">
                      <Button variant="secondary" className="w-full rounded-lg gap-2 h-11 font-bold active:scale-95 transition-all">
                        <MessageCircle className="h-5 w-5" /> Message
                      </Button>
                    </Link>
                  ) : (
                    <Button variant="secondary" className="flex-1 rounded-lg gap-2 h-11 font-bold active:scale-95 transition-all" onClick={() => { triggerHaptic(10); setShowMsgDialog(true); }}>
                      <MessageCircle className="h-5 w-5" /> Message
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <Tabs defaultValue="all" className="w-full mt-2">
              <TabsList className="w-full h-12 bg-white dark:bg-card border-t border-b border-border/50 rounded-none p-0">
                <TabsTrigger value="all" className="flex-1 font-bold text-sm">Posts</TabsTrigger>
                <TabsTrigger value="reels" className="flex-1 font-bold text-sm flex items-center gap-1"><Film className="h-3.5 w-3.5" />Reels</TabsTrigger>
                <TabsTrigger value="media" className="flex-1 font-bold text-sm">Media</TabsTrigger>
                <TabsTrigger value="listings" className="flex-1 font-bold text-sm flex items-center gap-1.5"><ShoppingBag className="h-3.5 w-3.5" />Listings</TabsTrigger>
              </TabsList>
              <TabsContent value="all" className="p-4 space-y-4">
                {isLoadingProfilePosts && profilePosts.length === 0 ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="rounded-2xl overflow-hidden bg-secondary/20 animate-pulse">
                      <div className="aspect-[4/5] bg-secondary/30 w-full" />
                      <div className="p-4 space-y-2">
                        <div className="h-3 bg-secondary/30 rounded-full w-3/4" />
                        <div className="h-3 bg-secondary/30 rounded-full w-1/2" />
                      </div>
                    </div>
                  ))
                ) : profilePosts.length === 0 && profilePostsError ? (
                  <div className="py-20 text-center flex flex-col items-center gap-2 text-amber-600 dark:text-amber-400">
                    <WifiOff className="h-6 w-6" />
                    <p className="font-bold text-sm">No connection</p>
                  </div>
                ) : profilePosts.length === 0 ? (
                  <div className="py-20 text-center text-muted-foreground">
                    <p className="font-bold">No posts yet</p>
                  </div>
                ) : (
                  <>
                    {profilePosts.map((post, idx) => (
                      <div
                        key={post.$id}
                        ref={idx === Math.max(0, profilePosts.length - 2) && hasMoreProfilePosts ? profileLoadMoreRef : undefined}
                      >
                        <PostCard {...post} />
                      </div>
                    ))}
                    {isLoadingProfilePosts && (
                      <div className="py-5 flex items-center justify-center gap-2 text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        <span className="text-xs font-bold">Loading more...</span>
                      </div>
                    )}
                    {!isLoadingProfilePosts && profilePostsError && (
                      <div className="py-5 flex flex-col items-center justify-center gap-1.5 text-center">
                        <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                          <WifiOff className="h-4 w-4" />
                          <span className="text-xs font-bold">No connection</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => loadMoreProfilePosts()}
                          className="text-[11px] font-bold text-primary hover:underline"
                        >
                          Tap to retry
                        </button>
                      </div>
                    )}
                    {!isLoadingProfilePosts && !hasMoreProfilePosts && !profilePostsError && (
                      <div className="py-4 text-center text-xs font-bold text-muted-foreground/60">
                        No more posts
                      </div>
                    )}
                  </>
                )}
              </TabsContent>
              <TabsContent value="reels" className="p-4">
                {isLoadingReels ? (
                  <div className="flex justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /></div>
                ) : reelsPosts.length === 0 ? (
                  <div className="py-20 text-center text-muted-foreground">
                    <Film className="h-10 w-10 mx-auto mb-3 opacity-20" />
                    <p className="font-bold">No reels yet</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1">
                    {reelsPosts.map(reel => {
                      const rawMedia = reel.video_id || reel.media_url || '';
                      const thumb = rawMedia
                        ? (isMediaUrl(rawMedia) ? rawMedia : getFileUrl(BUCKET.REEL_MEDIA, rawMedia))
                        : null;
                      const isLiveReplay = String(reel.content || '').startsWith('[LIVE REPLAY]');
                      return (
                        <Link
                          key={reel.$id}
                          href="/reels"
                          className="aspect-[9/16] relative group overflow-hidden rounded-lg bg-black cursor-pointer block"
                        >
                          {thumb ? (
                            <video
                              src={`${thumb}#t=0.05`}
                              className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform"
                              muted
                              playsInline
                              preload="metadata"
                            />
                          ) : (
                            <div className="w-full h-full bg-secondary/30" />
                          )}
                          {isLiveReplay && (
                            <span className="absolute top-1.5 left-1.5 rounded bg-rose-600/90 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-white shadow">
                              LIVE REPLAY
                            </span>
                          )}
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent flex items-end justify-between p-2">
                            <Film className="h-4 w-4 text-white/80 shrink-0" />
                            {reel.content && (
                              <span className="ml-1 truncate text-[10px] font-bold text-white/90">
                                {String(reel.content).replace(/^\[LIVE REPLAY\]\s*/i, '')}
                              </span>
                            )}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="media" className="p-4">
                {isLoadingMedia ? (
                  <div className="flex justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /></div>
                ) : directMediaPosts.length === 0 ? (
                  <div className="py-20 text-center text-muted-foreground"><p className="font-bold">No media shared yet</p></div>
                ) : (
                  <div className="grid grid-cols-3 gap-1">
                    {directMediaPosts.map(post => {
                      const imgId = post.image_id || post.image_ids?.[0];
                      const src = imgId ? getFileUrl(BUCKET.POST_MEDIA, imgId) : null;
                      return (
                        <div key={post.$id} className={cn("aspect-square relative group overflow-hidden rounded-lg", !settings.isFreeMode ? "cursor-pointer" : "bg-secondary/20 flex items-center justify-center")}>
                          {!settings.isFreeMode && src ? (
                            <>
                              <Image src={getAdaptivePreview(src, 'thumb', tier) || src} alt="Media" fill className="object-cover transition-transform group-hover:scale-110" />
                              <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white"><Play className="h-6 w-6" /></div>
                            </>
                          ) : <Zap className="h-6 w-6 text-muted-foreground/20" />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </TabsContent>
              <TabsContent value="listings" className="p-4">
                {displayUser ? <UserListings sellerId={displayUser.$id} isOwner={!!isMe} /> : null}
              </TabsContent>
            </Tabs>
          </div>
        </main>
        <aside className={cn("hidden lg:block sticky h-screen transition-all duration-300", "top-0")}><RightSidebar /></aside>
      </div>
      <Dialog open={showMsgDialog} onOpenChange={(open) => { setShowMsgDialog(open); if (!open) setMsgText(""); }}>
        <DialogContent className="rounded-[2rem] sm:max-w-[420px] z-[200]">
          <DialogHeader>
            <DialogTitle className="font-black italic uppercase tracking-tighter text-xl flex items-center gap-2">
              <MessageCircle className="h-5 w-5 text-primary" /> Message {displayUser?.name}
            </DialogTitle>
            <DialogDescription className="text-sm font-medium">
              This message will go to their <span className="font-bold text-foreground">message requests</span>. They can accept or ignore it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <textarea
              className="w-full rounded-2xl bg-secondary/30 border border-border p-4 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 placeholder:text-muted-foreground/50 min-h-[120px]"
              autoCorrect="on"
              autoComplete="on"
              autoCapitalize="sentences"
              spellCheck={true}
              placeholder={`Say something to ${displayUser?.name}...`}
              value={msgText}
              onChange={e => setMsgText(e.target.value)}
              maxLength={500}
            />
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-muted-foreground font-bold">{msgText.length}/500</span>
              <Button
                disabled={!msgText.trim() || isSendingMsg}
                className="rounded-xl h-11 px-8 font-black italic uppercase tracking-widest bg-primary text-white"
                onClick={async () => {
                  if (!displayUser) return;
                  setIsSendingMsg(true);
                  triggerHaptic(20);
                  try {
                    await sendMessageRequest(displayUser.$id, displayUser, msgText);
                    setShowMsgDialog(false);
                    setMsgText("");
                    toast({ title: "Message Sent", description: "Your message request has been delivered." });
                    router.push(`/messages?open=${displayUser.username}`);
                  } catch {
                    toast({ variant: "destructive", title: "Send Failed", description: "Could not send your message. Try again." });
                  } finally {
                    setIsSendingMsg(false);
                  }
                }}
              >
                {isSendingMsg ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmUser} onOpenChange={(open) => !open && setConfirmUser(null)}><AlertDialogContent className="rounded-[2rem] sm:max-w-[420px] z-[200]"><AlertDialogHeader><AlertDialogTitle className="font-black italic uppercase tracking-tighter text-2xl">{confirmType === "cancel" ? "Cancel Request?" : "Unfriend User?"}</AlertDialogTitle><AlertDialogDescription className="text-base font-medium leading-relaxed">Are you sure you want to {confirmType === "cancel" ? "cancel your friendship request" : "unfriend"} <span className="font-bold text-foreground">@{confirmUser?.username}</span>? This action will adjust your community connection.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter className="flex-col sm:flex-row gap-2"><AlertDialogCancel className="rounded-xl h-12 font-bold bg-secondary/50 border-none">Cancel</AlertDialogCancel><AlertDialogAction onClick={confirmAction} className="rounded-xl h-12 font-black italic uppercase tracking-widest bg-destructive hover:bg-destructive/90 text-white shadow-lg shadow-destructive/20">Confirm</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}
