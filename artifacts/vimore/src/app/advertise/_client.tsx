"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  Upload, CheckCircle2, AlertTriangle, Gem, Shield, Video,
  Phone, Link as LinkIcon, MessageCircle, X, Play, Pause,
  Calendar, Zap, Loader2, Film, LayoutList, Trash2, ArrowLeft,
  BarChart2, TrendingUp, MousePointerClick, Eye, Clapperboard, Download, Check,
  Bell, Maximize2, Globe, Image as ImageIcon, Plus, RefreshCw, Code2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn, safeJson } from "@/lib/utils";
import { usePosts } from "@/context/PostContext";
import { useToast } from "@/hooks/use-toast";
import { storage, BUCKET, getFileUrl } from "@/lib/appwrite";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format, addDays } from "date-fns";
import { authFetch } from "@/lib/auth-fetch";
import { CREDIT_PRICES } from "@/lib/credit-pricing";
import {
  AD_PLACEMENTS,
  AD_PLACEMENT_META,
  type AdPlacement,
  formatPlacementLabels,
  serializePlacements,
} from "@/lib/ad-placement";
import {
  AD_BUTTON_TEXT_OPTIONS,
  AD_TYPE_META,
  DELAY_SECONDS_OPTIONS,
  FREQUENCY_OPTIONS,
  NETWORK_AD_MAX_DAYS,
  NETWORK_AD_MIN_DAYS,
  NETWORK_AD_TYPES,
  OTHER_APP_TARGETS,
  WHEN_TO_SHOW_OPTIONS,
  formatCreditsUsd,
  type AdDestinationType,
  type AdTypeChoice,
  type FrequencyOption,
  type NetworkAdType,
  type WhenToShowOption,
} from "@/lib/ads-network-shared";
import {
  DeveloperAdsApiCard,
  NetworkAdLivePhonePreview,
} from "@/components/ad/ads-network-builder";

const FEED_CREDITS_PER_DAY = CREDIT_PRICES.adPerDay;
const FEED_MIN_DAYS = 5;
const MAX_VIDEO_SECONDS = 45;

type ContactType = "url" | "whatsapp" | "call";
type Tab = "create" | "campaigns" | "analytics" | "api";

const ALL_AD_TYPE_CHOICES: {
  id: AdTypeChoice;
  rate: number;
  title: string;
  subtitle: string;
  icon: typeof Video;
}[] = [
  {
    id: "feed",
    rate: CREDIT_PRICES.adPerDay,
    title: "Feed Ad (75 Credits/day)",
    subtitle: "Video ad across Home Feed, Reels, Stories & Downloads",
    icon: Video,
  },
  {
    id: "push_vimore",
    rate: CREDIT_PRICES.pushVimorePerDay,
    title: "In-App Push Ad - ViMore (50 Credits/day)",
    subtitle: "Slides down smoothly inside ViMore (30-min smart cadence)",
    icon: Bell,
  },
  {
    id: "popup_api",
    rate: CREDIT_PRICES.popupApiPerDay,
    title: "Fullscreen Pop-up Ad - Other Apps via API (50 Credits/day)",
    subtitle: "Served via API to partner apps only (never shows in ViMore)",
    icon: Maximize2,
  },
  {
    id: "push_api",
    rate: CREDIT_PRICES.pushApiPerDay,
    title: "In-App Push Ad - Other Apps via API (50 Credits/day)",
    subtitle: "Push banner served via API to AudioWave, TicketLIB, MTL RTC, Hevulex",
    icon: Globe,
  },
];

export default function AdvertisePage() {
  const { currentUser, triggerHaptic, refreshCampaigns } = usePosts();
  const { toast } = useToast();
  const router = useRouter();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const netImageInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<Tab>("create");

  // Multi-select Ad Types (default to feed so existing flow works right away, or user picks any combination)
  const [selectedAdTypes, setSelectedAdTypes] = useState<AdTypeChoice[]>(["push_vimore"]);

  // Push / Pop-up Network Ad Fields
  const [netTitle, setNetTitle] = useState("");
  const [netDescription, setNetDescription] = useState("");
  const [netImageFile, setNetImageFile] = useState<File | null>(null);
  const [netImagePreviewUrl, setNetImagePreviewUrl] = useState<string | null>(null);
  const [netDestType, setNetDestType] = useState<AdDestinationType>("whatsapp");
  const [netDestValue, setNetDestValue] = useState("");
  const [netButtonText, setNetButtonText] = useState<string>("Shop Now");
  const [netTargetApps, setNetTargetApps] = useState<string[]>(["All Apps"]);
  const [customAppInput, setCustomAppInput] = useState("");
  const [netWhenToShow, setNetWhenToShow] = useState<WhenToShowOption>("on_app_open");
  const [netWhenToShowValue, setNetWhenToShowValue] = useState("");
  const [netFrequency, setNetFrequency] = useState<FrequencyOption>("once_per_day");
  const [netFrequencyValue, setNetFrequencyValue] = useState("");
  const [netShowAfterSec, setNetShowAfterSec] = useState<number>(0);
  const [netDays, setNetDays] = useState<number>(5);

  // Existing Feed Ad Fields (preserved intact)
  const [businessName, setBusinessName] = useState("");
  const [details, setDetails] = useState("");
  const [contactType, setContactType] = useState<ContactType>("url");
  const [contactValue, setContactValue] = useState("");
  const [actionLabel, setActionLabel] = useState("");
  const [placements, setPlacements] = useState<AdPlacement[]>([...AD_PLACEMENTS]);
  const [feedDays, setFeedDays] = useState(FEED_MIN_DAYS);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);

  // Submission & Balance state
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStep, setUploadStep] = useState<"idle" | "uploading" | "verifying" | "creating">("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isInsufficient, setIsInsufficient] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [verifiedBalance, setVerifiedBalance] = useState<number | null>(null);

  // Campaigns state
  const [feedAds, setFeedAds] = useState<any[]>([]);
  const [networkAds, setNetworkAds] = useState<any[]>([]);
  const [isLoadingAds, setIsLoadingAds] = useState(true);
  const [managingId, setManagingId] = useState<string | null>(null);

  const selectedNetworkTypes = selectedAdTypes.filter((t): t is NetworkAdType =>
    (NETWORK_AD_TYPES as readonly string[]).includes(t)
  );
  const hasFeedSelected = selectedAdTypes.includes("feed");
  const hasNetworkSelected = selectedNetworkTypes.length > 0;
  const hasOtherAppNetworkSelected =
    selectedNetworkTypes.includes("popup_api") || selectedNetworkTypes.includes("push_api");
  const isPopupRequiredImage = selectedNetworkTypes.includes("popup_api");

  const networkTotalCost = selectedNetworkTypes.length * 50 * netDays;
  const feedTotalCost = hasFeedSelected ? feedDays * FEED_CREDITS_PER_DAY : 0;
  const combinedTotalCost = networkTotalCost + feedTotalCost;

  const netExpiresAt = addDays(new Date(), netDays);
  const feedExpiresAt = addDays(new Date(), feedDays);
  const displayBalance = verifiedBalance ?? currentUser?.creditBalance ?? currentUser?.diamondBalance ?? 0;

  const toggleAdType = (type: AdTypeChoice) => {
    triggerHaptic(10);
    setError(null);
    setIsInsufficient(false);
    setSelectedAdTypes((prev) => {
      if (prev.includes(type)) {
        if (prev.length === 1) return prev;
        return prev.filter((t) => t !== type);
      }
      return [...prev, type];
    });
  };

  const toggleTargetApp = (appName: string) => {
    triggerHaptic(8);
    setNetTargetApps((prev) => {
      if (appName === "All Apps") {
        return ["All Apps"];
      }
      const withoutAll = prev.filter((a) => a !== "All Apps");
      if (withoutAll.includes(appName)) {
        const next = withoutAll.filter((a) => a !== appName);
        return next.length > 0 ? next : ["All Apps"];
      }
      return [...withoutAll, appName];
    });
  };

  const handleAddCustomApp = () => {
    const clean = customAppInput.trim().replace(/[^a-zA-Z0-9 _.-]/g, "").slice(0, 40);
    if (!clean || clean.toLowerCase() === "vimore") return;
    setNetTargetApps((prev) => {
      const withoutAll = prev.filter((a) => a !== "All Apps");
      return withoutAll.includes(clean) ? withoutAll : [...withoutAll, clean];
    });
    setCustomAppInput("");
  };

  const togglePlacement = (id: AdPlacement) => {
    triggerHaptic(10);
    setPlacements((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        return prev.filter((p) => p !== id);
      }
      return [...prev, id];
    });
  };

  const allPlacementsSelected = placements.length === AD_PLACEMENTS.length;
  const toggleAllPlacements = () => {
    triggerHaptic(12);
    setPlacements((prev) => (prev.length === AD_PLACEMENTS.length ? ["feed"] : [...AD_PLACEMENTS]));
  };

  const loadMyAds = useCallback(async () => {
    if (!currentUser?.$id) {
      setIsLoadingAds(false);
      return;
    }
    setIsLoadingAds(true);
    try {
      const res = await authFetch("/api/ads/my");
      if (res.ok) {
        const data = await safeJson<{
          networkAds?: any[];
          feedAds?: any[];
          balance?: number;
        }>(res, {});
        setNetworkAds(Array.isArray(data.networkAds) ? data.networkAds : []);
        setFeedAds(Array.isArray(data.feedAds) ? data.feedAds : []);
        if (typeof data.balance === "number") {
          setVerifiedBalance(data.balance);
        }
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingAds(false);
    }
  }, [currentUser?.$id]);

  useEffect(() => {
    loadMyAds();
  }, [loadMyAds]);

  const handleNetImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (PNG, JPG, or WebP).");
      return;
    }
    if (netImagePreviewUrl) URL.revokeObjectURL(netImagePreviewUrl);
    setNetImageFile(file);
    setNetImagePreviewUrl(URL.createObjectURL(file));
    setError(null);
    setIsInsufficient(false);
    e.target.value = "";
  };

  const removeNetImage = () => {
    if (netImagePreviewUrl) URL.revokeObjectURL(netImagePreviewUrl);
    setNetImageFile(null);
    setNetImagePreviewUrl(null);
  };

  const handleVideoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setError("Please upload a video file.");
      return;
    }
    const url = URL.createObjectURL(file);
    const vid = document.createElement("video");
    vid.preload = "metadata";
    vid.onloadedmetadata = () => {
      if (vid.duration > MAX_VIDEO_SECONDS) {
        setError(`Video must be ${MAX_VIDEO_SECONDS} seconds or less. Yours is ${Math.round(vid.duration)}s.`);
        URL.revokeObjectURL(url);
        e.target.value = "";
        return;
      }
      setVideoDuration(Math.round(vid.duration));
      setVideoFile(file);
      setVideoPreviewUrl(url);
      setError(null);
      setIsInsufficient(false);
    };
    vid.onerror = () => {
      setError("Could not read video file.");
      URL.revokeObjectURL(url);
    };
    vid.src = url;
    e.target.value = "";
  };

  const removeVideo = () => {
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    setVideoFile(null);
    setVideoPreviewUrl(null);
    setVideoDuration(0);
    setIsVideoPlaying(false);
  };

  const toggleVideoPlay = () => {
    const v = videoPreviewRef.current;
    if (!v) return;
    if (isVideoPlaying) {
      v.pause();
      setIsVideoPlaying(false);
    } else {
      v.play();
      setIsVideoPlaying(true);
    }
  };

  const buildFeedActionUrl = (): string => {
    const val = contactValue.trim();
    if (contactType === "whatsapp") return `https://wa.me/${val.replace(/\D/g, "")}`;
    if (contactType === "call") return `tel:${val}`;
    return val.startsWith("http") ? val : `https://${val}`;
  };

  const handleSubmit = async () => {
    setError(null);
    setIsInsufficient(false);
    setSuccessMsg(null);

    if (!currentUser) {
      router.push("/login");
      return;
    }

    if (hasNetworkSelected) {
      if (!netTitle.trim()) {
        setError("Ad Title is required (max 60 characters).");
        return;
      }
      if (!netDescription.trim()) {
        setError("Ad Description is required (max 140 characters).");
        return;
      }
      if (isPopupRequiredImage && !netImageFile) {
        setError("Please upload an image (1080x1080 or 1080x1920) for Fullscreen Pop-up Ads.");
        return;
      }
      if (!netDestValue.trim()) {
        setError("Please enter a destination (WhatsApp number, URL, ViMore Post, or Profile).");
        return;
      }
    }

    if (hasFeedSelected) {
      if (!businessName.trim()) {
        setError("Business name is required for Feed Ad.");
        return;
      }
      if (!details.trim()) {
        setError("Feed Ad description is required.");
        return;
      }
      if (!contactValue.trim()) {
        setError("Feed Ad contact URL or number is required.");
        return;
      }
      if (!actionLabel.trim()) {
        setError("Feed Ad action button label is required.");
        return;
      }
      if (!videoFile) {
        setError("Please upload a video (max 45 seconds) for Feed Ad.");
        return;
      }
      if (feedDays < FEED_MIN_DAYS) {
        setError(`Minimum Feed Ad duration is ${FEED_MIN_DAYS} days.`);
        return;
      }
    }

    if (displayBalance < combinedTotalCost && verifiedBalance !== null) {
      setIsInsufficient(true);
      setError(
        `Insufficient Credits - Go to Credit Hub. You need ${combinedTotalCost} Credits (${formatCreditsUsd(combinedTotalCost)}), but have ${displayBalance} Credits.`
      );
      return;
    }

    setIsUploading(true);
    triggerHaptic(10);

    let uploadedImageId: string | null = null;
    let uploadedVideoId: string | null = null;

    try {
      const { uploadLargeViaClient } = await import("@/lib/upload");
      setUploadStep("uploading");
      setUploadProgress(12);

      let uploadedImageUrl = "";
      if (hasNetworkSelected && netImageFile) {
        uploadedImageId = await uploadLargeViaClient(netImageFile, BUCKET.POST_MEDIA, undefined, {
          onProgress: (pct) => setUploadProgress(Math.min(45, 10 + Math.round(pct * 35))),
        });
        uploadedImageUrl = getFileUrl(BUCKET.POST_MEDIA, uploadedImageId);
      }

      let uploadedVideoUrl = "";
      if (hasFeedSelected && videoFile) {
        uploadedVideoId = await uploadLargeViaClient(videoFile, BUCKET.POST_MEDIA, undefined, {
          onProgress: (pct) => setUploadProgress(Math.min(75, 45 + Math.round(pct * 30))),
        });
        uploadedVideoUrl = getFileUrl(BUCKET.POST_MEDIA, uploadedVideoId);
      }

      setUploadProgress(80);
      setUploadStep("verifying");

      const launchedLabels: string[] = [];

      if (hasNetworkSelected) {
        const res = await authFetch("/api/ads/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            adTypes: selectedNetworkTypes,
            title: netTitle.trim(),
            description: netDescription.trim(),
            imageUrl: uploadedImageUrl,
            imageId: uploadedImageId || "",
            destinationType: netDestType,
            destinationValue: netDestValue.trim(),
            buttonText: netButtonText.trim() || "Learn More",
            targetApps: hasOtherAppNetworkSelected ? netTargetApps : ["ViMore"],
            whenToShow: netWhenToShow,
            whenToShowValue: netWhenToShowValue.trim(),
            frequency: netFrequency,
            frequencyValue: netFrequencyValue.trim(),
            showAfterSec: netShowAfterSec,
            days: netDays,
          }),
        });

        const data = await safeJson<any>(res, {});
        if (!res.ok) {
          if (data.error === "INSUFFICIENT_BALANCE") {
            setIsInsufficient(true);
            setVerifiedBalance(data.current ?? null);
            setError(data.message || "Insufficient Credits - Go to Credit Hub");
            if (uploadedImageId) await storage.deleteFile(BUCKET.POST_MEDIA, uploadedImageId).catch(() => {});
            if (uploadedVideoId) await storage.deleteFile(BUCKET.POST_MEDIA, uploadedVideoId).catch(() => {});
            return;
          }
          throw new Error(data.error || "Failed to launch Push/Pop-up campaign.");
        }

        if (typeof data.newBalance === "number") {
          setVerifiedBalance(data.newBalance);
        }
        launchedLabels.push(
          selectedNetworkTypes.map((t) => AD_TYPE_META[t].shortLabel).join(", ")
        );
      }

      if (hasFeedSelected && uploadedVideoUrl && uploadedVideoId) {
        setUploadStep("creating");
        setUploadProgress(90);

        const res = await authFetch("/api/advertise/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: currentUser.$id,
            businessName: businessName.trim(),
            details: details.trim(),
            actionUrl: buildFeedActionUrl(),
            actionLabel: actionLabel.trim(),
            placements,
            placement: serializePlacements(placements),
            days: feedDays,
            mediaUrl: uploadedVideoUrl,
            mediaId: uploadedVideoId,
            contactType,
          }),
        });

        const data = await safeJson<any>(res, {});
        if (!res.ok) {
          if (data.error === "INSUFFICIENT_BALANCE") {
            setIsInsufficient(true);
            setVerifiedBalance(data.current ?? null);
            setError(data.message || "Insufficient Credits - Go to Credit Hub");
            if (uploadedVideoId) await storage.deleteFile(BUCKET.POST_MEDIA, uploadedVideoId).catch(() => {});
            return;
          }
          throw new Error(data.error || "Feed Ad submission failed.");
        }

        if (typeof data.newBalance === "number") {
          setVerifiedBalance(data.newBalance);
        }
        launchedLabels.push(`Feed Ad (${formatPlacementLabels(placements)})`);
      }

      setUploadProgress(100);
      triggerHaptic(30);

      if (hasNetworkSelected) {
        setNetTitle("");
        setNetDescription("");
        setNetDestValue("");
        setNetDays(5);
        removeNetImage();
      }
      if (hasFeedSelected) {
        setBusinessName("");
        setDetails("");
        setContactValue("");
        setActionLabel("");
        setFeedDays(FEED_MIN_DAYS);
        setPlacements([...AD_PLACEMENTS]);
        setContactType("url");
        removeVideo();
      }

      setSuccessMsg(`Campaign launched for ${launchedLabels.join(" + ")}!`);
      await Promise.all([loadMyAds(), refreshCampaigns()]);
      setActiveTab("campaigns");
      toast({ title: "Ad Campaign Launched!", description: "Your campaign is now active." });
    } catch (err: any) {
      if (uploadedImageId) {
        await storage.deleteFile(BUCKET.POST_MEDIA, uploadedImageId).catch(() => {});
      }
      if (uploadedVideoId) {
        await storage.deleteFile(BUCKET.POST_MEDIA, uploadedVideoId).catch(() => {});
      }
      setError(err?.message || "Failed to submit ad. Please try again.");
      triggerHaptic(50);
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      setUploadStep("idle");
    }
  };

  const handleTogglePause = async (
    adId: string,
    kind: "network" | "feed",
    currentlyActive: boolean
  ) => {
    setManagingId(adId);
    triggerHaptic(12);
    try {
      const action = currentlyActive ? "pause" : "resume";
      const res = await authFetch("/api/ads/manage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adId, kind, action }),
      });
      const data = await safeJson<any>(res, {});
      if (!res.ok) throw new Error(data.error || "Update failed");
      toast({ title: action === "pause" ? "Ad paused" : "Ad resumed" });
      await Promise.all([loadMyAds(), refreshCampaigns()]);
    } catch (err: any) {
      toast({ variant: "destructive", title: err?.message || "Failed to update ad" });
    } finally {
      setManagingId(null);
    }
  };

  const handleDeleteAd = async (adId: string, kind: "network" | "feed") => {
    setManagingId(adId);
    triggerHaptic(20);
    try {
      const res = await authFetch("/api/ads/manage", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adId, kind }),
      });
      const data = await safeJson<any>(res, {});
      if (!res.ok) throw new Error(data.error || "Delete failed");
      if (kind === "network") {
        setNetworkAds((prev) => prev.filter((a) => a.$id !== adId));
      } else {
        setFeedAds((prev) => prev.filter((a) => a.$id !== adId));
      }
      toast({ title: "Ad deleted." });
    } catch (err: any) {
      toast({ variant: "destructive", title: err?.message || "Failed to remove ad." });
    } finally {
      setManagingId(null);
    }
  };

  const daysRemaining = (exp: string) => {
    const diff = new Date(exp).getTime() - Date.now();
    return Math.max(0, Math.ceil(diff / 86400000));
  };

  const uploadStepLabel: Record<string, string> = {
    uploading: "Uploading media...",
    verifying: "Verifying balance & creating campaign...",
    creating: "Finalizing campaign...",
    idle: "",
  };

  const totalNetViews = networkAds.reduce((s, a) => s + (a.views || 0), 0);
  const totalNetClicks = networkAds.reduce((s, a) => s + (a.clicks || 0), 0);
  const totalNetSpend = networkAds.reduce((s, a) => s + (a.credits_spent || 0), 0);

  const totalFeedImpressions = feedAds.reduce((s, a) => s + (a.impressions || 0), 0);
  const totalFeedClicks = feedAds.reduce((s, a) => s + (a.clicks || 0), 0);
  const totalFeedSpend = feedAds.reduce(
    (s, a) => s + (a.credits_spent || a.diamonds_spent || a.budget || 0),
    0
  );

  const combinedViews = totalNetViews + totalFeedImpressions;
  const combinedClicks = totalNetClicks + totalFeedClicks;
  const combinedSpend = totalNetSpend + totalFeedSpend;
  const overallCtr = combinedViews > 0 ? ((combinedClicks / combinedViews) * 100).toFixed(1) : "0.0";
  const totalCampaignCount = networkAds.length + feedAds.length;

  const TABS: { id: Tab; label: string }[] = [
    { id: "create", label: "Create Ad" },
    { id: "campaigns", label: `My Ads${totalCampaignCount > 0 ? ` (${totalCampaignCount})` : ""}` },
    { id: "analytics", label: "Analytics" },
    { id: "api", label: "API Docs" },
  ];

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Sticky header */}
      <div className="sticky top-0 z-20 bg-white/95 dark:bg-background/95 backdrop-blur-md border-b border-primary/10 shadow-sm">
        <div className="px-4 py-3 flex items-center gap-3">
          <Link
            href="/"
            className="h-9 w-9 rounded-xl bg-secondary/40 flex items-center justify-center text-muted-foreground hover:bg-primary/10 hover:text-primary transition-all shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="font-black italic uppercase tracking-tighter text-base leading-none truncate">
              ViMore Ads Network
            </h1>
            <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest mt-0.5">
              Feed Ads (75 C/d) · Push &amp; Partner Pop-up API (50 C/d) · 1 Credit = $0.01
            </p>
          </div>
          <Link
            href="/currency"
            className="flex items-center gap-1.5 shrink-0 bg-secondary/40 hover:bg-secondary/70 px-3 py-1.5 rounded-xl transition-colors"
          >
            <Gem className="h-3.5 w-3.5 text-cyan-500" />
            <span className="font-black text-sm tabular-nums">{displayBalance.toLocaleString()}</span>
            <span className="text-[9px] text-muted-foreground font-black">Credits</span>
          </Link>
        </div>

        {/* Tabs */}
        <div className="flex border-t border-primary/5">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex-1 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all border-b-2",
                activeTab === tab.id
                  ? "border-primary text-primary bg-primary/5"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 pt-5">
        {/* ── CREATE TAB ── */}
        {activeTab === "create" && (
          <div className="space-y-5">
            {/* Policy notice */}
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-2xl p-4 flex gap-3">
              <Shield className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-black text-amber-800 dark:text-amber-300 uppercase tracking-tight">
                  ViMore Ads Network Policy
                </p>
                <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed mt-1">
                  Fullscreen Pop-up Ads run exclusively via API on partner apps and never appear inside ViMore.
                  In-App Push Ads run smoothly inside ViMore (every 30 minutes) and partner apps.
                  All ads must be honest and legal.
                </p>
              </div>
            </div>

            {/* Success */}
            {successMsg && (
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 rounded-2xl p-4 flex gap-3 animate-in zoom-in-95 duration-300">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-black text-emerald-800 dark:text-emerald-300 uppercase tracking-tight">
                    Campaign Live!
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-0.5 leading-relaxed">
                    {successMsg}
                  </p>
                </div>
                <button
                  onClick={() => setSuccessMsg(null)}
                  className="text-emerald-500 hover:text-emerald-700 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* ── AD TYPE MULTI-SELECT ── */}
            <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] p-5 sm:p-6 shadow-sm space-y-3">
              <div>
                <h2 className="font-black italic uppercase tracking-tighter text-base">
                  1. Choose Ad Format(s)
                </h2>
                <p className="text-[10px] text-muted-foreground font-bold mt-0.5">
                  Buy 1, multiple, or all ad formats together. Each type charges per day from your Credit balance.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ALL_AD_TYPE_CHOICES.map(({ id, title, subtitle, icon: Icon }) => {
                  const selected = selectedAdTypes.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleAdType(id)}
                      className={cn(
                        "flex items-start gap-3 p-3.5 rounded-2xl border-2 transition-all text-left active:scale-[0.98]",
                        selected
                          ? "border-primary bg-primary/5"
                          : "border-border bg-secondary/10 hover:border-primary/30"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-5 w-5 mt-0.5 shrink-0",
                          selected ? "text-primary" : "text-muted-foreground"
                        )}
                      />
                      <div className="flex-1 min-w-0">
                        <p
                          className={cn(
                            "text-xs font-black tracking-tight",
                            selected ? "text-primary" : "text-foreground"
                          )}
                        >
                          {title}
                        </p>
                        <p className="text-[10px] text-muted-foreground font-semibold mt-0.5 leading-snug">
                          {subtitle}
                        </p>
                      </div>
                      <div
                        className={cn(
                          "h-5 w-5 rounded-md border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors",
                          selected
                            ? "bg-primary border-primary text-white"
                            : "border-muted-foreground/30"
                        )}
                      >
                        {selected && <Check className="h-3 w-3" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ── PUSH & POP-UP BUILDER SECTION ── */}
            {hasNetworkSelected && (
              <div className="space-y-5">
                <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] overflow-hidden shadow-sm">
                  <div className="bg-primary/5 border-b border-primary/10 px-6 py-4">
                    <h2 className="font-black italic uppercase tracking-tighter text-base">
                      Push &amp; Pop-up Ad Details
                    </h2>
                    <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest mt-0.5">
                      50 Credits/day per format ({formatCreditsUsd(50)}/day) · {selectedNetworkTypes.length} format{selectedNetworkTypes.length > 1 ? "s" : ""} selected
                    </p>
                  </div>

                  <div className="p-5 sm:p-6 space-y-5">
                    {/* Title */}
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Ad Title (Max 60 chars)
                      </label>
                      <Input
                        placeholder="e.g. New Shop in Red Light - 50% Off!"
                        value={netTitle}
                        onChange={(e) => setNetTitle(e.target.value)}
                        maxLength={60}
                        className="h-12 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                      />
                      <p className="text-[9px] text-muted-foreground font-bold text-right">
                        {netTitle.length}/60
                      </p>
                    </div>

                    {/* Description */}
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Ad Description (Max 140 chars)
                      </label>
                      <Textarea
                        placeholder="Short, clear offer for customers..."
                        value={netDescription}
                        onChange={(e) => setNetDescription(e.target.value)}
                        maxLength={140}
                        rows={2}
                        className="rounded-2xl bg-secondary/20 border-none text-sm resize-none"
                      />
                      <p className="text-[9px] text-muted-foreground font-bold text-right">
                        {netDescription.length}/140
                      </p>
                    </div>

                    {/* Ad Image */}
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Ad Image (1080x1080 or 1080x1920) —{" "}
                        {isPopupRequiredImage ? "Required for Pop-up" : "Optional for Push"}
                      </label>
                      {!netImagePreviewUrl ? (
                        <button
                          type="button"
                          onClick={() => netImageInputRef.current?.click()}
                          className="w-full h-32 rounded-2xl border-2 border-dashed border-primary/25 hover:border-primary/60 bg-secondary/10 hover:bg-primary/5 transition-all flex flex-col items-center justify-center gap-1.5"
                        >
                          <ImageIcon className="h-6 w-6 text-primary" />
                          <p className="text-xs font-black uppercase tracking-tight">
                            Tap to upload ad image
                          </p>
                          <p className="text-[9px] text-muted-foreground font-bold">
                            Square 1080x1080 or Vertical 1080x1920
                          </p>
                        </button>
                      ) : (
                        <div className="relative rounded-2xl overflow-hidden border border-primary/15 bg-secondary/20 max-h-60 flex items-center justify-center">
                          <img
                            src={netImagePreviewUrl}
                            alt="Ad creative preview"
                            className="max-h-60 w-auto object-contain"
                          />
                          <button
                            type="button"
                            onClick={removeNetImage}
                            className="absolute top-2.5 right-2.5 h-7 w-7 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-destructive"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                      <input
                        ref={netImageInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleNetImageSelect}
                      />
                    </div>

                    {/* Destination & Button Text */}
                    <div className="space-y-2.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Destination When Tapped
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {(
                          [
                            { id: "whatsapp", label: "WhatsApp Number" },
                            { id: "url", label: "Website URL" },
                            { id: "vimore_post", label: "ViMore Post" },
                            { id: "vimore_profile", label: "ViMore Profile" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setNetDestType(opt.id);
                              setNetDestValue("");
                            }}
                            className={cn(
                              "px-3 py-2.5 rounded-xl border-2 text-[10px] font-black uppercase tracking-tight transition-all",
                              netDestType === opt.id
                                ? "border-primary bg-primary/5 text-primary"
                                : "border-border bg-secondary/10 text-muted-foreground hover:border-primary/30"
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <Input
                        placeholder={
                          netDestType === "whatsapp"
                            ? "+231 88 xxx xxxx"
                            : netDestType === "url"
                            ? "https://yourbusiness.com"
                            : netDestType === "vimore_post"
                            ? "Post ID or https://vimore.cfd/post/..."
                            : "@username or https://vimore.cfd/profile/..."
                        }
                        value={netDestValue}
                        onChange={(e) => setNetDestValue(e.target.value)}
                        className="h-12 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                      />
                    </div>

                    {/* Button Text */}
                    <div className="space-y-2">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Button Text
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {AD_BUTTON_TEXT_OPTIONS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setNetButtonText(preset)}
                            className={cn(
                              "px-3 py-1.5 rounded-xl text-[10px] font-black uppercase border transition-all",
                              netButtonText === preset
                                ? "bg-primary text-white border-primary"
                                : "bg-secondary/20 text-muted-foreground border-border hover:border-primary/40"
                            )}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <Input
                        value={netButtonText}
                        onChange={(e) => setNetButtonText(e.target.value)}
                        maxLength={24}
                        placeholder="Custom button label"
                        className="h-11 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                      />
                    </div>

                    {/* Target Apps + Schedule (for Other Apps API types) */}
                    {hasOtherAppNetworkSelected && (
                      <div className="space-y-4 rounded-2xl bg-secondary/15 border border-primary/10 p-4">
                        <div className="space-y-2">
                          <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                            Target Apps (Other Apps API)
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {OTHER_APP_TARGETS.map((app) => {
                              const active = netTargetApps.includes(app);
                              return (
                                <button
                                  key={app}
                                  type="button"
                                  onClick={() => toggleTargetApp(app)}
                                  className={cn(
                                    "px-3 py-1.5 rounded-xl text-[10px] font-black uppercase border transition-all",
                                    active
                                      ? "bg-primary text-white border-primary"
                                      : "bg-white dark:bg-card text-muted-foreground border-border hover:border-primary/40"
                                  )}
                                >
                                  {app}
                                </button>
                              );
                            })}
                            {netTargetApps
                              .filter(
                                (a) => !(OTHER_APP_TARGETS as readonly string[]).includes(a)
                              )
                              .map((customApp) => (
                                <button
                                  key={customApp}
                                  type="button"
                                  onClick={() => toggleTargetApp(customApp)}
                                  className="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase border bg-primary text-white border-primary flex items-center gap-1"
                                >
                                  {customApp}
                                  <X className="h-3 w-3" />
                                </button>
                              ))}
                          </div>
                          <div className="flex gap-2">
                            <Input
                              placeholder="Custom App Name (e.g. ShopLR)"
                              value={customAppInput}
                              onChange={(e) => setCustomAppInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleAddCustomApp();
                                }
                              }}
                              className="h-10 rounded-xl bg-white dark:bg-card border border-border text-xs font-bold"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              onClick={handleAddCustomApp}
                              className="h-10 rounded-xl px-3 text-xs font-black gap-1"
                            >
                              <Plus className="h-3.5 w-3.5" /> Add
                            </Button>
                          </div>
                        </div>

                        {/* Schedule controls for Other Apps */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                              When to Show
                            </label>
                            <select
                              value={netWhenToShow}
                              onChange={(e) =>
                                setNetWhenToShow(e.target.value as WhenToShowOption)
                              }
                              className="w-full h-11 rounded-xl bg-white dark:bg-card border border-border px-3 text-xs font-bold"
                            >
                              {WHEN_TO_SHOW_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            {netWhenToShow !== "on_app_open" && (
                              <Input
                                placeholder={
                                  netWhenToShow === "after_minutes"
                                    ? "Minutes (e.g. 5)"
                                    : netWhenToShow === "after_action"
                                    ? "Action (e.g. song_play)"
                                    : netWhenToShow === "custom_time"
                                    ? "Time HH:MM (e.g. 18:30)"
                                    : "Hours (e.g. 4)"
                                }
                                value={netWhenToShowValue}
                                onChange={(e) => setNetWhenToShowValue(e.target.value)}
                                className="h-10 rounded-xl bg-white dark:bg-card border border-border text-xs font-bold"
                              />
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                              Frequency
                            </label>
                            <select
                              value={netFrequency}
                              onChange={(e) =>
                                setNetFrequency(e.target.value as FrequencyOption)
                              }
                              className="w-full h-11 rounded-xl bg-white dark:bg-card border border-border px-3 text-xs font-bold"
                            >
                              {FREQUENCY_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            {netFrequency === "custom" && (
                              <Input
                                placeholder="e.g. 2 per day"
                                value={netFrequencyValue}
                                onChange={(e) => setNetFrequencyValue(e.target.value)}
                                className="h-10 rounded-xl bg-white dark:bg-card border border-border text-xs font-bold"
                              />
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                              Delay Before Showing
                            </label>
                            <div className="grid grid-cols-4 gap-1.5">
                              {DELAY_SECONDS_OPTIONS.map((sec) => (
                                <button
                                  key={sec}
                                  type="button"
                                  onClick={() => setNetShowAfterSec(sec)}
                                  className={cn(
                                    "py-2 rounded-xl text-[10px] font-black border transition-all",
                                    netShowAfterSec === sec
                                      ? "bg-primary text-white border-primary"
                                      : "bg-white dark:bg-card text-muted-foreground border-border"
                                  )}
                                >
                                  {sec}s
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                              Close Button
                            </label>
                            <div className="h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 px-3 flex items-center text-[11px] font-black text-emerald-700 dark:text-emerald-400">
                              Show X after 5 sec — REQUIRED
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Duration 1 - 30 days */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                          Push / Pop-up Duration
                        </label>
                        <span className="text-[9px] text-muted-foreground font-black">
                          Min {NETWORK_AD_MIN_DAYS} · Max {NETWORK_AD_MAX_DAYS} days
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setNetDays((d) => Math.max(NETWORK_AD_MIN_DAYS, d - 1))}
                          className="h-12 w-12 rounded-2xl bg-secondary/40 flex items-center justify-center text-xl font-black text-muted-foreground hover:bg-primary/10 hover:text-primary transition-all shrink-0"
                        >
                          −
                        </button>
                        <div className="flex-1 h-12 rounded-2xl bg-secondary/20 flex items-center justify-center gap-1">
                          <span className="text-2xl font-black tabular-nums">{netDays}</span>
                          <span className="text-sm text-muted-foreground font-bold">
                            day{netDays > 1 ? "s" : ""}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setNetDays((d) => Math.min(NETWORK_AD_MAX_DAYS, d + 1))}
                          className="h-12 w-12 rounded-2xl bg-secondary/40 flex items-center justify-center text-xl font-black text-muted-foreground hover:bg-primary/10 hover:text-primary transition-all shrink-0"
                        >
                          +
                        </button>
                      </div>
                      <div className="flex items-center justify-between px-1 text-[9px] text-muted-foreground font-bold">
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          Start: {format(new Date(), "MMM d, yyyy")} → End:{" "}
                          {format(netExpiresAt, "MMM d, yyyy")}
                        </span>
                        <span>
                          {networkTotalCost} Credits ({formatCreditsUsd(networkTotalCost)})
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Phone Preview */}
                <NetworkAdLivePhonePreview
                  selectedTypes={selectedNetworkTypes}
                  title={netTitle}
                  description={netDescription}
                  imageUrl={netImagePreviewUrl}
                  buttonText={netButtonText}
                  targetApps={netTargetApps}
                  showAfterSec={netShowAfterSec}
                />
              </div>
            )}

            {/* ── EXISTING FEED AD SECTION (PRESERVED INTACT) ── */}
            {hasFeedSelected && (
              <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] overflow-hidden shadow-sm">
                <div className="bg-primary/5 border-b border-primary/10 px-6 py-4">
                  <h2 className="font-black italic uppercase tracking-tighter text-base">
                    Feed Video Ad Campaign
                  </h2>
                  <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest mt-0.5">
                    {FEED_CREDITS_PER_DAY} Credits/day covers all 4 positions · Min {FEED_MIN_DAYS} days · Video only · Max {MAX_VIDEO_SECONDS}s
                  </p>
                </div>

                <div className="p-5 sm:p-6 space-y-5">
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Business / Brand Name
                    </label>
                    <Input
                      placeholder="e.g. Amos Clothing Store"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="h-12 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                      maxLength={60}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Ad Description / Details
                    </label>
                    <Textarea
                      placeholder="Describe your product or service..."
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      className="rounded-2xl bg-secondary/20 border-none text-sm resize-none"
                      rows={3}
                      maxLength={300}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Contact / Redirect Type
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: "url" as ContactType, label: "Website URL", icon: LinkIcon },
                          { id: "whatsapp" as ContactType, label: "WhatsApp", icon: MessageCircle },
                          { id: "call" as ContactType, label: "Direct Call", icon: Phone },
                        ] as const
                      ).map(({ id, label, icon: Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setContactType(id);
                            setContactValue("");
                            setActionLabel("");
                          }}
                          className={cn(
                            "flex flex-col items-center gap-1.5 p-3 rounded-2xl border-2 transition-all text-center active:scale-95",
                            contactType === id
                              ? "border-primary bg-primary/5 text-primary"
                              : "border-border bg-secondary/10 text-muted-foreground hover:border-primary/30"
                          )}
                        >
                          <Icon className="h-4 w-4" />
                          <span className="text-[9px] font-black uppercase tracking-widest leading-tight">
                            {label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      {contactType === "url"
                        ? "Website URL"
                        : contactType === "whatsapp"
                        ? "WhatsApp Number"
                        : "Phone Number"}
                    </label>
                    <Input
                      placeholder={
                        contactType === "url" ? "https://yourbusiness.com" : "+231 xxx xxx xxxx"
                      }
                      value={contactValue}
                      onChange={(e) => setContactValue(e.target.value)}
                      type={contactType === "url" ? "url" : "tel"}
                      className="h-12 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Action Button Label
                    </label>
                    <Input
                      placeholder={
                        contactType === "url"
                          ? "Visit Website"
                          : contactType === "whatsapp"
                          ? "Chat on WhatsApp"
                          : "Call Now"
                      }
                      value={actionLabel}
                      onChange={(e) => setActionLabel(e.target.value)}
                      className="h-12 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                      maxLength={30}
                    />
                  </div>

                  {/* Placements */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Where Should Your Feed Ad Appear? ({placements.length}/4 Selected)
                      </label>
                      <button
                        type="button"
                        onClick={toggleAllPlacements}
                        className="text-[9px] font-black uppercase tracking-widest text-primary hover:underline"
                      >
                        {allPlacementsSelected ? "Feed Only" : "Select All 4"}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(
                        [
                          { id: "feed" as AdPlacement, icon: LayoutList },
                          { id: "reel" as AdPlacement, icon: Film },
                          { id: "story" as AdPlacement, icon: Clapperboard },
                          { id: "download" as AdPlacement, icon: Download },
                        ] as const
                      ).map(({ id, icon: Icon }) => {
                        const meta = AD_PLACEMENT_META[id];
                        const selected = placements.includes(id);
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => togglePlacement(id)}
                            className={cn(
                              "flex items-start gap-3 p-3.5 rounded-2xl border-2 transition-all text-left active:scale-[0.98]",
                              selected
                                ? "border-primary bg-primary/5"
                                : "border-border bg-secondary/10 hover:border-primary/30"
                            )}
                          >
                            <Icon
                              className={cn(
                                "h-5 w-5 mt-0.5 shrink-0",
                                selected ? "text-primary" : "text-muted-foreground"
                              )}
                            />
                            <div className="flex-1 min-w-0">
                              <p
                                className={cn(
                                  "text-xs font-black uppercase tracking-tight",
                                  selected ? "text-primary" : "text-foreground"
                                )}
                              >
                                {meta.label}
                              </p>
                              <p className="text-[10px] text-muted-foreground font-semibold mt-0.5 leading-snug">
                                {meta.description}
                              </p>
                            </div>
                            <div
                              className={cn(
                                "h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors",
                                selected
                                  ? "bg-primary border-primary text-white"
                                  : "border-muted-foreground/30"
                              )}
                            >
                              {selected && <Check className="h-3 w-3" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Feed Days */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Feed Ad Duration
                      </label>
                      <span className="text-[9px] text-muted-foreground font-black">
                        Min {FEED_MIN_DAYS} · Max 90 days
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setFeedDays((d) => Math.max(FEED_MIN_DAYS, d - 1))}
                        className="h-12 w-12 rounded-2xl bg-secondary/40 flex items-center justify-center text-xl font-black text-muted-foreground hover:bg-primary/10 hover:text-primary transition-all shrink-0"
                      >
                        −
                      </button>
                      <div className="flex-1 h-12 rounded-2xl bg-secondary/20 flex items-center justify-center gap-1">
                        <span className="text-2xl font-black tabular-nums">{feedDays}</span>
                        <span className="text-sm text-muted-foreground font-bold">days</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFeedDays((d) => Math.min(90, d + 1))}
                        className="h-12 w-12 rounded-2xl bg-secondary/40 flex items-center justify-center text-xl font-black text-muted-foreground hover:bg-primary/10 hover:text-primary transition-all shrink-0"
                      >
                        +
                      </button>
                    </div>
                    <div className="flex items-center justify-between px-1 text-[9px] text-muted-foreground font-bold">
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {format(new Date(), "MMM d")} → {format(feedExpiresAt, "MMM d, yyyy")}
                      </span>
                      <span>
                        {feedTotalCost} Credits ({formatCreditsUsd(feedTotalCost)})
                      </span>
                    </div>
                  </div>

                  {/* Feed Video Upload */}
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Ad Video (Max {MAX_VIDEO_SECONDS}s)
                    </label>
                    {!videoFile ? (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full h-36 rounded-2xl border-2 border-dashed border-primary/25 hover:border-primary/60 bg-secondary/10 hover:bg-primary/5 transition-all flex flex-col items-center justify-center gap-2 group active:scale-[0.98]"
                      >
                        <div className="h-12 w-12 rounded-2xl bg-primary/10 group-hover:bg-primary/20 flex items-center justify-center text-primary transition-all">
                          <Upload className="h-6 w-6" />
                        </div>
                        <div className="text-center">
                          <p className="text-xs font-black uppercase tracking-tight">
                            Tap to upload video
                          </p>
                          <p className="text-[9px] text-muted-foreground font-bold mt-0.5">
                            MP4, MOV, WebM · Max {MAX_VIDEO_SECONDS} seconds
                          </p>
                        </div>
                      </button>
                    ) : (
                      <div className="relative rounded-2xl overflow-hidden bg-black aspect-video">
                        <video
                          ref={videoPreviewRef}
                          src={videoPreviewUrl!}
                          className="w-full h-full object-cover"
                          playsInline
                          onEnded={() => setIsVideoPlaying(false)}
                        />
                        <div className="absolute inset-0 flex items-center justify-center">
                          <button
                            type="button"
                            onClick={toggleVideoPlay}
                            className="h-14 w-14 rounded-full bg-black/40 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/60 transition-all active:scale-90"
                          >
                            {isVideoPlaying ? (
                              <Pause className="h-6 w-6 fill-current" />
                            ) : (
                              <Play className="h-6 w-6 fill-current ml-0.5" />
                            )}
                          </button>
                        </div>
                        <div className="absolute top-3 right-3 flex gap-2">
                          <div className="bg-black/60 backdrop-blur-sm text-white text-[9px] font-black px-2 py-1 rounded-full">
                            {videoDuration}s
                          </div>
                          <button
                            type="button"
                            onClick={removeVideo}
                            className="h-6 w-6 rounded-full bg-black/60 backdrop-blur-sm flex items-center justify-center text-white hover:bg-destructive/80 transition-all"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="video/*"
                      className="hidden"
                      onChange={handleVideoSelect}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ── CHECKOUT SUMMARY & LAUNCH ── */}
            <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] p-5 sm:p-6 shadow-sm space-y-4">
              <div className="rounded-2xl p-4 space-y-2.5 border bg-cyan-50/50 dark:bg-cyan-950/20 border-cyan-200 dark:border-cyan-800/40">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Gem className="h-4 w-4 text-cyan-500" />
                    <span className="text-xs font-black uppercase tracking-tight">
                      Total Campaign Cost
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-xl font-black tabular-nums text-cyan-600 dark:text-cyan-400">
                      {combinedTotalCost} Credits
                    </span>
                    <p className="text-[10px] font-bold text-muted-foreground">
                      {formatCreditsUsd(combinedTotalCost)} USD
                    </p>
                  </div>
                </div>

                <div className="space-y-1 text-[10px] font-bold text-muted-foreground border-t border-cyan-200/60 dark:border-cyan-800/30 pt-2">
                  {selectedNetworkTypes.map((type) => (
                    <div key={type} className="flex justify-between">
                      <span>{AD_TYPE_META[type].label}</span>
                      <span className="text-foreground">
                        50 Credits × {netDays}d = {50 * netDays} Credits
                      </span>
                    </div>
                  ))}
                  {hasFeedSelected && (
                    <div className="flex justify-between">
                      <span>Feed Ad ({formatPlacementLabels(placements)})</span>
                      <span className="text-foreground">
                        {FEED_CREDITS_PER_DAY} Credits × {feedDays}d = {feedTotalCost} Credits
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1 border-t border-cyan-200/40">
                    <span>Your Credit Balance</span>
                    <span
                      className={cn(
                        "font-black",
                        displayBalance < combinedTotalCost
                          ? "text-destructive"
                          : "text-emerald-600 dark:text-emerald-400"
                      )}
                    >
                      {displayBalance.toLocaleString()} Credits ({formatCreditsUsd(displayBalance)})
                    </span>
                  </div>
                </div>
              </div>

              {displayBalance < combinedTotalCost && (
                <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/40 rounded-2xl p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
                    <div>
                      <p className="text-xs font-black text-destructive uppercase">
                        Insufficient Credits - Go to Credit Hub
                      </p>
                      <p className="text-[11px] text-red-700 dark:text-red-400">
                        You need {(combinedTotalCost - displayBalance).toLocaleString()} more Credits to launch this campaign.
                      </p>
                    </div>
                  </div>
                  <Link
                    href="/currency"
                    className="shrink-0 bg-primary text-white px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-wide"
                  >
                    Credit Hub
                  </Link>
                </div>
              )}

              {error && (
                <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/40 rounded-2xl p-4 flex gap-3">
                  <AlertTriangle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-black text-destructive uppercase tracking-tight">
                      {isInsufficient ? "Insufficient Credits - Go to Credit Hub" : "Error"}
                    </p>
                    <p className="text-xs text-red-700 dark:text-red-400 mt-0.5 leading-relaxed break-words">
                      {error}
                    </p>
                    {isInsufficient && (
                      <Link
                        href="/currency"
                        className="inline-flex items-center gap-1 mt-2 text-[10px] font-black text-primary underline"
                      >
                        Go to Credit Hub <LinkIcon className="h-3 w-3" />
                      </Link>
                    )}
                  </div>
                  <button
                    onClick={() => {
                      setError(null);
                      setIsInsufficient(false);
                    }}
                    className="text-red-400 hover:text-red-600 shrink-0 self-start"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {isUploading && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      {uploadStepLabel[uploadStep] || "Processing..."}
                    </span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-2 bg-secondary rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <Button
                onClick={handleSubmit}
                disabled={isUploading}
                className="w-full h-14 rounded-2xl bg-primary text-white font-black italic uppercase tracking-widest text-sm gap-2 shadow-xl shadow-primary/20 hover:bg-primary/90 transition-all active:scale-[0.98] disabled:opacity-60"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    {uploadStepLabel[uploadStep] || "Processing..."}
                  </>
                ) : (
                  <>
                    <Zap className="h-5 w-5" />
                    Launch Ad — {combinedTotalCost} Credits ({formatCreditsUsd(combinedTotalCost)})
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* ── MY ADS TAB ── */}
        {activeTab === "campaigns" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-black italic uppercase tracking-tighter text-base">
                My Ads
              </h2>
              <button
                onClick={loadMyAds}
                className="inline-flex items-center gap-1 text-[10px] font-black text-primary uppercase tracking-widest hover:underline"
              >
                <RefreshCw className="h-3 w-3" /> Refresh
              </button>
            </div>

            {isLoadingAds ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : networkAds.length === 0 && feedAds.length === 0 ? (
              <div className="bg-white dark:bg-card border border-primary/10 rounded-2xl p-10 text-center space-y-3">
                <Video className="h-10 w-10 text-muted-foreground mx-auto opacity-25" />
                <p className="text-sm font-black uppercase tracking-tight text-muted-foreground">
                  No Campaigns Yet
                </p>
                <button
                  onClick={() => setActiveTab("create")}
                  className="mt-2 text-[10px] font-black text-primary uppercase tracking-widest underline underline-offset-2"
                >
                  Create your first ad →
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Network Push & Pop-up Ads */}
                {networkAds.map((ad) => {
                  const typeMeta = AD_TYPE_META[ad.ad_type as NetworkAdType];
                  const isBusy = managingId === ad.$id;
                  const appNames = Array.from(
                    new Set([
                      ...Object.keys(ad.views_by_app || {}),
                      ...Object.keys(ad.clicks_by_app || {}),
                    ])
                  );
                  return (
                    <div
                      key={ad.$id}
                      className="bg-white dark:bg-card border border-primary/10 rounded-2xl overflow-hidden shadow-sm"
                    >
                      <div className="flex items-start gap-3 p-4 border-b border-primary/5">
                        {ad.image_url ? (
                          <img
                            src={ad.image_url}
                            alt={ad.title}
                            className="h-12 w-12 rounded-xl object-cover shrink-0 border border-primary/10"
                          />
                        ) : (
                          <div className="h-12 w-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                            {ad.ad_type === "popup_api" ? (
                              <Maximize2 className="h-5 w-5" />
                            ) : (
                              <Bell className="h-5 w-5" />
                            )}
                          </div>
                        )}

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-black text-sm truncate">{ad.title}</p>
                            <Badge
                              className={cn(
                                "text-[8px] font-black px-2 py-0 h-4 rounded-full uppercase border",
                                ad.status === "Active"
                                  ? "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400"
                                  : ad.status === "Paused"
                                  ? "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400"
                                  : "bg-secondary text-muted-foreground border-border"
                              )}
                            >
                              {ad.status}
                            </Badge>
                          </div>
                          <p className="text-[10px] font-bold text-muted-foreground mt-0.5">
                            {typeMeta?.shortLabel || ad.ad_type} · Apps: {ad.target_apps} ·{" "}
                            {ad.days_left}d left
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {ad.status !== "Expired" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isBusy}
                              onClick={() =>
                                handleTogglePause(ad.$id, "network", ad.status === "Active")
                              }
                              className="h-8 px-2.5 rounded-xl text-[10px] font-black uppercase"
                            >
                              {ad.status === "Active" ? "Pause" : "Resume"}
                            </Button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteAd(ad.$id, "network")}
                            className="h-8 w-8 rounded-xl bg-secondary/40 flex items-center justify-center text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-all"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="p-4 space-y-2.5">
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {ad.description}
                        </p>
                        <div className="grid grid-cols-4 gap-2 text-center bg-secondary/20 rounded-xl p-2.5">
                          <div>
                            <p className="text-xs font-black tabular-nums">
                              {(ad.views || 0).toLocaleString()}
                            </p>
                            <p className="text-[8px] font-black uppercase text-muted-foreground">
                              Views
                            </p>
                          </div>
                          <div>
                            <p className="text-xs font-black tabular-nums">
                              {(ad.clicks || 0).toLocaleString()}
                            </p>
                            <p className="text-[8px] font-black uppercase text-muted-foreground">
                              Clicks
                            </p>
                          </div>
                          <div>
                            <p className="text-xs font-black tabular-nums">{ad.ctr ?? 0}%</p>
                            <p className="text-[8px] font-black uppercase text-muted-foreground">
                              CTR
                            </p>
                          </div>
                          <div>
                            <p className="text-xs font-black tabular-nums">{ad.days_left}d</p>
                            <p className="text-[8px] font-black uppercase text-muted-foreground">
                              Days Left
                            </p>
                          </div>
                        </div>

                        {appNames.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {appNames.map((app) => (
                              <span
                                key={app}
                                className="text-[9px] font-bold bg-primary/5 border border-primary/15 text-foreground px-2 py-0.5 rounded-lg"
                              >
                                {app}: {ad.views_by_app?.[app] || 0}v ·{" "}
                                {ad.clicks_by_app?.[app] || 0}c
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Existing Feed Ads */}
                {feedAds.map((ad) => {
                  const rem = daysRemaining(ad.expires_at);
                  const purchased = ad.days_purchased || 1;
                  const progressPct = Math.max(
                    0,
                    Math.min(100, ((purchased - rem) / purchased) * 100)
                  );
                  const isBusy = managingId === ad.$id;
                  const isExpired = rem === 0 && Date.parse(ad.expires_at) <= Date.now();
                  return (
                    <div
                      key={ad.$id}
                      className="bg-white dark:bg-card border border-primary/10 rounded-2xl overflow-hidden shadow-sm"
                    >
                      <div className="flex items-center gap-3 p-4 border-b border-primary/5">
                        <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary font-black text-base shrink-0 uppercase">
                          {ad.title?.[0] || "A"}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-black text-sm truncate">{ad.title}</p>
                            <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <Badge
                              className={cn(
                                "text-[7px] font-black px-1.5 py-0 h-3.5 rounded-full uppercase border",
                                isExpired
                                  ? "bg-secondary text-muted-foreground border-border"
                                  : ad.is_active
                                  ? "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400"
                                  : "bg-amber-100 text-amber-700 border-amber-200"
                              )}
                            >
                              {isExpired ? "Expired" : ad.is_active ? "Active" : "Paused"}
                            </Badge>
                            <span className="text-[9px] text-muted-foreground font-black uppercase tracking-widest">
                              Feed Ad ({formatPlacementLabels(ad.placements ?? ad.placement)})
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isExpired && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isBusy}
                              onClick={() =>
                                handleTogglePause(ad.$id, "feed", Boolean(ad.is_active))
                              }
                              className="h-8 px-2.5 rounded-xl text-[10px] font-black uppercase"
                            >
                              {ad.is_active ? "Pause" : "Resume"}
                            </Button>
                          )}
                          <button
                            disabled={isBusy}
                            onClick={() => handleDeleteAd(ad.$id, "feed")}
                            className="h-8 w-8 rounded-xl bg-secondary/40 flex items-center justify-center text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-all"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="p-4 space-y-3">
                        {ad.content && (
                          <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                            {ad.content}
                          </p>
                        )}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[9px] font-black text-muted-foreground">
                            <span>
                              {rem} day{rem !== 1 ? "s" : ""} left of {purchased}
                            </span>
                            <span>
                              {(ad.impressions || 0).toLocaleString()} views ·{" "}
                              {(ad.clicks || 0).toLocaleString()} clicks
                            </span>
                          </div>
                          <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary rounded-full transition-all"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── ANALYTICS TAB ── */}
        {activeTab === "analytics" && (
          <div className="space-y-5">
            {isLoadingAds ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : networkAds.length === 0 && feedAds.length === 0 ? (
              <div className="bg-white dark:bg-card border border-primary/10 rounded-2xl p-10 text-center space-y-3">
                <BarChart2 className="h-10 w-10 text-muted-foreground mx-auto opacity-25" />
                <p className="text-sm font-black uppercase tracking-tight text-muted-foreground">
                  No Analytics Yet
                </p>
                <p className="text-xs text-muted-foreground/60">
                  Launch a campaign to see live views, clicks, and per-app breakdowns.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    {
                      label: "Total Views",
                      value: combinedViews.toLocaleString(),
                      icon: Eye,
                      color: "text-blue-500",
                      bg: "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800/40",
                    },
                    {
                      label: "Total Clicks",
                      value: combinedClicks.toLocaleString(),
                      icon: MousePointerClick,
                      color: "text-emerald-500",
                      bg: "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/40",
                    },
                    {
                      label: "Avg CTR",
                      value: `${overallCtr}%`,
                      icon: TrendingUp,
                      color: "text-violet-500",
                      bg: "bg-violet-50 dark:bg-violet-950/30 border-violet-200 dark:border-violet-800/40",
                    },
                    {
                      label: "Credits Spent",
                      value: combinedSpend.toLocaleString(),
                      icon: Gem,
                      color: "text-cyan-500",
                      bg: "bg-cyan-50 dark:bg-cyan-950/30 border-cyan-200 dark:border-cyan-800/40",
                    },
                  ].map(({ label, value, icon: Icon, color, bg }) => (
                    <div key={label} className={cn("rounded-2xl p-4 border space-y-2", bg)}>
                      <Icon className={cn("h-4 w-4", color)} />
                      <p className="text-xl font-black tabular-nums">{value}</p>
                      <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest">
                        {label}
                      </p>
                    </div>
                  ))}
                </div>

                {networkAds.length > 0 && (
                  <div className="bg-white dark:bg-card border border-primary/10 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-primary/5 border-b border-primary/10 px-5 py-3 flex items-center justify-between">
                      <div>
                        <h3 className="font-black italic uppercase tracking-tighter text-sm">
                          Push &amp; Pop-up Per-App Breakdown
                        </h3>
                        <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest mt-0.5">
                          Deduplicated views (&gt;=3s) &amp; anti-bot verified clicks
                        </p>
                      </div>
                      <button
                        onClick={loadMyAds}
                        className="text-[9px] font-black text-primary uppercase tracking-widest hover:underline"
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="p-5 space-y-4">
                      {networkAds.map((ad) => {
                        const apps = Array.from(
                          new Set([
                            ...Object.keys(ad.views_by_app || {}),
                            ...Object.keys(ad.clicks_by_app || {}),
                          ])
                        );
                        return (
                          <div
                            key={ad.$id}
                            className="border-b border-primary/5 last:border-0 pb-4 last:pb-0 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="font-black text-xs">{ad.title}</p>
                                <p className="text-[9px] text-muted-foreground font-bold uppercase">
                                  {AD_TYPE_META[ad.ad_type as NetworkAdType]?.shortLabel} ·{" "}
                                  {ad.status} · {ad.days_left}d left
                                </p>
                              </div>
                              <p className="text-xs font-black tabular-nums">
                                {ad.ctr}% CTR ({ad.views}v / {ad.clicks}c)
                              </p>
                            </div>
                            {apps.length > 0 ? (
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {apps.map((app) => {
                                  const av = ad.views_by_app?.[app] || 0;
                                  const ac = ad.clicks_by_app?.[app] || 0;
                                  const actr = av > 0 ? ((ac / av) * 100).toFixed(1) : "0.0";
                                  return (
                                    <div
                                      key={app}
                                      className="rounded-xl bg-secondary/20 px-3 py-2 text-[10px]"
                                    >
                                      <p className="font-black">{app}</p>
                                      <p className="text-muted-foreground font-bold">
                                        {av} views · {ac} clicks ({actr}%)
                                      </p>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="text-[10px] text-muted-foreground">
                                No tracked app events recorded yet.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {feedAds.length > 0 && (
                  <div className="bg-white dark:bg-card border border-primary/10 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-primary/5 border-b border-primary/10 px-5 py-3">
                      <h3 className="font-black italic uppercase tracking-tighter text-sm">
                        Feed Video Campaigns
                      </h3>
                    </div>
                    <div className="p-5 space-y-4">
                      {feedAds.map((ad) => {
                        const imp = ad.impressions || 0;
                        const clk = ad.clicks || 0;
                        const ctr = imp > 0 ? ((clk / imp) * 100).toFixed(1) : "0.0";
                        return (
                          <div
                            key={ad.$id}
                            className="flex items-center justify-between border-b border-primary/5 last:border-0 pb-3 last:pb-0"
                          >
                            <div>
                              <p className="font-black text-xs">{ad.title}</p>
                              <p className="text-[9px] text-muted-foreground font-bold uppercase">
                                {formatPlacementLabels(ad.placements ?? ad.placement)} ·{" "}
                                {daysRemaining(ad.expires_at)}d left
                              </p>
                            </div>
                            <p className="text-xs font-black tabular-nums">
                              {ctr}% CTR ({imp}v / {clk}c)
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ── API DOCS TAB ── */}
        {activeTab === "api" && <DeveloperAdsApiCard />}
      </div>
    </div>
  );
}
