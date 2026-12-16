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
  formatPlacementLabels,
  serializePlacements,
} from "@/lib/ad-placement";
import {
  AD_BUTTON_TEXT_OPTIONS,
  AD_TYPE_META,
  ADS_BUNDLE_CREDITS_PER_DAY,
  DELAY_SECONDS_OPTIONS,
  FREQUENCY_OPTIONS,
  IN_APP_PUSH_CREDITS_PER_DAY,
  NETWORK_AD_MAX_DAYS,
  NETWORK_AD_MIN_DAYS,
  OTHER_APP_TARGETS,
  WHEN_TO_SHOW_OPTIONS,
  calculateBundleAndPushDailyCost,
  formatCreditsUsd,
  isAdMediaVideo,
  isLocalDeviceUri,
  isValidServerAdMediaUrl,
  type AdDestinationType,
  type FrequencyOption,
  type NetworkAdType,
  type WhenToShowOption,
} from "@/lib/ads-network-shared";
import {
  DeveloperAdsApiCard,
  NetworkAdLivePhonePreview,
} from "@/components/ad/ads-network-builder";
import {
  cacheAndPrepareAdMedia,
  clearAdDraft,
  ensureReadableAdFile,
  loadAdDraft,
  loadCachedAdFile,
  removeCachedAdFile,
  saveAdDraft,
  verifyAdMediaUrlLoads,
} from "@/lib/ad-media-cache";
import {
  handlePlainTextPaste,
  isValidAdWebsiteUrl,
  sanitizeAdUrlInput,
  stripAdsFormatting,
} from "@/lib/ad-text-sanitize";

const MAX_VIDEO_SECONDS = 45;
const DEFAULT_CAMPAIGN_DAYS = 5;
const MAX_BUNDLE_DESC_CHARS = 300;
const MAX_PUSH_TITLE_CHARS = 60;
const MAX_PUSH_DESC_CHARS = 120;

type ContactType = "url" | "whatsapp" | "call";
type Tab = "create" | "campaigns" | "analytics" | "api";

async function extractVideoPosterFile(videoFile: File): Promise<File | null> {
  if (typeof window === "undefined") return null;
  const objUrl = URL.createObjectURL(videoFile);
  try {
    const vid = document.createElement("video");
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = "auto";
    vid.src = objUrl;

    const loaded = await new Promise<boolean>((resolve) => {
      const done = (ok: boolean) => {
        vid.onloadeddata = null;
        vid.onerror = null;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), 4000);
      vid.onloadeddata = () => done(true);
      vid.onerror = () => done(false);
    });
    if (!loaded || !vid.videoWidth || !vid.videoHeight) return null;

    const targetTime =
      Number.isFinite(vid.duration) && vid.duration > 0.6 ? 0.5 : 0;
    if (targetTime > 0) {
      await new Promise<void>((resolve) => {
        const done = () => {
          vid.onseeked = null;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(done, 1500);
        vid.onseeked = done;
        try {
          vid.currentTime = targetTime;
        } catch {
          done();
        }
      });
    }

    const canvas = document.createElement("canvas");
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.86)
    );
    if (!blob) return null;
    return new File([blob], "ad-poster.jpg", {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export default function AdvertisePage() {
  const { currentUser, triggerHaptic, refreshCampaigns } = usePosts();
  const { toast } = useToast();
  const router = useRouter();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const netImageInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<Tab>("create");

  // 2 Options Only:
  // Option 1: ADS BUNDLE (Feed + Reel + Story + Download + Pop-up API) — 75 C/day (Default ON)
  // Option 2: IN-APP PUSH (ViMore + Other Apps) — 50 C/day (Default OFF)
  const [isBundleSelected, setIsBundleSelected] = useState<boolean>(true);
  const [isPushSelected, setIsPushSelected] = useState<boolean>(false);
  const [days, setDays] = useState<number>(DEFAULT_CAMPAIGN_DAYS);

  // In-App Push + Partner App Fields
  const [netTitle, setNetTitle] = useState("");
  const [netDescription, setNetDescription] = useState("");
  const [netImageFile, setNetImageFile] = useState<File | null>(null);
  const [netImagePreviewUrl, setNetImagePreviewUrl] = useState<string | null>(null);
  const [pushMediaCacheKey, setPushMediaCacheKey] = useState<string | null>(null);
  const [netMediaType, setNetMediaType] = useState<"image" | "video">("image");
  const [netMediaDuration, setNetMediaDuration] = useState(0);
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

  // Ads Bundle (Feed + Reel + Story + Download + Pop-up API) Media Fields
  const [businessName, setBusinessName] = useState("");
  const [details, setDetails] = useState("");
  const [contactType, setContactType] = useState<ContactType>("url");
  const [contactValue, setContactValue] = useState("");
  const [actionLabel, setActionLabel] = useState("");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [bundleMediaCacheKey, setBundleMediaCacheKey] = useState<string | null>(null);
  const [bundleMediaType, setBundleMediaType] = useState<"image" | "video">("video");
  const [videoDuration, setVideoDuration] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);

  const videoFileRef = useRef<File | null>(null);
  const netImageFileRef = useRef<File | null>(null);
  const bundleMediaCacheKeyRef = useRef<string | null>(null);
  const pushMediaCacheKeyRef = useRef<string | null>(null);
  const draftHydratedRef = useRef(false);
  videoFileRef.current = videoFile;
  netImageFileRef.current = netImageFile;
  bundleMediaCacheKeyRef.current = bundleMediaCacheKey;
  pushMediaCacheKeyRef.current = pushMediaCacheKey;

  // Submission & Balance state
  const [isUploading, setIsUploading] = useState(false);
  const [isPreparingBundleMedia, setIsPreparingBundleMedia] = useState(false);
  const [isPreparingPushMedia, setIsPreparingPushMedia] = useState(false);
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
  const [brokenAdThumbIds, setBrokenAdThumbIds] = useState<Record<string, boolean>>({});
  const [reuploadTarget, setReuploadTarget] = useState<{
    id: string;
    kind: "network" | "feed";
    title: string;
  } | null>(null);
  const reuploadInputRef = useRef<HTMLInputElement>(null);

  const hasAnySelected = isBundleSelected || isPushSelected;
  const dailyRate = calculateBundleAndPushDailyCost(isBundleSelected, isPushSelected);
  const bundleTotalCost = isBundleSelected ? ADS_BUNDLE_CREDITS_PER_DAY * days : 0;
  const pushTotalCost = isPushSelected ? IN_APP_PUSH_CREDITS_PER_DAY * days : 0;
  const combinedTotalCost = dailyRate * days;

  const selectedNetworkTypes: NetworkAdType[] = [
    ...(isPushSelected ? (["push_vimore", "push_api"] as NetworkAdType[]) : []),
  ];

  const expiresAt = addDays(new Date(), days);
  const displayBalance = verifiedBalance ?? currentUser?.creditBalance ?? currentUser?.diamondBalance ?? 0;

  const toggleBundleOption = () => {
    triggerHaptic(10);
    setError(null);
    setIsInsufficient(false);
    setIsBundleSelected((prev) => !prev);
  };

  const togglePushOption = () => {
    triggerHaptic(10);
    setError(null);
    setIsInsufficient(false);
    setIsPushSelected((prev) => !prev);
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
        setBrokenAdThumbIds({});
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

  // Restore 5-minute draft on mount (survives app switches)
  useEffect(() => {
    let active = true;
    const draft = loadAdDraft();
    if (!draft) {
      draftHydratedRef.current = true;
      return;
    }

    setIsBundleSelected(Boolean(draft.isBundleSelected));
    setIsPushSelected(Boolean(draft.isPushSelected));
    if (typeof draft.days === "number" && draft.days >= NETWORK_AD_MIN_DAYS && draft.days <= NETWORK_AD_MAX_DAYS) {
      setDays(draft.days);
    }
    setBusinessName(draft.businessName || "");
    setDetails(draft.details || "");
    if (draft.contactType) setContactType(draft.contactType);
    setContactValue(draft.contactValue || "");
    setActionLabel(draft.actionLabel || "");
    setNetTitle(draft.netTitle || "");
    setNetDescription(draft.netDescription || "");
    if (draft.netDestType) setNetDestType(draft.netDestType);
    setNetDestValue(draft.netDestValue || "");
    if (draft.netButtonText) setNetButtonText(draft.netButtonText);
    if (Array.isArray(draft.netTargetApps) && draft.netTargetApps.length > 0) {
      setNetTargetApps(draft.netTargetApps);
    }
    if (draft.netWhenToShow) setNetWhenToShow(draft.netWhenToShow as WhenToShowOption);
    setNetWhenToShowValue(draft.netWhenToShowValue || "");
    if (draft.netFrequency) setNetFrequency(draft.netFrequency as FrequencyOption);
    setNetFrequencyValue(draft.netFrequencyValue || "");
    if (typeof draft.netShowAfterSec === "number") setNetShowAfterSec(draft.netShowAfterSec);

    (async () => {
      try {
        if (draft.bundleMediaCacheKey) {
          const cachedBundle = await loadCachedAdFile(draft.bundleMediaCacheKey);
          if (active && cachedBundle) {
            setVideoFile(cachedBundle);
            setVideoPreviewUrl(URL.createObjectURL(cachedBundle));
            setBundleMediaCacheKey(draft.bundleMediaCacheKey);
            setBundleMediaType(draft.bundleMediaType || (cachedBundle.type.startsWith("video/") ? "video" : "image"));
            setVideoDuration(draft.videoDuration || 0);
          }
        }
        if (draft.pushMediaCacheKey) {
          const cachedPush = await loadCachedAdFile(draft.pushMediaCacheKey);
          if (active && cachedPush) {
            setNetImageFile(cachedPush);
            setNetImagePreviewUrl(URL.createObjectURL(cachedPush));
            setPushMediaCacheKey(draft.pushMediaCacheKey);
            setNetMediaType(draft.netMediaType || (cachedPush.type.startsWith("video/") ? "video" : "image"));
            setNetMediaDuration(draft.netMediaDuration || 0);
          }
        }
      } finally {
        if (active) draftHydratedRef.current = true;
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  // Save form draft in memory + storage (5-minute TTL) whenever fields or files update
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    saveAdDraft({
      isBundleSelected,
      isPushSelected,
      days,
      businessName,
      details,
      contactType,
      contactValue,
      actionLabel,
      bundleMediaCacheKey,
      bundleMediaType,
      videoDuration,
      netTitle,
      netDescription,
      netDestType,
      netDestValue,
      netButtonText,
      netTargetApps,
      netWhenToShow,
      netWhenToShowValue,
      netFrequency,
      netFrequencyValue,
      netShowAfterSec,
      pushMediaCacheKey,
      netMediaType,
      netMediaDuration,
    });
  }, [
    isBundleSelected,
    isPushSelected,
    days,
    businessName,
    details,
    contactType,
    contactValue,
    actionLabel,
    bundleMediaCacheKey,
    bundleMediaType,
    videoDuration,
    netTitle,
    netDescription,
    netDestType,
    netDestValue,
    netButtonText,
    netTargetApps,
    netWhenToShow,
    netWhenToShowValue,
    netFrequency,
    netFrequencyValue,
    netShowAfterSec,
    pushMediaCacheKey,
    netMediaType,
    netMediaDuration,
  ]);

  // Re-verify / rehydrate cached files if user returns after switching apps
  useEffect(() => {
    const refreshFromCacheOnReturn = () => {
      if (document.visibilityState === "hidden") return;
      if (bundleMediaCacheKeyRef.current) {
        ensureReadableAdFile(videoFileRef.current, bundleMediaCacheKeyRef.current)
          .then((f) => {
            if (!videoFileRef.current) {
              setVideoFile(f);
              setVideoPreviewUrl((prev) => prev || URL.createObjectURL(f));
            }
          })
          .catch(() => {});
      }
      if (pushMediaCacheKeyRef.current) {
        ensureReadableAdFile(netImageFileRef.current, pushMediaCacheKeyRef.current)
          .then((f) => {
            if (!netImageFileRef.current) {
              setNetImageFile(f);
              setNetImagePreviewUrl((prev) => prev || URL.createObjectURL(f));
            }
          })
          .catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", refreshFromCacheOnReturn);
    window.addEventListener("focus", refreshFromCacheOnReturn);
    return () => {
      document.removeEventListener("visibilitychange", refreshFromCacheOnReturn);
      window.removeEventListener("focus", refreshFromCacheOnReturn);
    };
  }, []);

  const handleNetImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsPreparingPushMedia(true);
    setError(null);
    setIsInsufficient(false);
    try {
      const prepared = await cacheAndPrepareAdMedia(file, "push", MAX_VIDEO_SECONDS);
      if (netImagePreviewUrl) URL.revokeObjectURL(netImagePreviewUrl);
      if (pushMediaCacheKeyRef.current) {
        removeCachedAdFile(pushMediaCacheKeyRef.current).catch(() => {});
      }
      setNetImageFile(prepared.file);
      setNetImagePreviewUrl(prepared.previewUrl);
      setPushMediaCacheKey(prepared.cacheKey);
      setNetMediaType(prepared.mediaType);
      setNetMediaDuration(prepared.duration);
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (/notreadableerror|could not be read|permission|re-pick/i.test(msg)) {
        setError("Please re-pick image from Downloads");
      } else {
        setError(msg || "Please re-pick image from Downloads");
      }
    } finally {
      setIsPreparingPushMedia(false);
    }
  };

  const removeNetImage = () => {
    if (netImagePreviewUrl) URL.revokeObjectURL(netImagePreviewUrl);
    if (pushMediaCacheKeyRef.current) {
      removeCachedAdFile(pushMediaCacheKeyRef.current).catch(() => {});
    }
    setNetImageFile(null);
    setNetImagePreviewUrl(null);
    setPushMediaCacheKey(null);
    setNetMediaType("image");
    setNetMediaDuration(0);
  };

  const handleVideoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsPreparingBundleMedia(true);
    setError(null);
    setIsInsufficient(false);
    try {
      const prepared = await cacheAndPrepareAdMedia(file, "bundle", MAX_VIDEO_SECONDS);
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      if (bundleMediaCacheKeyRef.current) {
        removeCachedAdFile(bundleMediaCacheKeyRef.current).catch(() => {});
      }
      setVideoFile(prepared.file);
      setVideoPreviewUrl(prepared.previewUrl);
      setBundleMediaCacheKey(prepared.cacheKey);
      setBundleMediaType(prepared.mediaType);
      setVideoDuration(prepared.duration);
      setIsVideoPlaying(false);
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (/notreadableerror|could not be read|permission|re-pick/i.test(msg)) {
        setError("Please re-pick image from Downloads");
      } else {
        setError(msg || "Please re-pick image from Downloads");
      }
    } finally {
      setIsPreparingBundleMedia(false);
    }
  };

  const removeVideo = () => {
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    if (bundleMediaCacheKeyRef.current) {
      removeCachedAdFile(bundleMediaCacheKeyRef.current).catch(() => {});
    }
    setVideoFile(null);
    setVideoPreviewUrl(null);
    setBundleMediaCacheKey(null);
    setBundleMediaType("video");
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
    if (contactType === "whatsapp") return `https://wa.me/${contactValue.trim().replace(/\D/g, "")}`;
    if (contactType === "call") return `tel:${stripAdsFormatting(contactValue, { trim: true })}`;
    const cleaned = sanitizeAdUrlInput(contactValue);
    return /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  };

  const handleSubmit = async () => {
    setError(null);
    setIsInsufficient(false);
    setSuccessMsg(null);

    if (!currentUser) {
      router.push("/login");
      return;
    }

    if (!hasAnySelected) {
      setError("Select at least 1");
      return;
    }

    const cleanBusinessName = stripAdsFormatting(businessName, { trim: true, maxLength: 60 });
    const cleanDetails = stripAdsFormatting(details, { trim: true, maxLength: MAX_BUNDLE_DESC_CHARS });
    const cleanActionLabel = stripAdsFormatting(actionLabel, { trim: true, maxLength: 30 });
    const cleanContactValue = contactType === "url"
      ? sanitizeAdUrlInput(contactValue)
      : stripAdsFormatting(contactValue, { trim: true, maxLength: 64 });

    const cleanNetTitle = stripAdsFormatting(netTitle, { trim: true, maxLength: MAX_PUSH_TITLE_CHARS });
    const cleanNetDescription = stripAdsFormatting(netDescription, { trim: true, maxLength: MAX_PUSH_DESC_CHARS });
    const cleanNetDestValue = netDestType === "url"
      ? sanitizeAdUrlInput(netDestValue)
      : stripAdsFormatting(netDestValue, { trim: true, maxLength: 512 });
    const cleanNetButtonText = stripAdsFormatting(netButtonText, { trim: true, maxLength: 24 }) || "Learn More";

    if (isBundleSelected) {
      if (!cleanBusinessName) {
        setError("Business name is required for Ads Bundle.");
        return;
      }
      if (!cleanDetails) {
        setError("Ad description is required for Ads Bundle.");
        return;
      }
      if (!cleanContactValue) {
        setError("Contact URL or number is required for Ads Bundle.");
        return;
      }
      if (contactType === "url" && !isValidAdWebsiteUrl(cleanContactValue)) {
        setError("Please enter a valid Website URL for Ads Bundle (e.g. https://yourbusiness.com).");
        return;
      }
      if (!cleanActionLabel) {
        setError("Action button label is required for Ads Bundle.");
        return;
      }
      if (!videoFile && !bundleMediaCacheKeyRef.current) {
        setError("Please upload an image or video (max 45 seconds) for Ads Bundle.");
        return;
      }
    }

    if (isPushSelected) {
      if (!cleanNetTitle) {
        setError(`Ad Title is required (max ${MAX_PUSH_TITLE_CHARS} characters).`);
        return;
      }
      if (!cleanNetDescription) {
        setError(`Ad Description is required (max ${MAX_PUSH_DESC_CHARS} characters).`);
        return;
      }
      if (!cleanNetDestValue) {
        setError("Please enter a destination (WhatsApp number, URL, ViMore Post, or Profile).");
        return;
      }
      if (netDestType === "url" && !isValidAdWebsiteUrl(cleanNetDestValue)) {
        setError("Please enter a valid Website URL for Push Ad (e.g. https://yourbusiness.com).");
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
    let uploadedPosterId: string | null = null;

    try {
      let readyPushFile: File | null = null;
      if (isPushSelected && (netImageFile || pushMediaCacheKeyRef.current)) {
        readyPushFile = await ensureReadableAdFile(netImageFileRef.current ?? netImageFile, pushMediaCacheKeyRef.current);
      }

      let readyBundleFile: File | null = null;
      if (isBundleSelected) {
        readyBundleFile = await ensureReadableAdFile(videoFileRef.current ?? videoFile, bundleMediaCacheKeyRef.current);
      }

      const { uploadLargeViaClient } = await import("@/lib/upload");
      setUploadStep("uploading");
      setUploadProgress(12);

      const verifyUploadedUrlFromServer = async (
        fileId: string,
        mediaKind: "image" | "video"
      ): Promise<string> => {
        const verifyRes = await authFetch("/api/ads/verify-media", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bucketId: BUCKET.POST_MEDIA,
            fileId,
            mediaType: mediaKind,
          }),
        });
        const verifyData = await safeJson<{ imageUrl?: string; error?: string }>(verifyRes, {});
        if (!verifyRes.ok || !verifyData.imageUrl || isLocalDeviceUri(verifyData.imageUrl)) {
          throw new Error(verifyData.error || "Upload failed, please re-pick from Downloads");
        }
        await verifyAdMediaUrlLoads(verifyData.imageUrl, mediaKind);
        return verifyData.imageUrl;
      };

      let uploadedImageUrl = "";
      if (isPushSelected && readyPushFile) {
        uploadedImageId = await uploadLargeViaClient(readyPushFile, BUCKET.POST_MEDIA, undefined, {
          onProgress: (pct) => setUploadProgress(Math.min(40, 10 + Math.round(pct * 30))),
          skipImageOptimization: netMediaType === "image" && readyPushFile.size <= 2 * 1024 * 1024,
        });
        setUploadStep("verifying");
        uploadedImageUrl = await verifyUploadedUrlFromServer(uploadedImageId, netMediaType);
      }

      let uploadedVideoUrl = "";
      let popupImageUrl = "";
      if (isBundleSelected && readyBundleFile) {
        setUploadStep("uploading");
        uploadedVideoId = await uploadLargeViaClient(readyBundleFile, BUCKET.POST_MEDIA, undefined, {
          onProgress: (pct) => setUploadProgress(Math.min(70, 40 + Math.round(pct * 30))),
          skipImageOptimization: bundleMediaType === "image" && readyBundleFile.size <= 2 * 1024 * 1024,
        });
        setUploadStep("verifying");
        uploadedVideoUrl = await verifyUploadedUrlFromServer(uploadedVideoId, bundleMediaType);

        // Extract poster image from uploaded video so bundled Pop-up API ad renders crisply in partner apps
        if (bundleMediaType === "video") {
          const posterFile = await extractVideoPosterFile(readyBundleFile);
          if (posterFile) {
            uploadedPosterId = await uploadLargeViaClient(posterFile, BUCKET.POST_MEDIA, undefined, {
              onProgress: (pct) => setUploadProgress(Math.min(80, 70 + Math.round(pct * 10))),
            });
            popupImageUrl = await verifyUploadedUrlFromServer(uploadedPosterId, "image");
          } else if (uploadedImageUrl && netMediaType === "image") {
            popupImageUrl = uploadedImageUrl;
          }
        } else {
          popupImageUrl = uploadedVideoUrl;
        }
      }

      if (
        (uploadedVideoUrl && isLocalDeviceUri(uploadedVideoUrl)) ||
        (popupImageUrl && isLocalDeviceUri(popupImageUrl)) ||
        (uploadedImageUrl && isLocalDeviceUri(uploadedImageUrl))
      ) {
        throw new Error("Upload failed, please re-pick from Downloads");
      }

      setUploadProgress(82);
      setUploadStep("verifying");

      const launchedLabels: string[] = [];

      if (isBundleSelected && uploadedVideoUrl && uploadedVideoId) {
        setUploadStep("creating");
        setUploadProgress(88);

        const res = await authFetch("/api/advertise/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: currentUser.$id,
            businessName: cleanBusinessName,
            details: cleanDetails,
            actionUrl: buildFeedActionUrl(),
            actionLabel: cleanActionLabel,
            placements: AD_PLACEMENTS,
            placement: serializePlacements(AD_PLACEMENTS),
            days,
            mediaType: bundleMediaType,
            mediaUrl: uploadedVideoUrl,
            mediaId: uploadedVideoId,
            contactType,
            popupImageUrl,
            popupImageId: uploadedPosterId || (bundleMediaType === "image" ? uploadedVideoId : uploadedImageId) || "",
            targetApps: netTargetApps,
            whenToShow: netWhenToShow,
            whenToShowValue: stripAdsFormatting(netWhenToShowValue, { trim: true, maxLength: 64 }),
            frequency: netFrequency,
            frequencyValue: stripAdsFormatting(netFrequencyValue, { trim: true, maxLength: 64 }),
            showAfterSec: netShowAfterSec,
            minBalanceRequired: combinedTotalCost,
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
            if (uploadedPosterId) await storage.deleteFile(BUCKET.POST_MEDIA, uploadedPosterId).catch(() => {});
            return;
          }
          throw new Error(data.error || "Ads Bundle submission failed.");
        }

        if (typeof data.newBalance === "number") {
          setVerifiedBalance(data.newBalance);
        }
        launchedLabels.push("Ads Bundle (Feed, Reel, Story, Download & Pop-up API)");
      }

      if (isPushSelected) {
        setUploadProgress(94);
        const res = await authFetch("/api/ads/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            plan: "in_app_push",
            adTypes: ["push_vimore", "push_api"],
            title: cleanNetTitle,
            description: cleanNetDescription,
            mediaType: netMediaType,
            imageUrl: uploadedImageUrl,
            imageId: uploadedImageId || "",
            destinationType: netDestType,
            destinationValue: cleanNetDestValue,
            buttonText: cleanNetButtonText,
            targetApps: netTargetApps,
            whenToShow: netWhenToShow,
            whenToShowValue: stripAdsFormatting(netWhenToShowValue, { trim: true, maxLength: 64 }),
            frequency: netFrequency,
            frequencyValue: stripAdsFormatting(netFrequencyValue, { trim: true, maxLength: 64 }),
            showAfterSec: netShowAfterSec,
            days,
            minBalanceRequired: pushTotalCost,
          }),
        });

        const data = await safeJson<any>(res, {});
        if (!res.ok) {
          if (data.error === "INSUFFICIENT_BALANCE") {
            setIsInsufficient(true);
            setVerifiedBalance(data.current ?? null);
            setError(data.message || "Insufficient Credits - Go to Credit Hub");
            if (uploadedImageId) await storage.deleteFile(BUCKET.POST_MEDIA, uploadedImageId).catch(() => {});
            return;
          }
          throw new Error(data.error || "Failed to launch In-App Push campaign.");
        }

        if (typeof data.newBalance === "number") {
          setVerifiedBalance(data.newBalance);
        }
        launchedLabels.push("In-App Push (ViMore + Other Apps)");
      }

      setUploadProgress(100);
      triggerHaptic(30);

      if (isPushSelected) {
        setNetTitle("");
        setNetDescription("");
        setNetDestValue("");
        removeNetImage();
      }
      if (isBundleSelected) {
        setBusinessName("");
        setDetails("");
        setContactValue("");
        setActionLabel("");
        setContactType("url");
        removeVideo();
      }
      setDays(DEFAULT_CAMPAIGN_DAYS);
      clearAdDraft();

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
      if (uploadedPosterId) {
        await storage.deleteFile(BUCKET.POST_MEDIA, uploadedPosterId).catch(() => {});
      }
      const rawMsg = String(err?.message || "");
      if (/^upload failed/i.test(rawMsg)) {
        setError(rawMsg);
      } else if (/notreadableerror|could not be read|permission.*read|pick it again|re-pick/i.test(rawMsg)) {
        setError("Please re-pick image from Downloads");
      } else {
        setError(rawMsg || "Failed to submit ad. Please try again.");
      }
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

  const handleStartReupload = (adId: string, kind: "network" | "feed", title: string) => {
    setReuploadTarget({ id: adId, kind, title });
    triggerHaptic(10);
    if (reuploadInputRef.current) {
      reuploadInputRef.current.value = "";
      reuploadInputRef.current.click();
    }
  };

  const handleReuploadFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const target = reuploadTarget;
    if (!file || !target) return;

    setManagingId(target.id);
    let newFileId: string | null = null;
    try {
      const prepared = await cacheAndPrepareAdMedia(
        file,
        target.kind === "feed" ? "bundle" : "push",
        MAX_VIDEO_SECONDS
      );
      const { uploadLargeViaClient } = await import("@/lib/upload");
      newFileId = await uploadLargeViaClient(prepared.file, BUCKET.POST_MEDIA, undefined, {
        skipImageOptimization:
          prepared.mediaType === "image" && prepared.file.size <= 2 * 1024 * 1024,
      });
      await removeCachedAdFile(prepared.cacheKey).catch(() => {});

      const verifyRes = await authFetch("/api/ads/verify-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bucketId: BUCKET.POST_MEDIA,
          fileId: newFileId,
          mediaType: prepared.mediaType,
        }),
      });
      const verifyData = await safeJson<{ imageUrl?: string; error?: string }>(verifyRes, {});
      if (!verifyRes.ok || !verifyData.imageUrl || isLocalDeviceUri(verifyData.imageUrl)) {
        throw new Error(verifyData.error || "Upload failed, please re-pick from Downloads");
      }

      await verifyAdMediaUrlLoads(verifyData.imageUrl, prepared.mediaType);

      const manageRes = await authFetch("/api/ads/manage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          adId: target.id,
          kind: target.kind,
          action: "reupload_image",
          imageUrl: verifyData.imageUrl,
          imageId: newFileId,
          mediaType: prepared.mediaType,
        }),
      });
      const manageData = await safeJson<any>(manageRes, {});
      if (!manageRes.ok) {
        throw new Error(manageData.error || "Failed to update ad image");
      }

      setBrokenAdThumbIds((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      await Promise.all([loadMyAds(), refreshCampaigns()]);
      toast({
        title: "Image Re-uploaded!",
        description: `${target.title || "Campaign"} updated across My Ads and Feed.`,
      });
    } catch (err: any) {
      if (newFileId) {
        await storage.deleteFile(BUCKET.POST_MEDIA, newFileId).catch(() => {});
      }
      toast({
        variant: "destructive",
        title: "Upload failed",
        description: err?.message || "Upload failed, please re-pick from Downloads",
      });
    } finally {
      setManagingId(null);
      setReuploadTarget(null);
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
              Ads Bundle ({ADS_BUNDLE_CREDITS_PER_DAY} C/d) · In-App Push ({IN_APP_PUSH_CREDITS_PER_DAY} C/d) · 1 Credit = $0.01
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

            {/* ── 2-OPTION PRICING SELECTOR ONLY ── */}
            <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] p-5 sm:p-6 shadow-sm space-y-3">
              <div>
                <h2 className="font-black italic uppercase tracking-tighter text-base">
                  1. Choose Ad Option(s)
                </h2>
                <p className="text-[10px] text-muted-foreground font-bold mt-0.5">
                  Pick Ads Bundle (75 C/day), In-App Push (50 C/day), or both together.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isBundleSelected}
                  onClick={toggleBundleOption}
                  className={cn(
                    "flex items-center gap-4 p-4 sm:p-5 rounded-2xl border-2 transition-all text-left active:scale-[0.99]",
                    isBundleSelected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-secondary/10 hover:border-primary/30"
                  )}
                >
                  <div
                    className={cn(
                      "h-6 w-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors",
                      isBundleSelected
                        ? "bg-primary border-primary text-white"
                        : "border-muted-foreground/40 bg-background"
                    )}
                  >
                    {isBundleSelected && <Check className="h-4 w-4 stroke-[3]" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p
                      className={cn(
                        "text-xs sm:text-sm font-black tracking-tight",
                        isBundleSelected ? "text-primary" : "text-foreground"
                      )}
                    >
                      ADS BUNDLE - Feed + Reel + Story + Download + Pop-up API — 75 C / day
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isPushSelected}
                  onClick={togglePushOption}
                  className={cn(
                    "flex items-center gap-4 p-4 sm:p-5 rounded-2xl border-2 transition-all text-left active:scale-[0.99]",
                    isPushSelected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-secondary/10 hover:border-primary/30"
                  )}
                >
                  <div
                    className={cn(
                      "h-6 w-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors",
                      isPushSelected
                        ? "bg-primary border-primary text-white"
                        : "border-muted-foreground/40 bg-background"
                    )}
                  >
                    {isPushSelected && <Check className="h-4 w-4 stroke-[3]" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p
                      className={cn(
                        "text-xs sm:text-sm font-black tracking-tight",
                        isPushSelected ? "text-primary" : "text-foreground"
                      )}
                    >
                      IN-APP PUSH - ViMore + Other Apps — 50 C / day
                    </p>
                  </div>
                </button>
              </div>

              <p className="text-[11px] text-muted-foreground font-semibold px-1">
                Ads Bundle includes: Feed, Reel, Story, Download, Pop-up in other apps — all for 75/day
              </p>

              {!hasAnySelected && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 px-3.5 py-2.5 flex items-center gap-2 text-xs font-black text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Select at least 1</span>
                </div>
              )}
            </div>

            {/* ── OPTION 1: ADS BUNDLE VIDEO + POP-UP CAMPAIGN ── */}
            {isBundleSelected && (
              <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] overflow-hidden shadow-sm">
                <div className="bg-primary/5 border-b border-primary/10 px-6 py-4">
                  <h2 className="font-black italic uppercase tracking-tighter text-base">
                    Ads Bundle Campaign
                  </h2>
                  <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest mt-0.5">
                    {ADS_BUNDLE_CREDITS_PER_DAY} Credits/day covers Feed, Reel, Story, Download &amp; Partner Pop-up API · Video max {MAX_VIDEO_SECONDS}s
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
                      onChange={(e) => setBusinessName(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: 60 }))}
                      onPaste={(e) => handlePlainTextPaste(e, businessName, setBusinessName, { maxLength: 60 })}
                      onBlur={() => setBusinessName((v) => stripAdsFormatting(v, { trim: true, maxLength: 60 }))}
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
                      onChange={(e) => setDetails(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: MAX_BUNDLE_DESC_CHARS }))}
                      onPaste={(e) => handlePlainTextPaste(e, details, setDetails, { maxLength: MAX_BUNDLE_DESC_CHARS })}
                      onBlur={() => setDetails((v) => stripAdsFormatting(v, { trim: true, maxLength: MAX_BUNDLE_DESC_CHARS }))}
                      className="rounded-2xl bg-secondary/20 border-none text-sm resize-none"
                      rows={3}
                      maxLength={MAX_BUNDLE_DESC_CHARS}
                    />
                    <p className="text-[9px] text-muted-foreground font-bold text-right">
                      {details.length} / {MAX_BUNDLE_DESC_CHARS}
                    </p>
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
                      onChange={(e) => {
                        const val = e.target.value;
                        if (contactType === "url") {
                          setContactValue(sanitizeAdUrlInput(val));
                        } else {
                          setContactValue(stripAdsFormatting(val, { trim: false, collapseSpaces: false, maxLength: 64 }));
                        }
                      }}
                      onPaste={(e) =>
                        handlePlainTextPaste(e, contactValue, setContactValue, {
                          isUrl: contactType === "url",
                          maxLength: contactType === "url" ? 512 : 64,
                        })
                      }
                      onBlur={() => {
                        if (contactType === "url") {
                          setContactValue((v) => sanitizeAdUrlInput(v));
                        } else {
                          setContactValue((v) => stripAdsFormatting(v, { trim: true, maxLength: 64 }));
                        }
                      }}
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
                      onChange={(e) => setActionLabel(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: 30 }))}
                      onPaste={(e) => handlePlainTextPaste(e, actionLabel, setActionLabel, { maxLength: 30 })}
                      onBlur={() => setActionLabel((v) => stripAdsFormatting(v, { trim: true, maxLength: 30 }))}
                      className="h-12 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                      maxLength={30}
                    />
                  </div>

                  {/* Bundle Image or <=45s Video Upload */}
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Ad Creative (Image or Video Max {MAX_VIDEO_SECONDS}s)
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
                            Tap to upload image or video
                          </p>
                          <p className="text-[9px] text-muted-foreground font-bold mt-0.5">
                            PNG, JPG, WebP OR MP4, MOV, WebM · Max {MAX_VIDEO_SECONDS}s
                          </p>
                        </div>
                      </button>
                    ) : bundleMediaType === "image" ? (
                      <div className="relative rounded-2xl overflow-hidden border border-primary/15 bg-secondary/20 max-h-64 flex items-center justify-center">
                        <img
                          src={videoPreviewUrl!}
                          alt="Ads Bundle creative preview"
                          className="max-h-64 w-auto object-contain"
                        />
                        <button
                          type="button"
                          onClick={removeVideo}
                          className="absolute top-2.5 right-2.5 h-7 w-7 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-destructive"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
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
                      accept="image/*,video/*"
                      className="hidden"
                      onChange={handleVideoSelect}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ── OPTION 2: IN-APP PUSH BUILDER SECTION ── */}
            {isPushSelected && (
              <div className="space-y-5">
                <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] overflow-hidden shadow-sm">
                  <div className="bg-primary/5 border-b border-primary/10 px-6 py-4">
                    <h2 className="font-black italic uppercase tracking-tighter text-base">
                      In-App Push Ad Details
                    </h2>
                    <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest mt-0.5">
                      {IN_APP_PUSH_CREDITS_PER_DAY} Credits/day ({formatCreditsUsd(IN_APP_PUSH_CREDITS_PER_DAY)}/day) · Covers ViMore + Other Apps
                    </p>
                  </div>

                  <div className="p-5 sm:p-6 space-y-5">
                    {/* Title */}
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Ad Title (Max {MAX_PUSH_TITLE_CHARS} chars)
                      </label>
                      <Input
                        placeholder="e.g. New Shop in Red Light - 50% Off!"
                        value={netTitle}
                        onChange={(e) => setNetTitle(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: MAX_PUSH_TITLE_CHARS }))}
                        onPaste={(e) => handlePlainTextPaste(e, netTitle, setNetTitle, { maxLength: MAX_PUSH_TITLE_CHARS })}
                        onBlur={() => setNetTitle((v) => stripAdsFormatting(v, { trim: true, maxLength: MAX_PUSH_TITLE_CHARS }))}
                        maxLength={MAX_PUSH_TITLE_CHARS}
                        className="h-12 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                      />
                      <p className="text-[9px] text-muted-foreground font-bold text-right">
                        {netTitle.length} / {MAX_PUSH_TITLE_CHARS}
                      </p>
                    </div>

                    {/* Description */}
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Ad Description (Max {MAX_PUSH_DESC_CHARS} chars)
                      </label>
                      <Textarea
                        placeholder="Short, clear offer for customers..."
                        value={netDescription}
                        onChange={(e) => setNetDescription(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: MAX_PUSH_DESC_CHARS }))}
                        onPaste={(e) => handlePlainTextPaste(e, netDescription, setNetDescription, { maxLength: MAX_PUSH_DESC_CHARS })}
                        onBlur={() => setNetDescription((v) => stripAdsFormatting(v, { trim: true, maxLength: MAX_PUSH_DESC_CHARS }))}
                        maxLength={MAX_PUSH_DESC_CHARS}
                        rows={2}
                        className="rounded-2xl bg-secondary/20 border-none text-sm resize-none"
                      />
                      <p className="text-[9px] text-muted-foreground font-bold text-right">
                        {netDescription.length} / {MAX_PUSH_DESC_CHARS}
                      </p>
                    </div>

                    {/* Ad Image or <=45s Video */}
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                        Ad Image or Video (Max {MAX_VIDEO_SECONDS}s) — Optional for Push
                      </label>
                      {!netImagePreviewUrl ? (
                        <button
                          type="button"
                          onClick={() => netImageInputRef.current?.click()}
                          className="w-full h-32 rounded-2xl border-2 border-dashed border-primary/25 hover:border-primary/60 bg-secondary/10 hover:bg-primary/5 transition-all flex flex-col items-center justify-center gap-1.5"
                        >
                          <ImageIcon className="h-6 w-6 text-primary" />
                          <p className="text-xs font-black uppercase tracking-tight">
                            Tap to upload image or video
                          </p>
                          <p className="text-[9px] text-muted-foreground font-bold">
                            Image OR Video (MP4, MOV, WebM · Max {MAX_VIDEO_SECONDS}s)
                          </p>
                        </button>
                      ) : (
                        <div className="relative rounded-2xl overflow-hidden border border-primary/15 bg-secondary/20 max-h-60 flex items-center justify-center">
                          {netMediaType === "video" ? (
                            <video
                              src={netImagePreviewUrl}
                              autoPlay
                              muted
                              loop
                              playsInline
                              controls
                              className="max-h-60 w-auto object-contain bg-black"
                            />
                          ) : (
                            <img
                              src={netImagePreviewUrl}
                              alt="Ad creative preview"
                              className="max-h-60 w-auto object-contain"
                            />
                          )}
                          {netMediaType === "video" && netMediaDuration > 0 && (
                            <span className="absolute top-2.5 left-2.5 bg-black/70 text-white text-[9px] font-black px-2 py-0.5 rounded-full">
                              {netMediaDuration}s
                            </span>
                          )}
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
                        accept="image/*,video/*"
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
                        onChange={(e) => {
                          const val = e.target.value;
                          if (netDestType === "url") {
                            setNetDestValue(sanitizeAdUrlInput(val));
                          } else {
                            setNetDestValue(stripAdsFormatting(val, { trim: false, collapseSpaces: false, maxLength: 512 }));
                          }
                        }}
                        onPaste={(e) =>
                          handlePlainTextPaste(e, netDestValue, setNetDestValue, {
                            isUrl: netDestType === "url",
                            maxLength: 512,
                          })
                        }
                        onBlur={() => {
                          if (netDestType === "url") {
                            setNetDestValue((v) => sanitizeAdUrlInput(v));
                          } else {
                            setNetDestValue((v) => stripAdsFormatting(v, { trim: true, maxLength: 512 }));
                          }
                        }}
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
                        onChange={(e) => setNetButtonText(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: 24 }))}
                        onPaste={(e) => handlePlainTextPaste(e, netButtonText, setNetButtonText, { maxLength: 24 })}
                        onBlur={() => setNetButtonText((v) => stripAdsFormatting(v, { trim: true, maxLength: 24 }))}
                        maxLength={24}
                        placeholder="Custom button label"
                        className="h-11 rounded-2xl bg-secondary/20 border-none text-sm font-bold"
                      />
                    </div>
                  </div>
                </div>

                {/* Live Phone Preview */}
                <NetworkAdLivePhonePreview
                  selectedTypes={selectedNetworkTypes}
                  title={netTitle}
                  description={netDescription}
                  imageUrl={netImagePreviewUrl}
                  mediaType={netMediaType}
                  buttonText={netButtonText}
                  targetApps={netTargetApps}
                  showAfterSec={netShowAfterSec}
                />
              </div>
            )}

            {/* ── PARTNER APPS DELIVERY + UNIFIED DAYS PICKER ── */}
            {hasAnySelected && (
              <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] p-5 sm:p-6 shadow-sm space-y-5">
                <div className="space-y-4 rounded-2xl bg-secondary/15 border border-primary/10 p-4">
                  <div className="space-y-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Partner Target Apps (Other Apps via API)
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
                        onChange={(e) => setCustomAppInput(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: 40 }))}
                        onPaste={(e) => handlePlainTextPaste(e, customAppInput, setCustomAppInput, { maxLength: 40 })}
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
                          onChange={(e) => setNetWhenToShowValue(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: 64 }))}
                          onPaste={(e) => handlePlainTextPaste(e, netWhenToShowValue, setNetWhenToShowValue, { maxLength: 64 })}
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
                          onChange={(e) => setNetFrequencyValue(stripAdsFormatting(e.target.value, { trim: false, collapseSpaces: false, maxLength: 64 }))}
                          onPaste={(e) => handlePlainTextPaste(e, netFrequencyValue, setNetFrequencyValue, { maxLength: 64 })}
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

                {/* Unified Days Picker (1 - 30 days, default 5) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Campaign Duration (Days)
                    </label>
                    <span className="text-[9px] text-muted-foreground font-black">
                      Min {NETWORK_AD_MIN_DAYS} · Max {NETWORK_AD_MAX_DAYS} days
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setDays((d) => Math.max(NETWORK_AD_MIN_DAYS, d - 1))}
                      className="h-12 w-12 rounded-2xl bg-secondary/40 flex items-center justify-center text-xl font-black text-muted-foreground hover:bg-primary/10 hover:text-primary transition-all shrink-0"
                    >
                      −
                    </button>
                    <div className="flex-1 h-12 rounded-2xl bg-secondary/20 flex items-center justify-center gap-1">
                      <span className="text-2xl font-black tabular-nums">{days}</span>
                      <span className="text-sm text-muted-foreground font-bold">
                        day{days > 1 ? "s" : ""}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDays((d) => Math.min(NETWORK_AD_MAX_DAYS, d + 1))}
                      className="h-12 w-12 rounded-2xl bg-secondary/40 flex items-center justify-center text-xl font-black text-muted-foreground hover:bg-primary/10 hover:text-primary transition-all shrink-0"
                    >
                      +
                    </button>
                  </div>
                  <div className="flex items-center justify-between px-1 text-[9px] text-muted-foreground font-bold">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      Start: {format(new Date(), "MMM d, yyyy")} → End:{" "}
                      {format(expiresAt, "MMM d, yyyy")}
                    </span>
                    <span>
                      {dailyRate} C/day × {days}d = {combinedTotalCost} Credits ({formatCreditsUsd(combinedTotalCost)})
                    </span>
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
                  {isBundleSelected && (
                    <div className="flex justify-between">
                      <span>Ads Bundle (Feed + Reel + Story + Download + Pop-up API)</span>
                      <span className="text-foreground">
                        {ADS_BUNDLE_CREDITS_PER_DAY} Credits × {days}d = {bundleTotalCost} Credits
                      </span>
                    </div>
                  )}
                  {isPushSelected && (
                    <div className="flex justify-between">
                      <span>In-App Push (ViMore + Other Apps)</span>
                      <span className="text-foreground">
                        {IN_APP_PUSH_CREDITS_PER_DAY} Credits × {days}d = {pushTotalCost} Credits
                      </span>
                    </div>
                  )}
                  {!hasAnySelected && (
                    <div className="flex justify-between text-amber-700 dark:text-amber-400">
                      <span>Select at least 1</span>
                      <span>0 Credits ($0.00)</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1 border-t border-cyan-200/40">
                    <span>Your Credit Balance</span>
                    <span
                      className={cn(
                        "font-black",
                        hasAnySelected && displayBalance < combinedTotalCost
                          ? "text-destructive"
                          : "text-emerald-600 dark:text-emerald-400"
                      )}
                    >
                      {displayBalance.toLocaleString()} Credits ({formatCreditsUsd(displayBalance)})
                    </span>
                  </div>
                </div>
              </div>

              {hasAnySelected && displayBalance < combinedTotalCost && (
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
                disabled={isUploading || isPreparingBundleMedia || isPreparingPushMedia || !hasAnySelected}
                className="w-full h-14 rounded-2xl bg-primary text-white font-black italic uppercase tracking-widest text-sm gap-2 shadow-xl shadow-primary/20 hover:bg-primary/90 transition-all active:scale-[0.98] disabled:opacity-60"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    {uploadStepLabel[uploadStep] || "Processing..."}
                  </>
                ) : isPreparingBundleMedia || isPreparingPushMedia ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Preparing media...
                  </>
                ) : !hasAnySelected ? (
                  <>
                    <AlertTriangle className="h-5 w-5" />
                    Select at least 1
                  </>
                ) : (
                  <>
                    <Zap className="h-5 w-5" />
                    {`LAUNCH AD — ${combinedTotalCost} CREDITS (${formatCreditsUsd(combinedTotalCost)})`}
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* ── MY ADS TAB ── */}
        {activeTab === "campaigns" && (
          <div className="space-y-4">
            <input
              ref={reuploadInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={handleReuploadFileChange}
            />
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
                  const serverImageUrl = String(ad.image_url || "").trim();
                  const isThumbInvalid =
                    !serverImageUrl ||
                    isLocalDeviceUri(serverImageUrl) ||
                    !isValidServerAdMediaUrl(serverImageUrl) ||
                    Boolean(brokenAdThumbIds[ad.$id]);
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
                        {!isThumbInvalid ? (
                          isAdMediaVideo(serverImageUrl, ad.media_type) ? (
                            <video
                              src={serverImageUrl}
                              muted
                              playsInline
                              onError={() => {
                                console.error("Image failed to load", { adId: ad.$id, url: serverImageUrl });
                                setBrokenAdThumbIds((prev) => ({ ...prev, [ad.$id]: true }));
                              }}
                              className="h-12 w-12 rounded-xl object-cover shrink-0 border border-primary/10 bg-black"
                            />
                          ) : (
                            <img
                              src={serverImageUrl}
                              alt={ad.title}
                              onError={() => {
                                console.error("Image failed to load", { adId: ad.$id, url: serverImageUrl });
                                setBrokenAdThumbIds((prev) => ({ ...prev, [ad.$id]: true }));
                              }}
                              className="h-12 w-12 rounded-xl object-cover shrink-0 border border-primary/10"
                            />
                          )
                        ) : (
                          <div className="h-12 w-16 rounded-xl bg-destructive/10 text-destructive border border-destructive/20 flex flex-col items-center justify-center shrink-0 px-1 text-center">
                            <AlertTriangle className="h-3.5 w-3.5 mb-0.5" />
                            <span className="text-[7px] font-black uppercase leading-none">
                              Upload failed
                            </span>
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
                          {isThumbInvalid && (
                            <p className="text-[10px] font-black text-destructive mt-0.5">
                              Upload failed — re-pick from Downloads
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                          <Button
                            type="button"
                            variant={isThumbInvalid ? "destructive" : "outline"}
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleStartReupload(ad.$id, "network", ad.title)}
                            className="h-8 px-2.5 rounded-xl text-[10px] font-black uppercase gap-1"
                          >
                            {isBusy && reuploadTarget?.id === ad.$id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Upload className="h-3 w-3" />
                            )}
                            Re-upload Image
                          </Button>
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
                  const serverMediaUrl = String(ad.media_url || "").trim();
                  const isFeedMediaInvalid =
                    !serverMediaUrl ||
                    isLocalDeviceUri(serverMediaUrl) ||
                    !isValidServerAdMediaUrl(serverMediaUrl) ||
                    Boolean(brokenAdThumbIds[ad.$id]);
                  const isFeedVideo =
                    String(ad.type || "").toLowerCase() === "video" ||
                    isAdMediaVideo(serverMediaUrl, ad.type);

                  return (
                    <div
                      key={ad.$id}
                      className="bg-white dark:bg-card border border-primary/10 rounded-2xl overflow-hidden shadow-sm"
                    >
                      <div className="flex items-start gap-3 p-4 border-b border-primary/5">
                        {!isFeedMediaInvalid ? (
                          isFeedVideo ? (
                            <video
                              src={serverMediaUrl}
                              muted
                              playsInline
                              onError={() => {
                                console.error("Image failed to load", { adId: ad.$id, url: serverMediaUrl });
                                setBrokenAdThumbIds((prev) => ({ ...prev, [ad.$id]: true }));
                              }}
                              className="h-12 w-12 rounded-xl object-cover shrink-0 border border-primary/10 bg-black"
                            />
                          ) : (
                            <img
                              src={serverMediaUrl}
                              alt={ad.title || "Ad thumbnail"}
                              onError={() => {
                                console.error("Image failed to load", { adId: ad.$id, url: serverMediaUrl });
                                setBrokenAdThumbIds((prev) => ({ ...prev, [ad.$id]: true }));
                              }}
                              className="h-12 w-12 rounded-xl object-cover shrink-0 border border-primary/10"
                            />
                          )
                        ) : (
                          <div className="h-12 w-16 rounded-xl bg-destructive/10 text-destructive border border-destructive/20 flex flex-col items-center justify-center shrink-0 px-1 text-center">
                            <AlertTriangle className="h-3.5 w-3.5 mb-0.5" />
                            <span className="text-[7px] font-black uppercase leading-none">
                              Upload failed
                            </span>
                          </div>
                        )}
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
                          {isFeedMediaInvalid && (
                            <p className="text-[10px] font-black text-destructive mt-0.5">
                              Upload failed — re-pick from Downloads
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                          <Button
                            type="button"
                            variant={isFeedMediaInvalid ? "destructive" : "outline"}
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleStartReupload(ad.$id, "feed", ad.title)}
                            className="h-8 px-2.5 rounded-xl text-[10px] font-black uppercase gap-1"
                          >
                            {isBusy && reuploadTarget?.id === ad.$id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Upload className="h-3 w-3" />
                            )}
                            Re-upload Image
                          </Button>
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
