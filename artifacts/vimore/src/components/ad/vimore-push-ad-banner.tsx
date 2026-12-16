"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Megaphone, X, ArrowUpRight } from "lucide-react";
import { usePosts } from "@/context/PostContext";
import { useCall } from "@/context/CallContext";
import { useLive } from "@/context/LiveContext";
import { authFetch } from "@/lib/auth-fetch";
import { PUSH_AD_INTERVAL_MS, isAdMediaVideo, isLocalDeviceUri, sanitizeDestinationUrl } from "@/lib/ads-network-shared";
import { toProxyUrl } from "@/lib/appwrite";
import { safeJson } from "@/lib/utils";

function normalizePushImageUrl(rawUrl?: string): string {
  const val = String(rawUrl || "").trim();
  if (!val || isLocalDeviceUri(val)) return "";
  const apiFileMatch = val.match(/\/api\/file\/([^/]+)\/([^/?#]+)(\?[^#]*)?/i);
  if (apiFileMatch) {
    return `/api/file/${apiFileMatch[1]}/${apiFileMatch[2]}${apiFileMatch[3] || ""}`;
  }
  return toProxyUrl(val);
}

interface PushAdPayload {
  ad_id: string;
  ad_type: string;
  title: string;
  description: string;
  image_url?: string;
  media_type?: "image" | "video";
  button_text: string;
  destination_url: string;
}

const LOCAL_STORAGE_KEY = "vimore_last_push_ad_shown_at";
const DEVICE_ID_KEY = "vimore_ads_device_id";

const BLOCKED_ROUTE_PREFIXES = [
  "/live",
  "/chat",
  "/messages",
  "/marketplace/chat",
  "/inbox",
  "/login",
  "/register",
  "/advertise",
];

function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "";
  try {
    let existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (!existing) {
      existing = `dev_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      window.localStorage.setItem(DEVICE_ID_KEY, existing);
    }
    return existing;
  } catch {
    return "";
  }
}

function readLocalLastShown(userId?: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const globalTs = Number(window.localStorage.getItem(LOCAL_STORAGE_KEY) || 0);
    const userTs = userId
      ? Number(window.localStorage.getItem(`${LOCAL_STORAGE_KEY}_${userId}`) || 0)
      : 0;
    return Math.max(
      Number.isFinite(globalTs) ? globalTs : 0,
      Number.isFinite(userTs) ? userTs : 0
    );
  } catch {
    return 0;
  }
}

function writeLocalLastShown(ts: number, userId?: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, String(ts));
    if (userId) {
      window.localStorage.setItem(`${LOCAL_STORAGE_KEY}_${userId}`, String(ts));
    }
  } catch {
    // ignore storage quota errors
  }
}

function isFocusedTextInput(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
}

export function ViMorePushAdBanner() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { currentUser } = usePosts();
  const { incomingCall, outgoingCall, activeCall, pendingConnection } = useCall();
  const { isGoLiveModalOpen } = useLive();

  const [ad, setAd] = useState<PushAdPayload | null>(null);
  const [visible, setVisible] = useState(false);
  const [imgError, setImgError] = useState(false);

  const typingUntilRef = useRef<number>(0);
  const deferredDueToBusyRef = useRef<boolean>(false);
  const fetchingRef = useRef<boolean>(false);
  const lastShownRef = useRef<number>(0);
  const viewRecordedForAdRef = useRef<string | null>(null);

  const userId = currentUser?.$id || "";

  const isInCall = Boolean(incomingCall || outgoingCall || activeCall || pendingConnection);
  const isBlockedRoute = BLOCKED_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const isInLive = pathname.startsWith("/live") || isGoLiveModalOpen;

  const isBusyRightNow = useCallback((): boolean => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return true;
    if (isBlockedRoute || isInLive || isInCall) return true;
    if (Date.now() < typingUntilRef.current) return true;
    if (isFocusedTextInput()) return true;
    return false;
  }, [isBlockedRoute, isInCall, isInLive]);

  const persistPushTimestamp = useCallback(
    (ts: number, adId?: string) => {
      const next = Math.max(lastShownRef.current, ts);
      lastShownRef.current = next;
      writeLocalLastShown(next, userId || undefined);

      if (userId) {
        authFetch("/api/ads/push-state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lastPushAdShownAt: next, lastAdId: adId || "" }),
          keepalive: true,
        }).catch(() => {});
      }
    },
    [userId]
  );

  // Listen to explicit chat-typing signal from ChatInput
  useEffect(() => {
    const onTyping = (ev: Event) => {
      const detail = (ev as CustomEvent<{ active?: boolean }>).detail;
      if (detail?.active) {
        typingUntilRef.current = Date.now() + 6000;
      }
    };
    window.addEventListener("vimore:chat-typing", onTyping);
    return () => window.removeEventListener("vimore:chat-typing", onTyping);
  }, []);

  // Load persisted lastPushAdShownAt from localStorage + DB on open
  useEffect(() => {
    let cancelled = false;
    const localTs = readLocalLastShown(userId || undefined);
    lastShownRef.current = Math.max(lastShownRef.current, localTs);

    if (!userId) return;

    authFetch("/api/ads/push-state")
      .then((res) => (res.ok ? safeJson<{ lastPushAdShownAt?: number }>(res, {}) : null))
      .then((data) => {
        if (cancelled || !data) return;
        const dbTs = Number(data.lastPushAdShownAt || 0);
        if (Number.isFinite(dbTs) && dbTs > lastShownRef.current) {
          lastShownRef.current = dbTs;
          writeLocalLastShown(dbTs, userId);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const tryShowPushAd = useCallback(async () => {
    if (fetchingRef.current || visible) return;

    const now = Date.now();
    const elapsed = now - lastShownRef.current;
    if (lastShownRef.current > 0 && elapsed < PUSH_AD_INTERVAL_MS) {
      return;
    }

    if (isBusyRightNow()) {
      deferredDueToBusyRef.current = true;
      return;
    }

    fetchingRef.current = true;
    try {
      const params = new URLSearchParams({ type: "push", app: "ViMore" });
      if (userId) params.set("user_id", userId);

      const res = await fetch(`/api/ads/next?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await safeJson<{ ad?: PushAdPayload | null }>(res, {});
      if (!data?.ad || !data.ad.ad_id) {
        deferredDueToBusyRef.current = false;
        return;
      }

      if (isBusyRightNow()) {
        deferredDueToBusyRef.current = true;
        return;
      }

      const safeDest = sanitizeDestinationUrl(data.ad.destination_url);
      if (!safeDest) return;

      deferredDueToBusyRef.current = false;
      viewRecordedForAdRef.current = null;
      setImgError(false);
      setAd({
        ...data.ad,
        image_url: normalizePushImageUrl(data.ad.image_url),
        destination_url: safeDest,
      });
      setVisible(true);
      persistPushTimestamp(Date.now(), data.ad.ad_id);
    } catch {
      // silent fail
    } finally {
      fetchingRef.current = false;
    }
  }, [isBusyRightNow, persistPushTimestamp, userId, visible]);

  // 30-minute timer started on ViMore open + periodic eligibility check
  useEffect(() => {
    const scheduleDelay = () => {
      const last = Math.max(lastShownRef.current, readLocalLastShown(userId || undefined));
      lastShownRef.current = last;
      if (last <= 0) {
        // First time on ViMore: wait 30 minutes from open, or show if overdue?
        // Store baseline open timestamp in session/local so timer starts at 30 min on first open
        // Wait: if user already has an elapsed window >= 30 min from prior visit, show after 4s settle.
        return 4500;
      }
      const remaining = last + PUSH_AD_INTERVAL_MS - Date.now();
      return Math.max(4000, remaining);
    };

    let timer = window.setTimeout(() => {
      void tryShowPushAd();
    }, scheduleDelay());

    const interval = window.setInterval(() => {
      const now = Date.now();
      const overdue = lastShownRef.current === 0 || now - lastShownRef.current >= PUSH_AD_INTERVAL_MS;
      if ((overdue || deferredDueToBusyRef.current) && !visible) {
        void tryShowPushAd();
      }
    }, 15_000);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [tryShowPushAd, userId, visible]);

  // When returning to Home Feed ("/"), immediately flush deferred push ad if eligible
  useEffect(() => {
    if (pathname === "/" && deferredDueToBusyRef.current && !visible) {
      const t = window.setTimeout(() => {
        void tryShowPushAd();
      }, 1200);
      return () => window.clearTimeout(t);
    }
  }, [pathname, tryShowPushAd, visible]);

  // Hide immediately if user enters Live, Call, or Chat
  useEffect(() => {
    if (visible && (isInLive || isInCall || isBlockedRoute)) {
      setVisible(false);
    }
  }, [isBlockedRoute, isInCall, isInLive, visible]);

  // Track view ONLY if visible for >= 3 seconds, and auto-dismiss cleanly after 14s
  useEffect(() => {
    if (!visible || !ad) return;

    const viewTimer = window.setTimeout(() => {
      if (viewRecordedForAdRef.current === ad.ad_id) return;
      viewRecordedForAdRef.current = ad.ad_id;
      const deviceId = getOrCreateDeviceId();
      fetch("/api/ads/view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ad_id: ad.ad_id,
          app_name: "ViMore",
          user_id: userId || undefined,
          device_id: deviceId || undefined,
          shown_for_sec: 3,
        }),
        keepalive: true,
      }).catch(() => {});
    }, 3000);

    const autoDismissTimer = window.setTimeout(() => {
      setVisible(false);
    }, 14_000);

    return () => {
      window.clearTimeout(viewTimer);
      window.clearTimeout(autoDismissTimer);
    };
  }, [ad, userId, visible]);

  const handleClose = () => {
    if (ad) {
      persistPushTimestamp(Date.now(), ad.ad_id);
    }
    setVisible(false);
  };

  const handleCtaClick = () => {
    if (!ad) return;
    const targetUrl = sanitizeDestinationUrl(ad.destination_url);
    const deviceId = getOrCreateDeviceId();

    fetch("/api/ads/click", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ad_id: ad.ad_id,
        app_name: "ViMore",
        user_id: userId || undefined,
        device_id: deviceId || undefined,
      }),
      keepalive: true,
    }).catch(() => {});

    persistPushTimestamp(Date.now(), ad.ad_id);
    setVisible(false);

    if (!targetUrl) return;
    if (targetUrl.startsWith("/")) {
      router.push(targetUrl);
      return;
    }
    if (targetUrl.startsWith("https://vimore.cfd/")) {
      router.push(targetUrl.replace("https://vimore.cfd", ""));
      return;
    }
    if (targetUrl.startsWith("tel:")) {
      window.location.href = targetUrl;
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = targetUrl;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.click();
  };

  if (!visible || !ad) return null;

  return (
    <div
      role="region"
      aria-label="Sponsored notification"
      className="fixed top-3 left-0 right-0 z-[75] flex justify-center px-3 pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-md bg-white/95 dark:bg-card/95 backdrop-blur-xl border border-primary/20 shadow-2xl rounded-2xl p-3.5 flex items-center gap-3 animate-in slide-in-from-top-6 duration-300">
        {ad.image_url && !imgError ? (
          isAdMediaVideo(ad.image_url, ad.media_type) ? (
            <video
              src={ad.image_url}
              autoPlay
              muted
              loop
              playsInline
              onError={() => {
                console.error("Image failed to load", { adId: ad.ad_id, url: ad.image_url });
                setImgError(true);
              }}
              className="h-12 w-12 rounded-xl object-cover shrink-0 border border-primary/10 bg-black"
            />
          ) : (
            <img
              src={ad.image_url}
              alt={ad.title}
              onError={() => {
                console.error("Image failed to load", { adId: ad.ad_id, url: ad.image_url });
                setImgError(true);
              }}
              className="h-12 w-12 rounded-xl object-cover shrink-0 border border-primary/10 bg-secondary/30"
            />
          )
        ) : (
          <div className="h-11 w-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Megaphone className="h-5 w-5" />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[8px] font-black uppercase tracking-widest bg-primary/10 text-primary px-1.5 py-0.5 rounded">
              Sponsored
            </span>
            <span className="text-[9px] font-bold text-muted-foreground truncate">ViMore</span>
          </div>
          <p className="font-black text-xs text-foreground leading-snug truncate mt-0.5">
            {ad.title}
          </p>
          <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2">
            {ad.description}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCtaClick}
            className="inline-flex items-center gap-1 bg-primary text-white hover:bg-primary/90 active:scale-95 transition-all text-[10px] font-black uppercase tracking-wide px-3 py-2 rounded-xl shadow-md shadow-primary/20"
          >
            {ad.button_text || "View"}
            <ArrowUpRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close ad notification"
            className="h-8 w-8 rounded-xl bg-secondary/50 hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
