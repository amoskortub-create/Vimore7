'use client';

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { safeJson } from '@/lib/utils';
import { isCampaignActiveAndValid } from '@/lib/ad-placement';

export type DownloadAdSurface = 'single' | 'album' | 'reel' | 'photo' | 'video' | 'apk';

interface AdPortalContextType {
  isAdPortalOpen: boolean;
  adDuration: number;
  publicCampaigns: any[];
  triggerDownloadWithAd: (surface: DownloadAdSurface, task: () => Promise<void> | void) => void;
  onAdComplete: () => void;
  closeAdPortal: () => void;
  triggerHaptic: (intensity?: number) => void;
  refreshPublicCampaigns: () => Promise<void>;
}

const AdPortalContext = createContext<AdPortalContextType | undefined>(undefined);

export function AdPortalProvider({ children }: { children: React.ReactNode }) {
  const [isAdPortalOpen, setIsAdPortalOpen] = useState(false);
  const [publicCampaigns, setPublicCampaigns] = useState<any[]>([]);
  const pendingTaskRef = useRef<(() => Promise<void> | void) | null>(null);

  const refreshPublicCampaigns = useCallback(async () => {
    try {
      const res = await fetch('/api/advertise/active', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await safeJson<{ ok?: boolean; campaigns?: any[] }>(res, {});
      if (Array.isArray(data.campaigns)) {
        setPublicCampaigns(data.campaigns.filter((c) => isCampaignActiveAndValid(c)));
      }
    } catch {
      /* ignore network hiccups */
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshPublicCampaigns();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [refreshPublicCampaigns]);

  const triggerHaptic = useCallback((intensity = 10) => {
    if (typeof window !== 'undefined' && window.navigator?.vibrate) {
      try {
        window.navigator.vibrate(intensity);
      } catch {
        /* ignore */
      }
    }
  }, []);

  const triggerDownloadWithAd = useCallback(
    (_surface: DownloadAdSurface, task: () => Promise<void> | void) => {
      pendingTaskRef.current = task;
      setIsAdPortalOpen(true);
      void refreshPublicCampaigns();
    },
    [refreshPublicCampaigns]
  );

  const onAdComplete = useCallback(() => {
    setIsAdPortalOpen(false);
    const task = pendingTaskRef.current;
    pendingTaskRef.current = null;
    if (task) {
      void Promise.resolve(task()).catch(() => {});
    }
  }, []);

  const closeAdPortal = useCallback(() => {
    setIsAdPortalOpen(false);
    pendingTaskRef.current = null;
  }, []);

  return (
    <AdPortalContext.Provider
      value={{
        isAdPortalOpen,
        adDuration: 15,
        publicCampaigns,
        triggerDownloadWithAd,
        onAdComplete,
        closeAdPortal,
        triggerHaptic,
        refreshPublicCampaigns,
      }}
    >
      {children}
    </AdPortalContext.Provider>
  );
}

export function useAdPortal() {
  const ctx = useContext(AdPortalContext);
  if (!ctx) throw new Error('useAdPortal must be used within an AdPortalProvider');
  return ctx;
}
