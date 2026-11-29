'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { client, COL, DATABASE_ID } from '@/lib/appwrite';
import { authFetch } from '@/lib/auth-fetch';
import { usePosts } from '@/context/PostContext';
import { MIN_LIVE_FOLLOWERS } from '@/lib/live-utils';

export interface LiveStreamDoc {
  $id: string;
  $createdAt?: string;
  room_name: string;
  host_id: string;
  host_username: string;
  host_name: string;
  host_avatar: string;
  host_verified?: boolean;
  title: string;
  category: string;
  description?: string;
  cover_file_id?: string;
  cover_url?: string;
  status: 'LIVE' | 'ENDED' | 'TERMINATED';
  viewer_count: number;
  peak_viewers: number;
  total_likes: number;
  total_gifts: number;
  total_credits_earned: number;
  new_followers_count?: number;
  slow_mode_seconds?: number;
  profanity_filter?: boolean;
  save_replay?: boolean;
  low_bandwidth_mode?: boolean;
  pk_partner_live_id?: string;
  pk_partner_host_id?: string;
  pk_partner_username?: string;
  pk_partner_name?: string;
  pk_partner_avatar?: string;
  pk_status?: string;
  pk_started_at?: string;
  pk_ends_at?: string;
  pk_host_score?: number;
  pk_partner_score?: number;
  active_poll_json?: string;
  active_qa_json?: string;
  pinned_comment_id?: string;
  started_at?: string;
  ended_at?: string;
}

export interface LiveEligibility {
  canGoLive: boolean;
  isBannedFromLive: boolean;
  followerCount: number;
  minFollowers: number;
  isSuperAdmin: boolean;
  testingEnabled: boolean;
  isBypassedUser: boolean;
  reason: string;
  message: string;
}

interface LiveContextValue {
  activeLives: LiveStreamDoc[];
  isLoadingLives: boolean;
  eligibility: LiveEligibility | null;
  isGoLiveModalOpen: boolean;
  lockedGateMessage: string | null;
  refreshActiveLives: () => Promise<void>;
  refreshEligibility: () => Promise<LiveEligibility | null>;
  openGoLiveFlow: () => Promise<void>;
  closeGoLiveModal: () => void;
  dismissGatePopup: () => void;
  getLiveForUsername: (username?: string | null) => LiveStreamDoc | undefined;
  getLiveForUserId: (userId?: string | null) => LiveStreamDoc | undefined;
  followedActiveLives: LiveStreamDoc[];
}

const LiveContext = createContext<LiveContextValue | null>(null);

export function LiveProvider({ children }: { children: ReactNode }) {
  const { currentUser, followingUsernames, isFollowing } = usePosts();
  const router = useRouter();
  const [activeLives, setActiveLives] = useState<LiveStreamDoc[]>([]);
  const [isLoadingLives, setIsLoadingLives] = useState(true);
  const [eligibility, setEligibility] = useState<LiveEligibility | null>(null);
  const [isGoLiveModalOpen, setIsGoLiveModalOpen] = useState(false);
  const [lockedGateMessage, setLockedGateMessage] = useState<string | null>(null);

  const refreshActiveLives = useCallback(async () => {
    try {
      const res = await fetch('/api/live/active', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.lives)) {
        setActiveLives(data.lives);
      }
    } catch {
      // keep previous list on transient network failure
    } finally {
      setIsLoadingLives(false);
    }
  }, []);

  const refreshEligibility = useCallback(async (): Promise<LiveEligibility | null> => {
    if (!currentUser?.$id) return null;
    try {
      const res = await authFetch('/api/live/eligibility', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        const next: LiveEligibility = {
          canGoLive: Boolean(data.canGoLive),
          isBannedFromLive: Boolean(data.isBannedFromLive),
          followerCount: Number(data.followerCount || 0),
          minFollowers: Number(data.minFollowers || MIN_LIVE_FOLLOWERS),
          isSuperAdmin: Boolean(data.isSuperAdmin),
          testingEnabled: Boolean(data.testingEnabled),
          isBypassedUser: Boolean(data.isBypassedUser),
          reason: String(data.reason || ''),
          message: String(data.message || ''),
        };
        setEligibility(next);
        return next;
      }
    } catch {}
    return null;
  }, [currentUser?.$id]);

  useEffect(() => {
    void refreshActiveLives();
    const timer = window.setInterval(() => {
      void refreshActiveLives();
    }, 20_000);

    let unsub: (() => void) | undefined;
    try {
      unsub = client.subscribe(
        `databases.${DATABASE_ID}.collections.${COL.LIVES}.documents`,
        () => {
          void refreshActiveLives();
        }
      );
    } catch {}

    return () => {
      window.clearInterval(timer);
      unsub?.();
    };
  }, [refreshActiveLives]);

  useEffect(() => {
    if (currentUser?.$id) {
      void refreshEligibility();
    } else {
      setEligibility(null);
    }
  }, [currentUser?.$id, refreshEligibility]);

  const openGoLiveFlow = useCallback(async () => {
    if (!currentUser?.$id) {
      router.push('/login');
      return;
    }
    const fresh = await refreshEligibility();
    const check = fresh ?? eligibility;
    if (check && !check.canGoLive) {
      setLockedGateMessage(
        check.isBannedFromLive
          ? check.message
          : 'You need 1,000 followers to go LIVE. Keep posting to grow!'
      );
      return;
    }
    setIsGoLiveModalOpen(true);
  }, [currentUser?.$id, eligibility, refreshEligibility, router]);

  const getLiveForUsername = useCallback(
    (username?: string | null) => {
      if (!username) return undefined;
      const clean = username.toLowerCase().replace(/^@/, '');
      return activeLives.find(
        (l) => l.status === 'LIVE' && l.host_username.toLowerCase() === clean
      );
    },
    [activeLives]
  );

  const getLiveForUserId = useCallback(
    (userId?: string | null) => {
      if (!userId) return undefined;
      return activeLives.find((l) => l.status === 'LIVE' && l.host_id === userId);
    },
    [activeLives]
  );

  const followedActiveLives = useMemo(() => {
    return activeLives.filter(
      (l) =>
        l.status === 'LIVE' &&
        l.host_id !== currentUser?.$id &&
        (followingUsernames.has(l.host_username) || isFollowing(l.host_username))
    );
  }, [activeLives, currentUser?.$id, followingUsernames, isFollowing]);

  return (
    <LiveContext.Provider
      value={{
        activeLives,
        isLoadingLives,
        eligibility,
        isGoLiveModalOpen,
        lockedGateMessage,
        refreshActiveLives,
        refreshEligibility,
        openGoLiveFlow,
        closeGoLiveModal: () => setIsGoLiveModalOpen(false),
        dismissGatePopup: () => setLockedGateMessage(null),
        getLiveForUsername,
        getLiveForUserId,
        followedActiveLives,
      }}
    >
      {children}
    </LiveContext.Provider>
  );
}

export function useLive() {
  const ctx = useContext(LiveContext);
  if (!ctx) {
    throw new Error('useLive must be used within a LiveProvider');
  }
  return ctx;
}
