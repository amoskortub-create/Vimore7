"use client";

import { useState } from "react";
import {
  Bell,
  Maximize2,
  Megaphone,
  X,
  ArrowUpRight,
  Copy,
  Check,
  Code2,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isAdMediaVideo, type NetworkAdType } from "@/lib/ads-network-shared";

interface LivePhonePreviewProps {
  selectedTypes: NetworkAdType[];
  title: string;
  description: string;
  imageUrl: string | null;
  mediaType?: "image" | "video";
  buttonText: string;
  targetApps: string[];
  showAfterSec: number;
}

export function NetworkAdLivePhonePreview({
  selectedTypes,
  title,
  description,
  imageUrl,
  mediaType,
  buttonText,
  targetApps,
  showAfterSec,
}: LivePhonePreviewProps) {
  const isVideoCreative = isAdMediaVideo(imageUrl, mediaType);
  const hasPush =
    selectedTypes.includes("push_vimore") || selectedTypes.includes("push_api");
  const hasPopup = selectedTypes.includes("popup_api");

  const [mode, setMode] = useState<"push" | "popup">(
    hasPush ? "push" : "popup"
  );

  const effectiveMode =
    mode === "popup" && hasPopup
      ? "popup"
      : mode === "push" && hasPush
      ? "push"
      : hasPopup
      ? "popup"
      : "push";

  const previewTitle = title.trim() || "New Shop in Red Light - 50% Off!";
  const previewDesc =
    description.trim() ||
    "Fresh arrivals today in Monrovia. Tap below to message us or view offers.";
  const previewBtn = buttonText.trim() || "Shop Now";
  const partnerAppLabel =
    targetApps.length > 0 && !targetApps.includes("All Apps")
      ? targetApps[0]
      : "AudioWave";

  return (
    <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] p-5 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="font-black italic uppercase tracking-tighter text-sm">
            Live Phone Preview
          </h3>
          <p className="text-[10px] text-muted-foreground font-bold">
            Preview how your ad looks before publishing
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-secondary/40 p-1 rounded-xl">
          {hasPush && (
            <button
              type="button"
              onClick={() => setMode("push")}
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide transition-all",
                effectiveMode === "push"
                  ? "bg-primary text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Bell className="h-3 w-3" />
              Push Banner
            </button>
          )}
          {hasPopup && (
            <button
              type="button"
              onClick={() => setMode("popup")}
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide transition-all",
                effectiveMode === "popup"
                  ? "bg-primary text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Maximize2 className="h-3 w-3" />
              Pop-up (Other Apps)
            </button>
          )}
        </div>
      </div>

      {/* Phone Mockup Shell */}
      <div className="mx-auto w-full max-w-[290px] rounded-[2.2rem] border-4 border-zinc-800 bg-zinc-950 p-2.5 shadow-xl">
        <div className="mx-auto w-20 h-3.5 rounded-full bg-zinc-800 mb-2" />

        <div className="relative h-[420px] rounded-[1.5rem] overflow-hidden bg-gradient-to-b from-slate-100 to-slate-200 dark:from-zinc-900 dark:to-zinc-950 flex flex-col">
          {/* App Top Bar Mock */}
          <div className="px-3.5 py-2.5 bg-white/80 dark:bg-zinc-900/90 border-b border-black/5 dark:border-white/5 flex items-center justify-between">
            <span className="text-[11px] font-black tracking-tight text-foreground">
              {effectiveMode === "popup" ? partnerAppLabel : "ViMore"}
            </span>
            <span className="text-[9px] font-bold text-muted-foreground">
              {effectiveMode === "popup"
                ? `API Pop-up · Delay ${showAfterSec}s`
                : "In-App Push"}
            </span>
          </div>

          {/* Background Mock Feed */}
          <div className="p-3 space-y-2.5 flex-1">
            <div className="h-24 rounded-2xl bg-white/70 dark:bg-zinc-800/60 border border-black/5 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-6 w-6 rounded-full bg-primary/20" />
                <div className="h-2.5 w-24 rounded bg-muted-foreground/20" />
              </div>
              <div className="h-2.5 w-full rounded bg-muted-foreground/15" />
              <div className="h-2.5 w-2/3 rounded bg-muted-foreground/15" />
            </div>
            <div className="h-36 rounded-2xl bg-white/70 dark:bg-zinc-800/60 border border-black/5" />
          </div>

          {/* Push Notification Banner Overlay */}
          {effectiveMode === "push" && (
            <div className="absolute top-2.5 left-2.5 right-2.5 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-primary/25 shadow-xl rounded-2xl p-2.5 flex items-center gap-2.5">
              {imageUrl ? (
                isVideoCreative ? (
                  <video
                    src={imageUrl}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="h-10 w-10 rounded-xl object-cover shrink-0 border border-primary/10 bg-black"
                  />
                ) : (
                  <img
                    src={imageUrl}
                    alt="Ad preview"
                    className="h-10 w-10 rounded-xl object-cover shrink-0 border border-primary/10"
                  />
                )
              ) : (
                <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Megaphone className="h-4 w-4" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <span className="text-[7px] font-black uppercase tracking-widest bg-primary/10 text-primary px-1 py-0.5 rounded">
                  Sponsored
                </span>
                <p className="font-black text-[11px] leading-tight truncate mt-0.5 text-foreground">
                  {previewTitle}
                </p>
                <p className="text-[9px] text-muted-foreground line-clamp-2 leading-tight">
                  {previewDesc}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="bg-primary text-white text-[9px] font-black px-2 py-1.5 rounded-lg">
                  {previewBtn}
                </span>
                <span className="h-6 w-6 rounded-lg bg-secondary flex items-center justify-center text-muted-foreground">
                  <X className="h-3 w-3" />
                </span>
              </div>
            </div>
          )}

          {/* Fullscreen Pop-up Overlay (Shown in Preview ONLY — Never inside ViMore app) */}
          {effectiveMode === "popup" && (
            <div className="absolute inset-0 bg-black/85 backdrop-blur-sm flex flex-col justify-between p-4 text-white">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-black uppercase tracking-widest bg-white/15 px-2 py-1 rounded-full">
                  Sponsored · {partnerAppLabel}
                </span>
                <span className="inline-flex items-center gap-1 text-[9px] font-black bg-white/20 px-2 py-1 rounded-full">
                  <X className="h-3 w-3" />
                  5s
                </span>
              </div>

              <div className="space-y-3 my-auto">
                <div className="w-full aspect-square max-h-48 rounded-2xl overflow-hidden bg-zinc-800 border border-white/10 flex items-center justify-center">
                  {imageUrl ? (
                    isVideoCreative ? (
                      <video
                        src={imageUrl}
                        autoPlay
                        muted
                        loop
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={imageUrl}
                        alt="Pop-up preview"
                        className="w-full h-full object-cover"
                      />
                    )
                  ) : (
                    <span className="text-[10px] font-bold text-white/60 px-4 text-center">
                      Upload image or video (max 45s) for Fullscreen Pop-up
                    </span>
                  )}
                </div>
                <div className="space-y-1 text-center">
                  <p className="font-black text-sm leading-tight">{previewTitle}</p>
                  <p className="text-[11px] text-white/80 leading-snug line-clamp-3">
                    {previewDesc}
                  </p>
                </div>
              </div>

              <div className="w-full bg-primary text-white py-2.5 rounded-xl text-center text-xs font-black uppercase tracking-wide flex items-center justify-center gap-1 shadow-lg">
                {previewBtn}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </div>
            </div>
          )}
        </div>
      </div>

      {hasPopup && effectiveMode === "popup" && (
        <div className="flex items-center gap-2 text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-xl px-3 py-2">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            Fullscreen Pop-up Ads never appear inside ViMore — they are served strictly via API to partner apps.
          </span>
        </div>
      )}
    </div>
  );
}

const JS_SDK_SNIPPET = `// ViMore Ads Network Integration (AudioWave, TicketLIB, MTL RTC, Hevulex, Custom Apps)
const API_BASE = "https://vimore.cfd";

// 1. Fetch next Pop-up or Push ad (type=popup | push)
const res = await fetch(\`\${API_BASE}/api/ads/next?type=popup&app=AudioWave&user_id=123\`);
const data = await res.json();

if (data.ad) {
  const { ad_id, title, description, image_url, button_text, destination_url, show_after_sec, close_after_sec } = data.ad;

  // 2. Wait show_after_sec before rendering; show [X] close after close_after_sec (min 5s)
  // 3. Once visible for >= 3 seconds, record a view (deduped 1/hour):
  await fetch(\`\${API_BASE}/api/ads/view\`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ad_id, app_name: "AudioWave", user_id: "123", device_id: "dev_abc", shown_for_sec: 3 })
  });

  // 4. When user taps CTA, record click then open destination_url:
  await fetch(\`\${API_BASE}/api/ads/click\`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ad_id, app_name: "AudioWave", user_id: "123", device_id: "dev_abc" })
  });
}`;

export function DeveloperAdsApiCard() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const endpoints = [
    {
      key: "next_popup",
      method: "GET",
      url: "https://vimore.cfd/api/ads/next?type=popup&app=AudioWave&user_id=123",
      desc: "Returns next fullscreen pop-up ad for partner apps (returns { ad: null } if none or if app=ViMore).",
    },
    {
      key: "next_push",
      method: "GET",
      url: "https://vimore.cfd/api/ads/next?type=push&app=TicketLIB&user_id=123",
      desc: "Returns next in-app push notification ad matching target app.",
    },
    {
      key: "view",
      method: "POST",
      url: "https://vimore.cfd/api/ads/view",
      desc: "Body: { ad_id, app_name, user_id, device_id, shown_for_sec } — counts only when shown_for_sec >= 3 (1/hour per user/device).",
    },
    {
      key: "click",
      method: "POST",
      url: "https://vimore.cfd/api/ads/click",
      desc: "Body: { ad_id, app_name, user_id, device_id } — 1 click/hour dedupe + anti-bot 20 clicks/min cap.",
    },
    {
      key: "stats",
      method: "GET",
      url: "https://vimore.cfd/api/ads/stats?ad_id=YOUR_AD_ID",
      desc: "Authenticated advertiser endpoint returning total_views, total_clicks, views_by_app, clicks_by_app, and CTR.",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-card border border-primary/10 rounded-[2rem] overflow-hidden shadow-sm">
        <div className="bg-primary/5 border-b border-primary/10 px-6 py-4 flex items-center gap-2.5">
          <Code2 className="h-5 w-5 text-primary" />
          <div>
            <h3 className="font-black italic uppercase tracking-tighter text-base">
              ViMore Ads Network API
            </h3>
            <p className="text-[10px] text-muted-foreground font-bold">
              Ready for AudioWave, TicketLIB, MTL RTC Dashboard, Hevulex Portal &amp; custom apps
            </p>
          </div>
        </div>

        <div className="p-5 space-y-3">
          {endpoints.map((ep) => (
            <div
              key={ep.key}
              className="rounded-2xl bg-secondary/20 border border-primary/10 p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[9px] font-black uppercase bg-primary text-white px-2 py-0.5 rounded">
                    {ep.method}
                  </span>
                  <code className="text-[11px] font-mono font-bold truncate text-foreground">
                    {ep.url}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(ep.key, ep.url)}
                  className="h-7 px-2.5 rounded-lg bg-white dark:bg-card border border-border text-[10px] font-black flex items-center gap-1 shrink-0 hover:text-primary"
                >
                  {copiedKey === ep.key ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug">
                {ep.desc}
              </p>
            </div>
          ))}

          <div className="rounded-2xl bg-zinc-950 text-zinc-100 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
                JavaScript Integration Example
              </span>
              <button
                type="button"
                onClick={() => copyText("snippet", JS_SDK_SNIPPET)}
                className="text-[10px] font-black uppercase tracking-wide text-primary hover:underline flex items-center gap-1"
              >
                {copiedKey === "snippet" ? (
                  <>
                    <Check className="h-3 w-3" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Copy Snippet
                  </>
                )}
              </button>
            </div>
            <pre className="text-[11px] font-mono overflow-x-auto leading-relaxed text-zinc-200">
              {JS_SDK_SNIPPET}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
