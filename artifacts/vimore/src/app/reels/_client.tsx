"use client";

import { memo, useRef, useEffect, useState, useMemo, useCallback } from "react";
import { saveCache, loadCache, pinMediaInSW, OFFLINE_KEYS } from "@/lib/offline-cache";
import Image from "next/image";
import Link from "next/link";
import {
  Heart,
  MessageCircle,
  Share2,
  Volume2,
  VolumeX,
  ArrowLeft,
  UserPlus,
  Check,
  Download,
  Link as LinkIcon,
  Search,
  Music2,
  ChevronRight,
  Send,
  Loader2,
  Film,
  PlusSquare,
  X,
  Users,
  WifiOff,
  Play,
  Gift,
  Eye,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useNetwork } from "@/context/NetworkContext";
import { getAdaptivePreview } from "@/lib/adaptive-media";
import { Input } from "@/components/ui/input";
import { cn, saveFileToDevice, sanitizeSafeHref } from "@/lib/utils";
import { usePosts } from "@/context/PostContext";
import { useLive, type LiveStreamDoc } from "@/context/LiveContext";
import { LiveReelsCard } from "@/components/live/LivePreviewWidgets";
import { useAdPortal } from "@/context/AdPortalContext";
import {
  buildRandomAdSlots,
  isCampaignActiveAndValid,
  isCampaignVideo,
  matchesAdPlacement,
  pickCampaignForSlot,
} from "@/lib/ad-placement";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/context/LanguageContext";
import type { Post } from "@/context/PostContext";

type ReelFeedItem = Post & {
  isCampaignReel?: boolean;
  campaignTitle?: string;
  actionUrl?: string;
  actionLabel?: string;
  isLiveCard?: boolean;
  live?: LiveStreamDoc;
};

const EFFECT_FILTERS: Record<string, { filter: string; special?: 'mirror' | 'vignette' }> = {
  none:      { filter: 'none' },
  grayscale: { filter: 'grayscale(100%)' },
  noir:      { filter: 'grayscale(100%) contrast(160%) brightness(0.75)' },
  sepia:     { filter: 'sepia(100%)' },
  warm:      { filter: 'sepia(50%) saturate(160%) hue-rotate(-10deg)' },
  cool:      { filter: 'saturate(130%) hue-rotate(200deg) brightness(1.1)' },
  beauty:    { filter: 'blur(0.6px) brightness(1.1) saturate(1.08) contrast(0.92)' },
  film:      { filter: 'sepia(15%) contrast(145%) brightness(0.88) saturate(75%)' },
  mirror:    { filter: 'none', special: 'mirror' },
  vignette:  { filter: 'none', special: 'vignette' },
  natural:   { filter: 'brightness(1.05) contrast(1.08) saturate(1.12)' },
  smooth:    { filter: 'blur(0.6px) brightness(1.08) contrast(0.9) saturate(1.05)' },
  glow:      { filter: 'brightness(1.25) contrast(0.85) saturate(1.15) blur(0.4px)' },
  hdr:       { filter: 'contrast(1.4) saturate(1.5) brightness(0.95)' },
  sunset:    { filter: 'sepia(0.2) hue-rotate(-15deg) saturate(1.5) brightness(1.1)' },
  citynight: { filter: 'brightness(0.85) contrast(1.25) saturate(1.2) hue-rotate(200deg)' },
  rosegold:  { filter: 'sepia(0.3) hue-rotate(-20deg) saturate(1.4) brightness(1.08)' },
  arctic:    { filter: 'hue-rotate(180deg) saturate(0.9) brightness(1.15) contrast(1.05)' },
  candy:     { filter: 'saturate(1.8) brightness(1.1) hue-rotate(330deg) contrast(1.1)' },
  moody:     { filter: 'brightness(0.78) contrast(1.35) saturate(0.9)' },
  dewy:      { filter: 'brightness(1.18) saturate(1.1) contrast(0.88) blur(0.3px)' },
  studio:    { filter: 'brightness(1.1) contrast(1.15) saturate(0.95)' },
  classic:   { filter: 'sepia(0.12) contrast(1.1) saturate(0.9) brightness(1.02)' },
  deep:      { filter: 'contrast(1.5) brightness(0.82) saturate(1.25)' },
  grunge:    { filter: 'contrast(1.45) saturate(0.55) brightness(0.78)' },
  peach:     { filter: 'sepia(0.12) hue-rotate(340deg) saturate(1.35) brightness(1.06)' },
  frozen:    { filter: 'hue-rotate(185deg) saturate(1.3) brightness(1.18) contrast(1.08)' },
  pop:       { filter: 'contrast(1.25) saturate(2.0) brightness(1.05)' },
  haze:      { filter: 'brightness(1.28) contrast(0.75) saturate(0.8) blur(0.5px)' },
  chrome:    { filter: 'grayscale(0.3) contrast(1.3) brightness(1.05) saturate(0.7)' },
};

const SHARE_PLATFORMS = [
  { id: "facebook", label: "Facebook", bg: "bg-[#1877F2]", emoji: "📘" },
  { id: "messenger", label: "Messenger", bg: "bg-gradient-to-br from-blue-600 to-purple-500", emoji: "💬" },
  { id: "whatsapp", label: "WhatsApp", bg: "bg-[#25D366]", emoji: "📱" },
  { id: "instagram", label: "Instagram", bg: "bg-gradient-to-br from-purple-600 via-pink-500 to-orange-400", emoji: "📸" },
  { id: "tiktok", label: "TikTok", bg: "bg-black border border-white/20", emoji: "🎵" },
  { id: "twitter", label: "X / Twitter", bg: "bg-black border border-white/20", emoji: "🐦" },
  { id: "telegram", label: "Telegram", bg: "bg-[#2CA5E0]", emoji: "✈️" },
];

/* ── Seeded Fisher-Yates shuffle — same seed = same order, so feed is stable within a session ── */
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const result = [...arr];
  let s = seed;
  for (let i = result.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    const j = Math.abs(s) % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function MessagePickerSheet({
  reel,
  onClose,
  onBack,
}: {
  reel: Post;
  onClose: () => void;
  onBack: () => void;
}) {
  const { connections, sendChatMessage, incrementShareCount, friendUsernames, triggerHaptic } = usePosts();
  const { toast } = useToast();
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const [sharingTo, setSharingTo] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<Set<string>>(new Set());

  const filteredConnections = useMemo(
    () =>
      connections.filter(
        (c) =>
          !("isGroup" in c && c.isGroup) &&
          friendUsernames.has(c.username) &&
          (c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            c.username.toLowerCase().includes(searchQuery.toLowerCase()))
      ),
    [connections, searchQuery, friendUsernames]
  );

  const handleSend = async (recipientId: string, recipientName: string) => {
    if (sharingTo || sentTo.has(recipientId)) return;
    triggerHaptic(20);
    setSharingTo(recipientId);
    await sendChatMessage(recipientId, {
      type: "video",
      mediaUrl: reel.videoUrl,
      text: `Shared a reel from @${reel.user?.username || 'vimore'}: ${(reel.content || '').slice(0, 80)}${(reel.content || '').length > 80 ? "..." : ""}`,
    });
    incrementShareCount?.(reel.$id);
    setSentTo((prev) => new Set(prev).add(recipientId));
    setSharingTo(null);
    toast({ title: "Reel sent", description: `To ${recipientName}` });
  };

  return (
    <div className="fixed inset-0 bg-black/90 z-[210] flex items-end animate-in fade-in duration-200">
      <div className="w-full bg-[#141414] rounded-t-3xl max-h-[85vh] flex flex-col">
        <div className="flex items-center gap-3 px-4 pt-4 pb-3 border-b border-white/10">
          <button
            onClick={onBack}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"
          >
            <ArrowLeft className="w-4 h-4 text-white" />
          </button>
          <h3 className="text-white font-black flex-1">{t('reel_share_title')}</h3>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center">
            <X className="w-4 h-4 text-white" />
          </button>
        </div>
        <div className="p-3 border-b border-white/10">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
            <Input
              placeholder={t('reel_search_people')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 bg-white/10 border-white/10 text-white placeholder:text-white/40 rounded-xl focus-visible:ring-primary/50"
            />
          </div>
        </div>
        <div className="overflow-y-auto flex-1 p-2">
          {filteredConnections.map((conn) => {
            const isSent = sentTo.has(conn.$id);
            const isSending = sharingTo === conn.$id;
            return (
              <button
                key={conn.$id}
                onClick={() => handleSend(conn.$id, conn.name)}
                disabled={isSending}
                className="w-full flex items-center gap-3 p-3 rounded-2xl hover:bg-white/8 transition-colors text-left"
              >
                <Avatar className="h-11 w-11 border-2 border-white/10 flex-shrink-0">
                  <AvatarImage src={conn.avatar} />
                  <AvatarFallback>{conn.name?.[0] || 'V'}</AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-bold text-sm truncate">{conn.name || 'User'}</p>
                  <p className="text-white/50 text-xs truncate">@{conn.username || ''}</p>
                </div>
                <div
                  className={cn(
                    "w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 transition-all",
                    isSent ? "bg-green-500/20" : "bg-primary/20 hover:bg-primary/40"
                  )}
                >
                  {isSending ? (
                    <Loader2 className="w-4 h-4 text-primary animate-spin" />
                  ) : isSent ? (
                    <Check className="w-4 h-4 text-green-400" />
                  ) : (
                    <Send className="w-4 h-4 text-primary" />
                  )}
                </div>
              </button>
            );
          })}
          {filteredConnections.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-10">
              <p className="text-center text-white/30 text-sm">{t('reel_no_friends')}</p>
              <p className="text-center text-white/20 text-xs">{t('reel_no_friends_desc')}</p>
            </div>
          )}
        </div>
        {sentTo.size > 0 && (
          <div className="p-4 border-t border-white/10">
            <button
              onClick={onClose}
              className="w-full py-3 bg-primary rounded-2xl text-white font-black text-sm"
            >
              Done · Sent to {sentTo.size} {sentTo.size === 1 ? "person" : "people"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ReelShareSheet({ reel, onClose }: { reel: Post; onClose: () => void }) {
  const { addStory, incrementShareCount, triggerHaptic } = usePosts();
  const { triggerDownloadWithAd } = useAdPortal();
  const { tier: netTier } = useNetwork();
  const { toast } = useToast();
  const { t } = useTranslation();
  const [copiedLink, setCopiedLink] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showMessagePicker, setShowMessagePicker] = useState(false);

  const handleShareToStory = () => {
    triggerHaptic(25);
    addStory({
      type: "video",
      videoUrl: reel.videoUrl,
      image: reel.image || reel.user?.avatar || "",
      background: "bg-black",
      textOverlays: [{ text: `@${reel.user?.username || 'vimore'}`, x: 50, y: 85, color: "#FFFFFF" }],
    });
    incrementShareCount?.(reel.$id);
    toast({ title: "Added to your story" });
    onClose();
  };

  const handleDownload = () => {
    if (isDownloading || !reel.videoUrl) return;
    triggerHaptic(20);
    onClose();
    triggerDownloadWithAd('reel', async () => {
      setIsDownloading(true);
      try {
        await saveFileToDevice(reel.videoUrl!, `vimore_reel_${reel.$id}.mp4`);
        toast({ title: "Reel downloaded" });
      } catch {
        toast({ title: "Download failed", variant: "destructive" });
      } finally {
        setIsDownloading(false);
      }
    });
  };

  const handleCopyLink = async () => {
    triggerHaptic(10);
    const link = `https://vimore.cfd/reels/${reel.$id}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
      toast({ title: "Link copied" });
    } catch {
      toast({ title: "Could not copy link", variant: "destructive" });
    }
  };

  const handleExternalShare = (platform: (typeof SHARE_PLATFORMS)[0]) => {
    triggerHaptic(15);
    const link = `https://vimore.cfd/reels/${reel.$id}`;
    const text = encodeURIComponent(`Check this out on ViMore: ${(reel.content || '').slice(0, 60)}`);
    const encodedLink = encodeURIComponent(link);
    const urls: Record<string, string> = {
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedLink}`,
      messenger: `fb-messenger://share?link=${encodedLink}`,
      whatsapp: `https://wa.me/?text=${text}%20${encodedLink}`,
      instagram: `https://www.instagram.com/`,
      tiktok: `https://www.tiktok.com/`,
      twitter: `https://twitter.com/intent/tweet?text=${text}&url=${encodedLink}`,
      telegram: `https://t.me/share/url?url=${encodedLink}&text=${text}`,
    };
    const url = urls[platform.id];
    if (url) window.open(url, "_blank");
    incrementShareCount?.(reel.$id);
  };

  if (showMessagePicker) {
    return (
      <MessagePickerSheet
        reel={reel}
        onClose={onClose}
        onBack={() => setShowMessagePicker(false)}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 bg-black/70 z-[200] flex items-end animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full bg-[#141414] rounded-t-3xl animate-in slide-in-from-bottom duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 bg-white/20 rounded-full" />
        </div>
        <div className="flex items-center justify-between px-4 py-2">
          <h3 className="text-white font-black text-base">{t('reel_share_title')}</h3>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center">
            <X className="w-4 h-4 text-white" />
          </button>
        </div>
        <div className="mx-4 mb-4 flex items-center gap-3 p-3 bg-white/5 rounded-2xl border border-white/10">
          <div className="w-14 h-16 rounded-xl overflow-hidden bg-black flex-shrink-0 relative">
            {reel.image ? (
              <Image src={getAdaptivePreview(reel.image, 'thumb', netTier) || reel.image} alt="" fill className="object-cover" sizes="56px" />
            ) : (
              <div className="w-full h-full bg-white/10 flex items-center justify-center">
                <Music2 className="w-5 h-5 text-white/40" />
              </div>
            )}
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-6 h-6 rounded-full bg-black/50 flex items-center justify-center">
                <Film className="w-3 h-3 text-white" />
              </div>
            </div>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white font-bold text-sm">@{reel.user?.username || 'vimore'}</p>
            <p className="text-white/50 text-xs mt-0.5 line-clamp-2">{reel.content || ''}</p>
          </div>
        </div>
        <div className="px-4 pb-3">
          <p className="text-white/40 text-[10px] font-black uppercase tracking-widest mb-3">{t('reel_share_to')}</p>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
            {SHARE_PLATFORMS.map((platform) => (
              <button key={platform.id} onClick={() => handleExternalShare(platform)} className="flex flex-col items-center gap-1.5 flex-shrink-0">
                <div className={cn("w-12 h-12 rounded-2xl flex items-center justify-center text-xl", platform.bg)}>
                  <span role="img">{platform.emoji}</span>
                </div>
                <span className="text-white/50 text-[9px] font-bold w-12 text-center truncate">{platform.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="px-4 pb-3 grid grid-cols-3 gap-2">
          <button
            onClick={() => setShowMessagePicker(true)}
            className="flex flex-col items-center gap-2 p-3 bg-white/5 hover:bg-white/10 rounded-2xl transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
              <MessageCircle className="w-5 h-5 text-primary" />
            </div>
            <span className="text-white/70 text-[10px] font-bold">{t('reel_message_btn')}</span>
          </button>
          <button
            onClick={handleShareToStory}
            className="flex flex-col items-center gap-2 p-3 bg-white/5 hover:bg-white/10 rounded-2xl transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-rose-500/20 flex items-center justify-center">
              <PlusSquare className="w-5 h-5 text-rose-400" />
            </div>
            <span className="text-white/70 text-[10px] font-bold">{t('reel_story_btn')}</span>
          </button>
          <button
            onClick={handleDownload}
            disabled={isDownloading}
            className="flex flex-col items-center gap-2 p-3 bg-white/5 hover:bg-white/10 rounded-2xl transition-colors disabled:opacity-50"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center">
              {isDownloading ? <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" /> : <Download className="w-5 h-5 text-emerald-400" />}
            </div>
            <span className="text-white/70 text-[10px] font-bold">{t('reel_download_btn')}</span>
          </button>
        </div>
        <div className="px-4 pb-8">
          <button
            onClick={handleCopyLink}
            className="w-full flex items-center gap-3 p-3 bg-white/5 hover:bg-white/10 rounded-2xl transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center flex-shrink-0">
              {copiedLink ? <Check className="w-4 h-4 text-green-400" /> : <LinkIcon className="w-4 h-4 text-white/60" />}
            </div>
            <span className="text-white/80 text-sm font-bold flex-1 text-left">
              {copiedLink ? t('reel_link_copied') : t('reel_copy_link')}
            </span>
            <ChevronRight className="w-4 h-4 text-white/20" />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Action Button ─── */
function ActionBtn({
  onClick,
  disabled,
  children,
  label,
  glow,
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  label?: string;
  glow?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex flex-col items-center gap-1 active:scale-75 transition-transform disabled:opacity-40 group",
      )}
    >
      <div className={cn(
        "w-11 h-11 rounded-2xl flex items-center justify-center backdrop-blur-md border transition-all",
        "bg-black/30 border-white/10 group-active:bg-white/20",
        glow && `shadow-lg ${glow}`
      )}>
        {children}
      </div>
      {label && <span className="text-white text-[10px] font-bold drop-shadow tracking-wide">{label}</span>}
    </button>
  );
}

const ReelItem = memo(function ReelItem({
  reel,
  index,
  isMuted,
  isActive,
  shouldMountVideo,
  onVideoRef,
  onContainerRef,
  onToggleMute,
  onOpenShare,
  onOpenComment,
  onMarkSeen,
}: {
  reel: ReelFeedItem;
  index: number;
  isMuted: boolean;
  isActive: boolean;
  shouldMountVideo: boolean;
  onVideoRef: (index: number, el: HTMLVideoElement | null) => void;
  onContainerRef: (index: number, el: HTMLDivElement | null) => void;
  onToggleMute: () => void;
  onOpenShare: (reel: ReelFeedItem) => void;
  onOpenComment: (reel: ReelFeedItem) => void;
  onMarkSeen: (id: string) => void;
}) {
  const {
    currentUser,
    isPostLiked,
    toggleLikePost,
    isFriend,
    isRequestSent,
    sendFriendRequest,
    cancelFriendRequest,
    followingUsernames,
    openGiftHub,
    settings,
    triggerHaptic,
    recordCampaignImpression,
    recordCampaignClick,
  } = usePosts();
  const { tier: netTier } = useNetwork();
  const { triggerDownloadWithAd } = useAdPortal();
  const { toast } = useToast();
  const [showHeart, setShowHeart] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasVideoError, setHasVideoError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekFlash, setSeekFlash] = useState<'left' | 'right' | null>(null);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  const [localLikes, setLocalLikes] = useState(reel.likes || 0);
  const [isCaptionExpanded, setIsCaptionExpanded] = useState(false);
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundAudioRef = useRef<HTMLAudioElement | null>(null);
  const seenMarkedRef = useRef(false);

  useEffect(() => {
    setLocalLikes(reel.likes || 0);
  }, [reel.likes]);

  useEffect(() => {
    setHasVideoError(false);
  }, [reel.videoUrl, shouldMountVideo]);

  const combinedVideoRef = useCallback((el: HTMLVideoElement | null) => {
    setVideoElement(el);
    onVideoRef(index, el);
  }, [index, onVideoRef]);

  const combinedContainerRef = useCallback((el: HTMLDivElement | null) => {
    onContainerRef(index, el);
  }, [index, onContainerRef]);

  // Release hardware video decoder and buffers whenever this reel is lazy-unmounted or leaves viewport
  useEffect(() => {
    if (!shouldMountVideo) {
      setIsPlaying(false);
      setCurrentTime(0);
    }
    if (!videoElement) return;
    return () => {
      try {
        videoElement.pause();
        videoElement.removeAttribute('src');
        videoElement.load();
      } catch { /* ignore */ }
    };
  }, [videoElement, shouldMountVideo]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
      if (heartTimerRef.current) clearTimeout(heartTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!videoElement) return;
    const handleTimeUpdate = () => setCurrentTime(videoElement.currentTime);
    const handleLoadedMetadata = () => setDuration(videoElement.duration || 0);
    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleError = () => {
      setIsPlaying(false);
      if (shouldMountVideo) setHasVideoError(true);
    };
    videoElement.addEventListener('timeupdate', handleTimeUpdate);
    videoElement.addEventListener('loadedmetadata', handleLoadedMetadata);
    videoElement.addEventListener('play', handlePlay);
    videoElement.addEventListener('pause', handlePause);
    videoElement.addEventListener('error', handleError);
    return () => {
      videoElement.removeEventListener('timeupdate', handleTimeUpdate);
      videoElement.removeEventListener('loadedmetadata', handleLoadedMetadata);
      videoElement.removeEventListener('play', handlePlay);
      videoElement.removeEventListener('pause', handlePause);
      videoElement.removeEventListener('error', handleError);
    };
  }, [videoElement, shouldMountVideo]);

  // Mark reel as seen after 2s of active play or track campaign impression
  useEffect(() => {
    if (!isActive || seenMarkedRef.current) return;
    if (reel.isCampaignReel) {
      seenMarkedRef.current = true;
      recordCampaignImpression?.(reel.$id);
      return;
    }
    const timer = setTimeout(() => {
      onMarkSeen(reel.$id);
      seenMarkedRef.current = true;
    }, 2000);
    return () => clearTimeout(timer);
  }, [isActive, reel.$id, reel.isCampaignReel, onMarkSeen, recordCampaignImpression]);

  const username = reel.user?.username || 'vimore';
  const displayName = reel.user?.name || 'ViMore Creator';
  const isLiked = isPostLiked(reel.$id);
  const isOwn = currentUser?.username === username;
  const isFollowing = followingUsernames.has(username);
  const reelData = reel as unknown as Record<string, unknown>;
  const soundId = reelData.sound_id as string | undefined;
  const soundTitle = reelData.sound_title as string | undefined;
  const soundArtist = reelData.sound_artist as string | undefined;
  const soundStartTime = Number(reelData.sound_start_time ?? 0);

  const rawEffects = reelData.effects_applied as string[] | undefined;
  const effectId = rawEffects?.[0] ?? 'none';
  const effectDef = EFFECT_FILTERS[effectId] ?? EFFECT_FILTERS.none;
  const videoFilter = effectDef.filter !== 'none' ? effectDef.filter : undefined;
  const videoMirror = effectDef.special === 'mirror';
  const showVignetteOverlay = effectDef.special === 'vignette';

  useEffect(() => {
    if (!soundId) return;
    const shouldLoadSound = isActive && (netTier !== 'lite' || isPlaying);
    const isReelMedia = soundId.startsWith('reel_media:');
    const soundUrl = isReelMedia
      ? `/api/file/${encodeURIComponent('reel_media')}/${encodeURIComponent(soundId.replace('reel_media:', ''))}`
      : `/api/file/${encodeURIComponent('sounds')}/${encodeURIComponent(soundId)}`;

    if (shouldLoadSound) {
      if (!soundAudioRef.current) {
        const audio = new Audio(soundUrl);
        audio.currentTime = soundStartTime;
        audio.muted = isMuted;
        audio.loop = netTier !== 'lite';
        soundAudioRef.current = audio;
      }
      if (isPlaying || netTier !== 'lite') {
        soundAudioRef.current.play().catch(() => {});
      }
    } else if (soundAudioRef.current) {
      soundAudioRef.current.pause();
      soundAudioRef.current.removeAttribute('src');
      soundAudioRef.current.load();
      soundAudioRef.current = null;
    }
    return () => {
      if (!isActive && soundAudioRef.current) {
        soundAudioRef.current.pause();
        soundAudioRef.current.removeAttribute('src');
        soundAudioRef.current.load();
        soundAudioRef.current = null;
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, soundId, netTier, isPlaying]);

  useEffect(() => {
    if (soundAudioRef.current) soundAudioRef.current.muted = isMuted;
  }, [isMuted]);

  useEffect(() => {
    if (!soundAudioRef.current) return;
    if (isPlaying) soundAudioRef.current.play().catch(() => {});
    else soundAudioRef.current.pause();
  }, [isPlaying]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (videoElement && !videoElement.paused) videoElement.pause();
        if (soundAudioRef.current && !soundAudioRef.current.paused) soundAudioRef.current.pause();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [videoElement]);

  const handleDownload = () => {
    if (isDownloading || !reel.videoUrl) return;
    triggerHaptic(20);
    triggerDownloadWithAd('reel', async () => {
      setIsDownloading(true);
      try {
        await saveFileToDevice(reel.videoUrl!, `vimore_reel_${reel.$id}.mp4`);
        toast({ title: 'Reel saved to device' });
      } catch {
        toast({ title: 'Download failed', variant: 'destructive' });
      } finally {
        setIsDownloading(false);
      }
    });
  };

  const isFriendWith = isFriend(username);
  const requestSent = isRequestSent(username);

  const handleTap = (e: React.MouseEvent) => {
    const now = Date.now();
    const x = e.clientX;
    const width = (e.currentTarget as HTMLElement).clientWidth;

    if (now - lastTapRef.current < 300) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (x < width * 0.35) {
        triggerHaptic(20);
        if (videoElement) videoElement.currentTime = Math.max(0, videoElement.currentTime - 10);
        setSeekFlash('left');
        if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
        seekTimerRef.current = setTimeout(() => setSeekFlash(null), 700);
      } else if (x > width * 0.65) {
        triggerHaptic(20);
        if (videoElement) videoElement.currentTime = Math.min(videoElement.duration || 0, videoElement.currentTime + 10);
        setSeekFlash('right');
        if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
        seekTimerRef.current = setTimeout(() => setSeekFlash(null), 700);
      } else {
        triggerHaptic(30);
        if (!isLiked) {
          setLocalLikes(prev => prev + 1);
          toggleLikePost(reel.$id);
        }
        setShowHeart(true);
        if (heartTimerRef.current) clearTimeout(heartTimerRef.current);
        heartTimerRef.current = setTimeout(() => setShowHeart(false), 900);
      }
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
      singleTapTimerRef.current = setTimeout(() => {
        if (videoElement) {
          if (videoElement.paused) videoElement.play().catch(() => {});
          else videoElement.pause();
        }
        singleTapTimerRef.current = null;
      }, 300);
    }
  };

  const handleFollowToggle = () => {
    triggerHaptic(20);
    if (requestSent) cancelFriendRequest(username);
    else sendFriendRequest(username);
  };

  const fmt = (n: number) => (n >= 1000000 ? `${(n / 1000000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : n.toString());
  const posterUrl = getAdaptivePreview(reel.image, 'fullscreen', netTier) || reel.image || undefined;

  if (reel.isLiveCard && reel.live) {
    return (
      <div
        ref={combinedContainerRef}
        data-index={index}
        className="relative w-full flex-shrink-0 snap-start bg-black overflow-hidden"
        style={{ height: "100svh" }}
      >
        <LiveReelsCard live={reel.live} />
      </div>
    );
  }

  return (
    <div
      ref={combinedContainerRef}
      data-index={index}
      className="relative w-full flex-shrink-0 snap-start bg-black overflow-hidden"
      style={{ height: "100svh" }}
    >
      {/* Lightweight poster fallback while video is windowed out */}
      {posterUrl && (
        <img
          src={posterUrl}
          alt=""
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          style={{ filter: videoFilter, transform: videoMirror ? 'scaleX(-1)' : undefined }}
        />
      )}

      {/* Video — lazy-mounted (active-only in Lite mode, +/-1 window otherwise) */}
      {shouldMountVideo && reel.videoUrl && !hasVideoError ? (
        <video
          ref={combinedVideoRef}
          src={netTier === 'lite' && !posterUrl && !isPlaying ? `${reel.videoUrl}#t=0.05` : reel.videoUrl}
          poster={posterUrl}
          loop={netTier !== 'lite'}
          playsInline
          muted={isMuted}
          preload={netTier === 'lite' ? (posterUrl ? 'none' : 'metadata') : (isActive ? 'auto' : 'metadata')}
          className="absolute inset-0 w-full h-full object-cover"
          style={{ filter: videoFilter, transform: videoMirror ? 'scaleX(-1)' : undefined }}
        />
      ) : null}

      {hasVideoError && (
        <div className="absolute inset-0 z-[2] flex flex-col items-center justify-center bg-black/70 pointer-events-none px-6 text-center">
          <Film className="w-10 h-10 text-white/40 mb-2" />
          <p className="text-white/70 text-xs font-bold">Video unavailable right now</p>
        </div>
      )}

      {/* Vignette */}
      {showVignetteOverlay && (
        <div className="absolute inset-0 pointer-events-none z-[1]"
          style={{ background: 'radial-gradient(ellipse at center, transparent 35%, rgba(0,0,0,0.72) 100%)' }}
        />
      )}

      {/* Cinematic gradient overlays */}
      <div className="absolute inset-0 pointer-events-none">
        {/* Top fade for header */}
        <div className="absolute top-0 left-0 right-0 h-40 bg-gradient-to-b from-black/60 via-black/20 to-transparent" />
        {/* Bottom fade for info area */}
        <div className="absolute bottom-0 left-0 right-0 h-72 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
      </div>

      {/* Tap zone */}
      <div className="absolute inset-0 z-10" onClick={handleTap} />

      {/* Double-tap heart burst */}
      {showHeart && (
        <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
          <div className="relative">
            <div className="absolute inset-0 bg-rose-500/30 rounded-full blur-3xl scale-150" />
            <Heart className="w-28 h-28 text-rose-500 fill-rose-500 drop-shadow-2xl animate-in zoom-in-50 fade-in duration-200 relative" />
          </div>
        </div>
      )}

      {/* Seek flash */}
      {seekFlash === 'left' && (
        <div className="absolute left-0 top-0 bottom-0 w-1/3 z-20 flex items-center justify-center pointer-events-none animate-in fade-in duration-100">
          <div className="bg-black/40 backdrop-blur-md rounded-2xl px-4 py-2.5 flex items-center gap-1.5 border border-white/10">
            <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24"><path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z"/></svg>
            <span className="text-white text-xs font-black">10s</span>
          </div>
        </div>
      )}
      {seekFlash === 'right' && (
        <div className="absolute right-0 top-0 bottom-0 w-1/3 z-20 flex items-center justify-center pointer-events-none animate-in fade-in duration-100">
          <div className="bg-black/40 backdrop-blur-md rounded-2xl px-4 py-2.5 flex items-center gap-1.5 border border-white/10">
            <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24"><path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z"/></svg>
            <span className="text-white text-xs font-black">10s</span>
          </div>
        </div>
      )}

      {/* Paused overlay */}
      {!isPlaying && Boolean(reel.videoUrl) && (
        <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
          <div className="w-18 h-18 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center border border-white/20 shadow-2xl" style={{ width: 72, height: 72 }}>
            <Play className="w-9 h-9 text-white fill-white ml-1" />
          </div>
        </div>
      )}

      {/* Sponsored badge */}
      {reel.isCampaignReel && (
        <div className="absolute top-20 left-4 z-30">
          <span className="bg-primary/90 backdrop-blur-sm text-white text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-full border border-white/10 shadow-lg">
            Sponsored
          </span>
        </div>
      )}

      {/* Mute toggle — top right (videos only) */}
      {Boolean(reel.videoUrl) && (
        <button
          onClick={onToggleMute}
          className="absolute top-20 right-4 z-30 w-10 h-10 rounded-2xl bg-black/40 backdrop-blur-md border border-white/10 flex items-center justify-center active:scale-90 transition-transform shadow-lg"
        >
          {isMuted ? <VolumeX className="w-4 h-4 text-white" /> : <Volume2 className="w-4 h-4 text-white" />}
        </button>
      )}

      {/* ── Right action rail (avatar + action buttons) ── */}
      <div className="absolute right-3 bottom-28 z-30 flex flex-col items-center gap-3 pointer-events-auto">
        {/* Avatar + follow */}
        <div className="relative mb-1">
          <Link href={reel.isCampaignReel ? "/" : `/profile/${username}`}>
            <div className="relative">
              <div className="absolute -inset-0.5 rounded-full bg-gradient-to-br from-primary via-purple-500 to-pink-500 opacity-80" />
              <Avatar className="h-12 w-12 border-2 border-black relative">
                <AvatarImage src={getAdaptivePreview(reel.user?.avatar, 'avatar', netTier) || reel.user?.avatar} />
                <AvatarFallback>{displayName[0] || 'V'}</AvatarFallback>
              </Avatar>
            </div>
          </Link>
          {!isOwn && !reel.isCampaignReel && (
            <button
              onClick={handleFollowToggle}
              className={cn(
                "absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full flex items-center justify-center shadow-lg transition-all active:scale-90 border border-black",
                isFriendWith || isFollowing ? "bg-white" : requestSent ? "bg-white/60" : "bg-primary"
              )}
            >
              {isFriendWith || isFollowing
                ? <Check className="w-2.5 h-2.5 text-primary" />
                : <UserPlus className="w-2.5 h-2.5 text-white" />
              }
            </button>
          )}
        </div>

        {!reel.isCampaignReel && (
          <>
            {/* Like */}
            <ActionBtn
              onClick={() => {
                triggerHaptic(20);
                setLocalLikes(prev => Math.max(0, prev + (isLiked ? -1 : 1)));
                toggleLikePost(reel.$id);
              }}
              label={fmt(localLikes)}
              glow={isLiked ? "shadow-rose-500/30" : undefined}
            >
              <Heart className={cn("w-6 h-6 transition-all", isLiked ? "text-rose-500 fill-rose-500 scale-110" : "text-white")} />
            </ActionBtn>

            {/* Comment */}
            <ActionBtn
              onClick={() => { triggerHaptic(10); onOpenComment(reel); }}
              label={fmt(reel.comments || 0)}
            >
              <MessageCircle className="w-6 h-6 text-white" />
            </ActionBtn>

            {/* Share */}
            <ActionBtn
              onClick={() => { triggerHaptic(10); onOpenShare(reel); }}
              label={fmt(reel.shares || 0)}
            >
              <Share2 className="w-5 h-5 text-white" />
            </ActionBtn>

            {/* Download */}
            <ActionBtn
              onClick={handleDownload}
              disabled={isDownloading}
              label="Save"
            >
              {isDownloading
                ? <Loader2 className="w-5 h-5 text-white animate-spin" />
                : <Download className="w-5 h-5 text-white" />
              }
            </ActionBtn>

            {/* Gift */}
            {!isOwn && settings?.isGiftingEnabled && (
              <ActionBtn
                onClick={() => { triggerHaptic(30); openGiftHub(reel.user as any); }}
                label="Gift"
                glow="shadow-yellow-400/30"
              >
                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-yellow-400 to-pink-500 flex items-center justify-center">
                  <Gift className="w-3.5 h-3.5 text-white fill-white" />
                </div>
              </ActionBtn>
            )}
          </>
        )}
      </div>


      {/* ── Bottom info area ── */}
      <div className="absolute bottom-14 left-3 right-16 z-30 pointer-events-none">
        {reel.isCampaignReel ? (
          <>
            <p className="text-white/50 text-[10px] font-bold uppercase tracking-widest mb-1">ViMore Official</p>
            <p className="text-white font-black text-base drop-shadow mb-1">{reel.campaignTitle}</p>
            <p className="text-white/80 text-sm leading-snug line-clamp-2 drop-shadow-sm mb-3">{reel.content}</p>
            {(() => {
              const safeActionUrl = sanitizeSafeHref(reel.actionUrl, true);
              if (!safeActionUrl || !reel.actionLabel) return null;
              return (
                <a
                  href={safeActionUrl}
                  target={safeActionUrl.startsWith('http') ? '_blank' : '_self'}
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    e.stopPropagation();
                    recordCampaignClick?.(reel.$id);
                  }}
                  className="pointer-events-auto inline-flex items-center gap-2 bg-primary text-white text-sm font-black px-4 py-2 rounded-full shadow-lg active:scale-95 transition-transform"
                >
                  {reel.actionLabel}
                </a>
              );
            })()}
          </>
        ) : (
          <>
            <Link
              href={`/profile/${username}`}
              className="flex items-center gap-2 mb-2 pointer-events-auto w-fit"
            >
              <span className="text-white font-black text-sm drop-shadow">{displayName}</span>
              <span className="text-white/60 text-xs">@{username}</span>
              {reel.user?.isVerified && (
                <div className="w-4 h-4 bg-primary rounded-full flex items-center justify-center flex-shrink-0">
                  <Check className="w-2.5 h-2.5 text-white" />
                </div>
              )}
            </Link>
            <div className="pointer-events-auto">
              <div className={cn(isCaptionExpanded && "max-h-44 overflow-y-auto pr-1 rounded-xl bg-black/55 backdrop-blur-sm p-2.5")}>
                <p className={cn(
                  "text-white/90 text-sm leading-snug drop-shadow-sm font-medium whitespace-pre-wrap break-words",
                  !isCaptionExpanded && "line-clamp-2"
                )}>
                  {reel.content || ''}
                </p>
              </div>
              {((reel.content || '').length > 90 || (reel.content || '').includes('\n')) && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setIsCaptionExpanded(prev => !prev); }}
                  className="mt-1 text-xs font-bold text-white/80 hover:text-white underline-offset-2 hover:underline"
                >
                  {isCaptionExpanded ? 'Show less' : 'See more'}
                </button>
              )}
            </div>
            {/* Views pill */}
            {(reel.views || 0) > 0 && (
              <div className="flex items-center gap-1 mt-2">
                <Eye className="w-3 h-3 text-white/50" />
                <span className="text-white/50 text-xs font-bold">{fmt(reel.views || 0)} views</span>
              </div>
            )}
            <div className="flex items-center gap-1.5 mt-2">
              <Music2 className="w-3 h-3 text-white/60 flex-shrink-0 animate-spin [animation-duration:6s]" />
              <p className="text-white/60 text-xs truncate">
                {soundTitle ? `${soundTitle} · ${soundArtist || displayName}` : `Original Sound · ${displayName}`}
              </p>
            </div>
          </>
        )}
      </div>

      {/* ── Progress bar ── */}
      <div className="absolute bottom-0 left-0 right-0 z-30 px-3 pb-3 pt-1">
        <div className="flex items-center gap-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (videoElement) {
                if (videoElement.paused) videoElement.play().catch(() => {});
                else videoElement.pause();
              }
            }}
            className="w-7 h-7 rounded-xl bg-black/50 backdrop-blur-sm border border-white/10 flex items-center justify-center flex-shrink-0 active:scale-90 transition-transform"
          >
            {isPlaying ? (
              <svg className="w-3.5 h-3.5 text-white" fill="currentColor" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
            ) : (
              <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
            )}
          </button>
          <div
            className="flex-1 h-1 bg-white/20 rounded-full relative cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              if (!videoElement || !duration) return;
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              videoElement.currentTime = ratio * duration;
            }}
            onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => {
              if (e.buttons !== 1) return;
              e.stopPropagation();
              if (!videoElement || !duration) return;
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              videoElement.currentTime = ratio * duration;
            }}
          >
            <div
              className="h-full bg-gradient-to-r from-primary to-purple-500 rounded-full transition-none"
              style={{ width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 bg-white rounded-full shadow-md -translate-x-1/2 border-2 border-primary"
              style={{ left: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
            />
          </div>
          <span className="text-white/50 text-[9px] font-bold tabular-nums flex-shrink-0">
            {Math.floor(currentTime / 60)}:{String(Math.floor(currentTime % 60)).padStart(2, '0')} / {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, '0')}
          </span>
        </div>
      </div>

    </div>
  );
});

/* ─────────────────────────────── Main Page ─────────────────────────────── */

export default function ReelsPage() {
  const { currentUser, campaigns, posts, openCommentHub, fetchComments, followingUsernames, followingUserIds, isOffline, fetchReels, postCountOverrides } = usePosts();
  const { activeLives } = useLive();
  const { tier: pageTier } = useNetwork();

  const [cachedReels] = useState<Post[]>(() => loadCache<Post>(OFFLINE_KEYS.REELS));
  const [reelsList, setReelsList] = useState<Post[]>([]);
  const [hasMoreReels, setHasMoreReels] = useState(true);
  const [isLoadingReels, setIsLoadingReels] = useState(false);
  const [reelsError, setReelsError] = useState<string | null>(null);
  const isLoadingReelsRef = useRef(false);
  const reelsPhaseRef = useRef<'connections' | 'global'>('global');
  const reelsConnCursorRef = useRef<string | null>(null);
  const reelsGlobalCursorRef = useRef<string | null>(null);

  // Stable per-session random seed (different every page load = different shuffle)
  const sessionSeed = useRef(Math.floor(Math.random() * 0x7fffffff));

  // Track which reels the user has seen this session
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());
  const markSeen = useCallback((id: string) => {
    setSeenIds(prev => { if (prev.has(id)) return prev; const n = new Set(prev); n.add(id); return n; });
  }, []);

  useEffect(() => {
    if (isLoadingReelsRef.current) return;
    isLoadingReelsRef.current = true;
    setIsLoadingReels(true);
    setReelsError(null);
    fetchReels({ globalCursor: null, limit: 3 })
      .then(({ posts, phase, connCursor, globalCursor, hasMore, error }) => {
        if (error) {
          setReelsError(error);
          if (cachedReels.length > 0) setReelsList(prev => (prev.length > 0 ? prev : cachedReels));
          return;
        }
        setReelsList(posts);
        setHasMoreReels(hasMore);
        reelsPhaseRef.current = phase;
        reelsConnCursorRef.current = connCursor;
        reelsGlobalCursorRef.current = globalCursor;
      })
      .catch(() => {
        setReelsError('No connection');
        if (cachedReels.length > 0) setReelsList(prev => (prev.length > 0 ? prev : cachedReels));
      })
      .finally(() => {
        setIsLoadingReels(false);
        isLoadingReelsRef.current = false;
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchReels]);

  useEffect(() => {
    if (isOffline && reelsList.length === 0 && !isLoadingReels && cachedReels.length > 0) {
      setReelsList(cachedReels);
    }
  }, [isOffline, reelsList.length, isLoadingReels, cachedReels]);

  useEffect(() => {
    if (isOffline || reelsList.length === 0) return;
    const toCache = reelsList.slice(0, 15).map(r => ({
      $id: r.$id, $createdAt: r.$createdAt, user: r.user, content: r.content,
      videoUrl: r.videoUrl, image: r.image,
      likes: r.likes, unlikes: r.unlikes,
      comments: r.comments, shares: r.shares, views: r.views, time: r.time,
    }));
    saveCache(OFFLINE_KEYS.REELS, toCache, 15);
  }, [reelsList, isOffline]);

  const reels = useMemo(() => reelsList.map(r => {
    const ov = postCountOverrides[r.$id];
    if (!ov) return r;
    return { ...r, ...(ov.likes !== undefined ? { likes: ov.likes } : {}), ...(ov.unlikes !== undefined ? { unlikes: ov.unlikes } : {}), ...(ov.comments !== undefined ? { comments: ov.comments } : {}), ...(ov.shares !== undefined ? { shares: ov.shares } : {}) };
  }), [reelsList, postCountOverrides]);

  const isOwnReel = useCallback((r: Post) =>
    Boolean(currentUser?.$id && r.user?.$id === currentUser.$id) ||
    Boolean(currentUser?.username && r.user?.username === currentUser.username),
  [currentUser?.$id, currentUser?.username]);

  const isFollowingAuthor = useCallback((r: Post) =>
    !isOwnReel(r) && (
      followingUsernames.has(r.user?.username) ||
      followingUserIds.has(r.user?.$id)
    ),
  [isOwnReel, followingUsernames, followingUserIds]);

  /* ── For You feed: preserve cursor order so appending next 2 reels never jumps the active reel ── */
  const forYouSorted = useMemo(() => {
    const seen = new Set<string>();
    return reels.filter((r) => {
      if (seen.has(r.$id)) return false;
      seen.add(r.$id);
      return true;
    });
  }, [reels]);

  /* ── Following feed: videos from people the user is following, ranked strictly by latest ── */
  const followingSorted = useMemo(() => {
    const getCreatedTime = (p: Post) => {
      if (p.$createdAt) {
        const ms = new Date(p.$createdAt).getTime();
        if (!Number.isNaN(ms)) return ms;
      }
      return 0;
    };
    return reels
      .filter(r => isFollowingAuthor(r))
      .sort((a, b) => getCreatedTime(b) - getCreatedTime(a));
  }, [reels, isFollowingAuthor]);

  /* ── Synchronized random campaign injection into forYou reel feed ── */
  const reelFeed = useMemo<ReelFeedItem[]>(() => {
    const seed = sessionSeed.current;
    const videoCampaignsRaw = seededShuffle(
      campaigns.filter((c: any) => isCampaignActiveAndValid(c) && matchesAdPlacement(c, 'reel') && Boolean(c.media_url)),
      seed + 10
    );
    const videoCampaigns = videoCampaignsRaw.map((c) => {
      const isVid = isCampaignVideo(c);
      return {
        $id: c.$id,
        user: { name: "ViMore Official", username: "vimore", avatar: "/icon.svg", isVerified: true, role: "Global Node" },
        content: c.content || c.details || c.title || "",
        time: c.timestamp || "Now",
        likes: c.impressions || 0,
        unlikes: 0,
        comments: 0,
        shares: c.clicks || 0,
        views: c.impressions || 0,
        videoUrl: isVid ? c.media_url : undefined,
        image: !isVid ? c.media_url : undefined,
        isCampaignReel: true,
        campaignTitle: c.title || c.business_name,
        actionUrl: c.action_url,
        actionLabel: c.action_label,
      } as unknown as ReelFeedItem;
    });

    const boostedReels: ReelFeedItem[] = seededShuffle(
      (posts || []).filter((p: any) => p.isBoosted && p.type === 'reel'),
      seed + 20
    ) as ReelFeedItem[];

    const liveCards: ReelFeedItem[] = activeLives.map((live) => ({
      $id: `live-card-${live.$id}`,
      user: {
        $id: live.host_id,
        name: live.host_name,
        username: live.host_username,
        avatar: live.host_avatar,
        isVerified: live.host_verified,
      },
      content: live.title,
      time: 'LIVE',
      likes: live.total_likes || 0,
      unlikes: 0,
      comments: 0,
      shares: 0,
      views: live.viewer_count || 0,
      isLiveCard: true,
      live,
    } as unknown as ReelFeedItem));

    if (videoCampaigns.length === 0 && boostedReels.length === 0 && liveCards.length === 0) {
      return forYouSorted as ReelFeedItem[];
    }

    const adSlots = buildRandomAdSlots(forYouSorted.length, seed, 2, 5);
    const result: ReelFeedItem[] = [];
    let reelIdx = 0, campIdx = 0, boostedIdx = 0, liveIdx = 0, countSinceLast = 0;

    if (forYouSorted.length > 0) {
      result.push(forYouSorted[reelIdx++] as ReelFeedItem);
    }
    if (liveCards.length > 0) {
      result.push(liveCards[liveIdx++ % liveCards.length]);
    }
    if (adSlots.has(1) && videoCampaigns.length > 0) {
      const ad = pickCampaignForSlot(videoCampaigns, campIdx++, seed);
      if (ad) result.push(ad);
    }

    let step = 0;
    while (reelIdx < forYouSorted.length) {
      result.push(forYouSorted[reelIdx++] as ReelFeedItem);
      countSinceLast++;
      step++;
      if (liveCards.length > 1 && countSinceLast >= 3) {
        result.push(liveCards[liveIdx++ % liveCards.length]);
      }
      if (adSlots.has(reelIdx) && videoCampaigns.length > 0) {
        const ad = pickCampaignForSlot(videoCampaigns, campIdx++, seed);
        if (ad) result.push(ad);
      }
      if (countSinceLast >= 2 && ((seed + step) % 5 === 0)) {
        countSinceLast = 0;
        if (boostedReels.length > 0) {
          result.push(boostedReels[boostedIdx % boostedReels.length]);
          boostedIdx++;
        }
      }
    }
    if (forYouSorted.length === 0 && liveCards.length > 0) {
      result.push(...liveCards);
    }
    return result;
  }, [forYouSorted, campaigns, posts, activeLives]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [visibleWindowIndices, setVisibleWindowIndices] = useState<Set<number>>(() => new Set([0, 1]));
  const [isMuted, setIsMuted] = useState(false);
  const isMutedRef = useRef(isMuted);
  useEffect(() => { isMutedRef.current = isMuted; }, [isMuted]);
  const [shareReel, setShareReel] = useState<Post | null>(null);
  const [reelTab, setReelTab] = useState<"foryou" | "following">("foryou");

  const activeFeed = reelTab === "following" ? followingSorted as ReelFeedItem[] : reelFeed;

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const containerRefs = useRef<(HTMLDivElement | null)[]>([]);

  const registerVideoRef = useCallback((index: number, el: HTMLVideoElement | null) => {
    videoRefs.current[index] = el;
  }, []);

  const registerContainerRef = useCallback((index: number, el: HTMLDivElement | null) => {
    containerRefs.current[index] = el;
  }, []);

  // IntersectionObserver #1: active playback + pause off-screen videos immediately
  // IntersectionObserver #2: lazy-mount/unmount video elements within a 1-viewport buffer to free memory
  useEffect(() => {
    const rootEl = scrollContainerRef.current;
    const playObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const target = entry.target as HTMLElement;
          const idx = parseInt(target.dataset.index || "0", 10);
          const video = videoRefs.current[idx];
          if (entry.isIntersecting) {
            setActiveIndex(idx);
            if (video) {
              video.muted = isMutedRef.current;
              if (pageTier !== 'lite') video.play().catch(() => {});
              else try { video.pause(); } catch {}
            }
          } else if (video) {
            try {
              video.pause();
              video.currentTime = 0;
            } catch { /* ignore */ }
          }
        });
      },
      { root: rootEl, threshold: 0.6 }
    );

    const mountObserver = new IntersectionObserver(
      (entries) => {
        setVisibleWindowIndices((prev) => {
          let changed = false;
          const next = new Set(prev);
          entries.forEach((entry) => {
            const target = entry.target as HTMLElement;
            const idx = parseInt(target.dataset.index || "0", 10);
            if (entry.isIntersecting) {
              if (!next.has(idx)) { next.add(idx); changed = true; }
            } else if (next.has(idx)) {
              next.delete(idx);
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      },
      { root: rootEl, rootMargin: "100% 0px", threshold: 0.01 }
    );

    containerRefs.current.length = activeFeed.length;
    videoRefs.current.length = activeFeed.length;
    containerRefs.current.forEach((el) => {
      if (!el) return;
      playObserver.observe(el);
      mountObserver.observe(el);
    });
    return () => {
      playObserver.disconnect();
      mountObserver.disconnect();
    };
  }, [activeFeed.length, pageTier, reelTab]);

  // Ensure newly mounted active video starts playing smoothly after entering viewport
  useEffect(() => {
    const video = videoRefs.current[activeIndex];
    if (!video) return;
    video.muted = isMuted;
    if (pageTier !== 'lite' && video.src) {
      video.play().catch(() => {});
    }
  }, [activeIndex, isMuted, pageTier, activeFeed.length, visibleWindowIndices]);

  // Pin only lightweight poster thumbnails (never full multi-MB videos, which double memory/bandwidth during playback)
  useEffect(() => {
    if (isOffline) return;
    const thumbs = [activeFeed[activeIndex]?.image, activeFeed[activeIndex + 1]?.image].filter(
      (u): u is string => Boolean(u)
    );
    if (thumbs.length > 0) pinMediaInSW(thumbs);
  }, [activeIndex, activeFeed, isOffline]);

  const loadMoreReels = useCallback(() => {
    if (!hasMoreReels || isLoadingReelsRef.current) return;
    const isInitialRetry = !reelsGlobalCursorRef.current;
    isLoadingReelsRef.current = true;
    setIsLoadingReels(true);
    setReelsError(null);
    fetchReels({
      globalCursor: reelsGlobalCursorRef.current,
      limit: isInitialRetry ? 3 : 2,
    })
      .then(({ posts, phase, connCursor, globalCursor, hasMore, error }) => {
        if (error) {
          setReelsError(error);
          return;
        }
        setReelsList(prev => {
          if (isInitialRetry) return posts;
          const existingIds = new Set(prev.map(r => r.$id));
          const uniqueNew = posts.filter(r => !existingIds.has(r.$id));
          return uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
        });
        setHasMoreReels(hasMore);
        reelsPhaseRef.current = phase;
        reelsConnCursorRef.current = connCursor;
        if (globalCursor) reelsGlobalCursorRef.current = globalCursor;
      })
      .catch(() => {
        setReelsError('No connection');
      })
      .finally(() => {
        setIsLoadingReels(false);
        isLoadingReelsRef.current = false;
      });
  }, [fetchReels, hasMoreReels]);

  useEffect(() => {
    const organicAhead = activeFeed
      .slice(activeIndex + 1)
      .filter(r => !r.isCampaignReel && !r.isLiveCard).length;
    const shouldPrefetch =
      (activeIndex > 0 && organicAhead <= 1) ||
      (reelTab === 'following' && activeFeed.length === 0 && reelsList.length > 0);
    if (shouldPrefetch && hasMoreReels && !isLoadingReelsRef.current && !reelsError && reelsGlobalCursorRef.current) {
      loadMoreReels();
    }
  }, [activeIndex, activeFeed, hasMoreReels, loadMoreReels, reelTab, reelsList.length, reelsError]);

  const handleOpenComment = useCallback(
    (reel: ReelFeedItem) => {
      if (reel.isCampaignReel) return;
      openCommentHub(reel.$id);
      fetchComments(reel.$id);
    },
    [openCommentHub, fetchComments]
  );

  const handleOpenShare = useCallback((reel: ReelFeedItem) => {
    if (!reel.isCampaignReel) setShareReel(reel);
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((m) => !m);
  }, []);

  const handleTabSwitch = (tab: "foryou" | "following") => {
    setReelTab(tab);
    setActiveIndex(0);
    setVisibleWindowIndices(new Set([0, 1]));
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    videoRefs.current.forEach(v => {
      if (!v) return;
      try {
        v.pause();
        v.currentTime = 0;
      } catch {}
    });
  };

  /* ── Loading screen ── */
  if (isLoadingReels && reelsList.length === 0) {
    return (
      <div className="fixed inset-0 bg-black flex flex-col items-center justify-center gap-5">
        <Link href="/" className="absolute top-safe-or-12 left-4 w-10 h-10 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/10 flex items-center justify-center">
          <ArrowLeft className="w-5 h-5 text-white" />
        </Link>
        <div className="relative">
          <div className="w-16 h-16 rounded-full border-2 border-white/10 border-t-primary animate-spin" />
          <Film className="absolute inset-0 m-auto w-7 h-7 text-white/40" />
        </div>
        <div className="text-center">
          <p className="text-white font-black text-sm uppercase tracking-widest">Loading Reels</p>
          <p className="text-white/30 text-xs mt-1">Curating your feed…</p>
        </div>
      </div>
    );
  }

  /* ── Empty / Offline state ── */
  if (activeFeed.length === 0 && reelTab === "foryou") {
    return (
      <div className="fixed inset-0 bg-black flex flex-col items-center justify-center gap-4">
        <Link href="/" className="absolute top-12 left-4 w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center">
          <ArrowLeft className="w-5 h-5 text-white" />
        </Link>
        {reelsError ? (
          <>
            <div className="w-20 h-20 rounded-3xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-2">
              <WifiOff className="w-10 h-10 text-amber-400" />
            </div>
            <p className="text-white/80 font-black text-lg">No connection</p>
            <button
              type="button"
              onClick={() => loadMoreReels()}
              className="text-xs font-bold text-primary hover:underline"
            >
              Tap to retry
            </button>
          </>
        ) : (
          <>
            <div className="w-20 h-20 rounded-3xl bg-white/5 border border-white/10 flex items-center justify-center mb-2">
              <Film className="w-10 h-10 text-white/20" />
            </div>
            <p className="text-white/60 font-black text-lg">No reels yet</p>
            <p className="text-white/30 text-sm text-center px-8">Videos posted by creators will appear here</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black overflow-hidden">

      {/* Offline banner */}
      {isOffline && (
        <div className="absolute top-0 left-0 right-0 z-50 bg-amber-500/20 backdrop-blur-sm border-b border-amber-500/30 px-4 py-1.5 flex items-center justify-center gap-2 pointer-events-none">
          <WifiOff className="h-3 w-3 text-amber-400 shrink-0" />
          <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">Offline — showing saved reels</span>
        </div>
      )}

      {/* ── Top header overlay ── */}
      <div className="absolute top-0 left-0 right-0 z-40 pointer-events-none">
        <div className="flex items-center justify-between px-4 pt-12 pb-4">
          {/* Back */}
          <Link
            href="/"
            className="pointer-events-auto w-10 h-10 rounded-2xl bg-black/40 backdrop-blur-md border border-white/10 flex items-center justify-center active:scale-90 transition-transform shadow-lg"
          >
            <ArrowLeft className="w-5 h-5 text-white" />
          </Link>

          {/* Tab switcher — pill style */}
          <div className="pointer-events-auto flex items-center bg-black/40 backdrop-blur-md border border-white/10 rounded-2xl p-1 gap-0.5 shadow-lg">
            <button
              onClick={() => handleTabSwitch("foryou")}
              className={cn(
                "px-4 py-1.5 rounded-xl text-sm font-black transition-all",
                reelTab === "foryou"
                  ? "bg-white text-black shadow-sm"
                  : "text-white/60 hover:text-white"
              )}
            >
              For You
            </button>
            <button
              onClick={() => handleTabSwitch("following")}
              className={cn(
                "px-4 py-1.5 rounded-xl text-sm font-black transition-all",
                reelTab === "following"
                  ? "bg-white text-black shadow-sm"
                  : "text-white/60 hover:text-white"
              )}
            >
              Following
            </button>
          </div>

          {/* Spacer */}
          <div className="w-10" />
        </div>
      </div>

      {/* ── Reel scroll container ── */}
      <div
        ref={scrollContainerRef}
        className="h-full w-full overflow-y-scroll snap-y snap-mandatory"
        style={{ scrollbarWidth: "none" }}
      >
        {activeFeed.length === 0 && reelTab === "following" ? (
          <div className="h-full flex flex-col items-center justify-center gap-4 text-center px-8">
            <div className="w-20 h-20 rounded-3xl bg-white/5 border border-white/10 flex items-center justify-center mb-2">
              <Users className="w-10 h-10 text-white/20" />
            </div>
            <p className="text-white/60 font-black text-lg">No reels from following</p>
            <p className="text-white/30 text-sm">Follow creators to see their latest reels here</p>
          </div>
        ) : (
          <>
            {activeFeed.map((reel, index) => (
              <ReelItem
                key={reel.$id ? `${reel.$id}-${index}` : `reel-${index}`}
                reel={reel}
                index={index}
                isMuted={isMuted}
                isActive={activeIndex === index}
                shouldMountVideo={pageTier === 'lite' ? index === activeIndex : (visibleWindowIndices.has(index) || Math.abs(index - activeIndex) <= 1)}
                onVideoRef={registerVideoRef}
                onContainerRef={registerContainerRef}
                onToggleMute={handleToggleMute}
                onOpenShare={handleOpenShare}
                onOpenComment={handleOpenComment}
                onMarkSeen={markSeen}
              />
            ))}
            {isLoadingReels && reelsList.length > 0 && (
              <div className="py-6 w-full flex-shrink-0 snap-end bg-black flex items-center justify-center gap-2">
                <div className="w-4 h-4 rounded-full border-2 border-white/20 border-t-primary animate-spin" />
                <p className="text-white/60 text-xs font-bold">Loading more...</p>
              </div>
            )}
            {!isLoadingReels && reelsError && reelsList.length > 0 && (
              <div className="py-6 w-full flex-shrink-0 snap-end bg-black flex flex-col items-center justify-center gap-1.5">
                <div className="flex items-center gap-2 text-amber-400">
                  <WifiOff className="h-4 w-4" />
                  <span className="text-xs font-bold">No connection</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadMoreReels()}
                  className="text-[11px] font-bold text-primary hover:underline"
                >
                  Tap to retry
                </button>
              </div>
            )}
            {!isLoadingReels && !hasMoreReels && !reelsError && reelsList.length > 0 && (
              <div className="py-6 w-full flex-shrink-0 snap-end bg-black flex items-center justify-center">
                <p className="text-white/50 text-xs font-bold">No more posts</p>
              </div>
            )}
          </>
        )}
      </div>

      {shareReel && (
        <ReelShareSheet reel={shareReel} onClose={() => setShareReel(null)} />
      )}
    </div>
  );
}
