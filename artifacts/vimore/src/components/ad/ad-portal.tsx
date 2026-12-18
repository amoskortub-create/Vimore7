'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useAdPortal } from '@/context/AdPortalContext';
import { usePosts } from '@/context/PostContext';
import { useNetwork } from '@/context/NetworkContext';
import {
  isCampaignActiveAndValid,
  isCampaignVideo,
  matchesAdPlacement,
  pickNextFairRandomCampaign,
} from '@/lib/ad-placement';
import { Zap, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sanitizeSafeHref } from '@/lib/utils';

export function AdPortal() {
  const {
    isAdPortalOpen,
    adDuration,
    publicCampaigns,
    onAdComplete,
    closeAdPortal,
    triggerHaptic,
    refreshPublicCampaigns,
  } = useAdPortal();
  const { campaigns, currentUser, recordCampaignImpression, recordCampaignClick } = usePosts();
  const { tier } = useNetwork();
  const [timeLeft, setTimeLeft] = useState(adDuration);
  const [selectedCampaign, setSelectedCampaign] = useState<any | null>(null);
  const trackedImpressionRef = useRef<string | null>(null);
  const wasOpenRef = useRef(false);

  const downloadCampaigns = useMemo(() => {
    const byId = new Map<string, any>();
    for (const c of [...(publicCampaigns || []), ...(campaigns || [])]) {
      if (!c?.$id) continue;
      if (!isCampaignActiveAndValid(c)) continue;
      if (!matchesAdPlacement(c, 'download')) continue;
      if (!byId.has(c.$id)) {
        byId.set(c.$id, c);
      }
    }
    return Array.from(byId.values());
  }, [campaigns, publicCampaigns]);

  useEffect(() => {
    if (isAdPortalOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      refreshPublicCampaigns();
      setSelectedCampaign(pickNextFairRandomCampaign(downloadCampaigns, 'download'));
    } else if (!isAdPortalOpen) {
      wasOpenRef.current = false;
      setSelectedCampaign(null);
      trackedImpressionRef.current = null;
    }
  }, [isAdPortalOpen, downloadCampaigns, refreshPublicCampaigns]);

  // If publicCampaigns arrive slightly after opening and nothing was selected yet, pick one randomly
  useEffect(() => {
    if (isAdPortalOpen && !selectedCampaign && downloadCampaigns.length > 0) {
      setSelectedCampaign(pickNextFairRandomCampaign(downloadCampaigns, 'download'));
    }
  }, [isAdPortalOpen, selectedCampaign, downloadCampaigns]);

  const trackPublicMetric = (campaignId: string, event: 'impression' | 'click') => {
    fetch('/api/advertise/active', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaignId, event }),
    }).catch(() => {});
  };

  useEffect(() => {
    if (isAdPortalOpen && selectedCampaign && trackedImpressionRef.current !== selectedCampaign.$id) {
      trackedImpressionRef.current = selectedCampaign.$id;
      if (currentUser) {
        recordCampaignImpression(selectedCampaign.$id);
      } else {
        trackPublicMetric(selectedCampaign.$id, 'impression');
      }
    }
  }, [isAdPortalOpen, selectedCampaign, currentUser, recordCampaignImpression]);

  useEffect(() => {
    if (!isAdPortalOpen) return;
    setTimeLeft(adDuration);
    const timer = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isAdPortalOpen, adDuration]);

  if (!isAdPortalOpen) return null;

  const progressPct = Math.min(100, Math.max(0, ((adDuration - timeLeft) / adDuration) * 100));

  return (
    <div className="fixed inset-0 z-[1000] bg-black/97 backdrop-blur-3xl flex flex-col animate-in fade-in duration-500 overflow-hidden">
      <div className="absolute inset-0 pointer-events-none opacity-20 overflow-hidden">
        <div className="absolute top-1/4 left-1/4 w-[600px] h-[600px] bg-primary/30 blur-[150px] rounded-full animate-pulse" />
        <div className="absolute bottom-1/4 right-1/4 w-[500px] h-[500px] bg-accent/30 blur-[150px] rounded-full animate-pulse delay-1000" />
      </div>

      <header className="h-20 px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0 relative z-[1010] bg-black/60 border-b border-white/5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-full bg-primary/20 flex items-center justify-center text-primary border border-primary/20 shrink-0">
            <Zap className="h-5 w-5 animate-pulse" />
          </div>
          <div className="flex flex-col min-w-0">
            <h2 className="text-sm font-black italic uppercase tracking-widest text-white">Sponsored</h2>
            <span className="text-[10px] font-bold text-white/50 uppercase tracking-widest truncate">
              {timeLeft > 0
                ? `ViMore Ad — Download unlocks in ${timeLeft}s`
                : 'Ad complete — Tap Download Now to save'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {timeLeft === 0 && (
            <Button
              type="button"
              className="bg-emerald-500 hover:bg-emerald-400 text-black font-black uppercase text-[10px] tracking-widest rounded-full px-5 h-10 shadow-lg shadow-emerald-500/30 animate-in zoom-in duration-300"
              onClick={() => {
                triggerHaptic(30);
                onAdComplete();
              }}
            >
              Download Now
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Cancel download"
            className="text-white/60 hover:text-white bg-white/10 rounded-full h-9 w-9"
            onClick={() => {
              triggerHaptic(10);
              closeAdPortal();
            }}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      <main className="flex-1 relative flex flex-col items-center justify-center overflow-hidden">
        {selectedCampaign ? (
          <div className="relative w-full h-full flex flex-col">
            <div className="flex-1 relative overflow-hidden">
              {isCampaignVideo(selectedCampaign) && selectedCampaign.media_url ? (
                <video
                  src={selectedCampaign.media_url}
                  className="w-full h-full object-contain"
                  autoPlay
                  muted={false}
                  loop={tier !== 'lite'}
                  playsInline
                />
              ) : selectedCampaign.media_url ? (
                <div className="relative w-full h-full">
                  <img
                    src={selectedCampaign.media_url}
                    alt={selectedCampaign.title || 'Sponsored'}
                    onError={() => {
                      console.error('Image failed to load', {
                        campaignId: selectedCampaign.$id,
                        url: selectedCampaign.media_url,
                      });
                    }}
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/20 to-accent/10">
                  <Zap className="h-24 w-24 text-primary/30 animate-pulse" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />
            </div>

            <div className="p-6 sm:p-8 space-y-4 bg-black/80 relative z-10">
              <div className="space-y-1">
                <h3 className="text-xl sm:text-2xl font-black italic uppercase tracking-tighter text-white leading-tight">
                  {selectedCampaign.title}
                </h3>
                {selectedCampaign.content && (
                  <p className="text-sm text-white/70 leading-relaxed line-clamp-3">{selectedCampaign.content}</p>
                )}
              </div>
              {(() => {
                const safeActionUrl = sanitizeSafeHref(selectedCampaign.action_url, true);
                if (!safeActionUrl) return null;
                return (
                  <a
                    href={safeActionUrl}
                    target={safeActionUrl.startsWith('http') ? '_blank' : '_self'}
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (currentUser) {
                        recordCampaignClick(selectedCampaign.$id);
                      } else {
                        trackPublicMetric(selectedCampaign.$id, 'click');
                      }
                    }}
                    className="inline-flex items-center gap-2 bg-primary text-white font-black uppercase text-[11px] tracking-widest px-6 py-3 rounded-full shadow-lg hover:bg-primary/90 active:scale-95 transition-all"
                  >
                    {selectedCampaign.action_label || 'Learn More'}
                  </a>
                );
              })()}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-6 text-center p-12">
            <div className="h-24 w-24 bg-primary/10 rounded-3xl flex items-center justify-center border border-primary/20">
              <Zap className="h-12 w-12 text-primary animate-pulse" />
            </div>
            <div className="space-y-2">
              <h3 className="text-2xl font-black italic uppercase tracking-tighter text-white">
                {timeLeft > 0 ? 'Preparing Download' : 'Download Ready'}
              </h3>
              <p className="text-sm text-white/50">
                {timeLeft > 0
                  ? `Your download will be ready in ${timeLeft}s`
                  : 'Your file is unlocked and ready to save.'}
              </p>
            </div>
            {timeLeft === 0 && (
              <Button
                type="button"
                className="bg-emerald-500 hover:bg-emerald-400 text-black font-black uppercase text-xs tracking-widest rounded-full px-8 h-12 shadow-xl shadow-emerald-500/30"
                onClick={() => {
                  triggerHaptic(30);
                  onAdComplete();
                }}
              >
                Download Now
              </Button>
            )}
          </div>
        )}
      </main>

      <footer className="h-16 px-6 flex items-center justify-center bg-black/60 border-t border-white/5 shrink-0 relative z-[1010]">
        {timeLeft === 0 ? (
          <Button
            type="button"
            className="w-full max-w-sm h-11 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black font-black uppercase text-xs tracking-widest shadow-lg shadow-emerald-500/25"
            onClick={() => {
              triggerHaptic(30);
              onAdComplete();
            }}
          >
            Download Now
          </Button>
        ) : (
          <div className="w-full max-w-xs bg-white/10 rounded-full h-1.5 overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-1000"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </footer>
    </div>
  );
}
