'use client';

import { useEffect, useState } from 'react';
import {
  Trophy,
  Eye,
  Gift,
  UserPlus,
  Clock,
  Film,
  Sparkles,
  Loader2,
  Trash2,
  Crown,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { authFetch } from '@/lib/auth-fetch';
import { uploadLargeViaClient } from '@/lib/upload';
import Link from 'next/link';
import { BUCKET, isMediaUrl } from '@/lib/appwrite';
import { useToast } from '@/hooks/use-toast';
import { formatLiveClock, MAX_REPLAY_DURATION_SEC, type LiveTopGifter } from '@/lib/live-utils';
import { cn } from '@/lib/utils';

export interface RecordedChunk {
  blob: Blob;
  startSec: number;
  endSec: number;
}

export interface LiveEndAnalytics {
  durationSec: number;
  peakViewers: number;
  totalLikes: number;
  totalGifts: number;
  totalCreditsEarned: number;
  newFollowers: number;
  topGifters: LiveTopGifter[];
  exceeds10Min: boolean;
  best10MinWindow: { startSec: number; endSec: number; giftCredits: number };
  replayPostId?: string;
  recordingMode?: string;
}

interface LiveEndSummaryModalProps {
  liveId: string;
  title: string;
  saveReplayEnabled: boolean;
  analytics: LiveEndAnalytics;
  recordedChunks: RecordedChunk[];
  onDone: () => void;
}

type ClipChoice = 'first_10' | 'last_10' | 'best_gifts_10';

export function LiveEndSummaryModal({
  liveId,
  title,
  saveReplayEnabled,
  analytics,
  recordedChunks,
  onDone,
}: LiveEndSummaryModalProps) {
  const { toast } = useToast();
  const [selectedClip, setSelectedClip] = useState<ClipChoice>('best_gifts_10');
  const [isSaving, setIsSaving] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [savedPostId, setSavedPostId] = useState<string | null>(
    analytics.replayPostId ? String(analytics.replayPostId) : null
  );
  const [serverPolling, setServerPolling] = useState(
    Boolean(saveReplayEnabled && !analytics.replayPostId && recordedChunks.length === 0)
  );

  const hasRecording = recordedChunks.length > 0;
  const exceeds10Min = analytics.exceeds10Min || analytics.durationSec > MAX_REPLAY_DURATION_SEC;

  // Poll /api/live/state for server-side MTL RTC recording webhook completion
  useEffect(() => {
    if (!saveReplayEnabled || savedPostId || hasRecording) {
      setServerPolling(false);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 14;

    const checkReplay = async () => {
      attempts += 1;
      try {
        const res = await authFetch(`/api/live/state?liveId=${encodeURIComponent(liveId)}`, {
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        const postId = data?.live?.replay_post_id ? String(data.live.replay_post_id) : '';
        if (!cancelled && postId) {
          setSavedPostId(postId);
          setServerPolling(false);
          return true;
        }
        if (!cancelled && data?.live?.replay_clip_mode === 'discarded') {
          setServerPolling(false);
          return true;
        }
      } catch {}
      if (!cancelled && attempts >= maxAttempts) {
        setServerPolling(false);
        return true;
      }
      return false;
    };

    const interval = window.setInterval(async () => {
      const done = await checkReplay();
      if (done) window.clearInterval(interval);
    }, 2500);

    void checkReplay();
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [hasRecording, liveId, saveReplayEnabled, savedPostId]);

  const [autoSaveTriggered, setAutoSaveTriggered] = useState(false);

  const extractClipBlob = (mode: ClipChoice | 'full'): { blob: Blob; durationSec: number } | null => {
    if (!recordedChunks.length) return null;

    if (!exceeds10Min || mode === 'full') {
      const merged = new Blob(recordedChunks.map((c) => c.blob), {
        type: recordedChunks[0].blob.type || 'video/webm',
      });
      return {
        blob: merged,
        durationSec: Math.min(MAX_REPLAY_DURATION_SEC, Math.max(1, analytics.durationSec)),
      };
    }

    let winStart = 0;
    let winEnd = MAX_REPLAY_DURATION_SEC;
    if (mode === 'last_10') {
      winEnd = analytics.durationSec;
      winStart = Math.max(0, analytics.durationSec - MAX_REPLAY_DURATION_SEC);
    } else if (mode === 'best_gifts_10') {
      winStart = analytics.best10MinWindow.startSec;
      winEnd = Math.min(analytics.durationSec, winStart + MAX_REPLAY_DURATION_SEC);
    }

    // Always keep the initialization header chunk (chunk 0) so the WebM container remains playable,
    // plus chunks falling inside the selected <= 10 minute window.
    const selected = recordedChunks.filter(
      (c, idx) => idx === 0 || (c.endSec >= winStart && c.startSec <= winEnd)
    );
    const merged = new Blob(selected.map((c) => c.blob), {
      type: recordedChunks[0].blob.type || 'video/webm',
    });
    return {
      blob: merged,
      durationSec: Math.min(MAX_REPLAY_DURATION_SEC, Math.max(1, Math.round(winEnd - winStart))),
    };
  };

  const handleSaveReplay = async () => {
    if (!saveReplayEnabled || !hasRecording || isSaving || savedPostId) {
      return;
    }
    setIsSaving(true);
    try {
      const modeToUse: ClipChoice | 'full' = exceeds10Min ? selectedClip : 'full';
      const extracted = extractClipBlob(modeToUse);
      if (!extracted || extracted.blob.size === 0) {
        return;
      }

      const mimeType = extracted.blob.type || 'video/webm';
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const file = new File(
        [extracted.blob],
        `vimore-live-replay-${liveId}.${ext}`,
        { type: mimeType }
      );

      const fileId = await uploadLargeViaClient(file, BUCKET.REEL_MEDIA, undefined, {
        onProgress: (p) => setUploadPct(Math.round(p * 100)),
      });

      const res = await authFetch('/api/live/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          liveId,
          videoFileId: fileId,
          duration: Math.min(MAX_REPLAY_DURATION_SEC, extracted.durationSec),
          clipMode: modeToUse,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not save replay');

      // Wipe in-memory chunks immediately after saving the <=10m version
      recordedChunks.length = 0;
      setSavedPostId(data.postId);
      toast({
        title: 'LIVE Replay Saved',
        description: `[LIVE REPLAY] ${title} posted to your Profile & Reels (${formatLiveClock(extracted.durationSec)}).`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Replay Save Failed',
        description: err?.message || 'Could not publish replay clip.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Automatically save <= 10-minute replays as a Reel immediately when the stream ends
  useEffect(() => {
    if (
      !saveReplayEnabled ||
      savedPostId ||
      !hasRecording ||
      exceeds10Min ||
      autoSaveTriggered ||
      isSaving
    ) {
      return;
    }
    setAutoSaveTriggered(true);
    const timer = window.setTimeout(() => {
      void handleSaveReplay();
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveReplayEnabled, savedPostId, hasRecording, exceeds10Min, autoSaveTriggered]);

  const handleDiscard = async () => {
    recordedChunks.length = 0;
    await authFetch('/api/live/replay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ liveId, clipMode: 'discard' }),
    }).catch(() => {});
    onDone();
  };

  return (
    <div className="fixed inset-0 z-[180] flex items-center justify-center bg-[#06070c]/95 p-4 text-white backdrop-blur-xl overflow-y-auto">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#10131e] p-6 shadow-2xl space-y-5 my-auto">
        <div className="text-center space-y-1">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-rose-400">
            LIVE Ended
          </span>
          <h2 className="text-2xl font-black italic uppercase tracking-tight">
            Stream Summary
          </h2>
          <p className="text-xs text-white/60 truncate">{title}</p>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
              <Clock className="h-3.5 w-3.5 text-sky-400" /> Duration
            </p>
            <p className="mt-1 text-xl font-black tabular-nums">
              {formatLiveClock(analytics.durationSec)}
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
              <Eye className="h-3.5 w-3.5 text-rose-400" /> Peak Viewers
            </p>
            <p className="mt-1 text-xl font-black tabular-nums">
              {analytics.peakViewers.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
              <Gift className="h-3.5 w-3.5 text-amber-400" /> Gifts & Credits
            </p>
            <p className="mt-1 text-xl font-black tabular-nums">
              {analytics.totalGifts} · +{analytics.totalCreditsEarned} C
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 p-3.5 border border-white/10">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
              <UserPlus className="h-3.5 w-3.5 text-emerald-400" /> New Followers
            </p>
            <p className="mt-1 text-xl font-black tabular-nums">
              +{analytics.newFollowers}
            </p>
          </div>
        </div>

        {/* Top 3 Gifters */}
        {analytics.topGifters.length > 0 && (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 space-y-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-amber-300">
              <Trophy className="h-3.5 w-3.5" /> Top Supporters
            </p>
            <div className="space-y-2">
              {analytics.topGifters.map((g, i) => (
                <div key={g.userId} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Crown
                      className={cn(
                        'h-4 w-4 shrink-0',
                        i === 0 ? 'text-amber-400' : i === 1 ? 'text-slate-300' : 'text-amber-700'
                      )}
                    />
                    <Avatar className="h-7 w-7">
                      {isMediaUrl(g.avatar) && <AvatarImage src={g.avatar} />}
                      <AvatarFallback>{g.name?.[0] || 'G'}</AvatarFallback>
                    </Avatar>
                    <span className="truncate font-bold">{g.name}</span>
                  </div>
                  <span className="shrink-0 font-black text-cyan-300 tabular-nums">
                    {g.totalCredits} C
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Strict <= 10-min Replay Section */}
        {savedPostId ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center space-y-2">
            <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400" />
            <p className="text-sm font-black">Replay Published to Profile &amp; Reels!</p>
            <p className="text-xs text-white/70">
              Title: [LIVE REPLAY] {title}
            </p>
            <div className="mt-2 flex gap-2">
              <Link href="/profile" className="flex-1">
                <Button variant="outline" className="h-11 w-full rounded-xl border-white/15 bg-white/10 font-bold text-white hover:bg-white/20">
                  View on Profile
                </Button>
              </Link>
              <Button onClick={onDone} className="h-11 flex-1 rounded-xl font-black uppercase">
                Done
              </Button>
            </div>
          </div>
        ) : !saveReplayEnabled ? (
          <div className="space-y-3">
            <p className="text-center text-xs text-white/50">
              Save Replay was turned OFF — no recording saved.
            </p>
            <Button onClick={onDone} className="h-12 w-full rounded-2xl font-black uppercase tracking-wider">
              Back to ViMore
            </Button>
          </div>
        ) : !hasRecording ? (
          <div className="space-y-3 rounded-2xl border border-cyan-500/20 bg-cyan-500/5 p-4 text-center">
            <div className="flex items-center justify-center gap-2 text-cyan-300">
              {serverPolling ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Film className="h-4 w-4" />
              )}
              <p className="text-xs font-black uppercase tracking-wider">
                {serverPolling
                  ? 'Saving LIVE Replay (Max 10 Mins)...'
                  : 'LIVE Replay Queued (Max 10 Mins)'}
              </p>
            </div>
            <p className="text-[11px] text-white/65 leading-relaxed">
              {serverPolling
                ? 'Receiving your finished MP4 clip from MTL RTC and publishing it to your Reels.'
                : 'Your up-to-10-min replay will auto-post as a Reel on your profile as soon as MTL RTC finishes forwarding it.'}
            </p>
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleDiscard()}
                className="h-11 rounded-xl border-white/10 bg-white/5 text-white/80 hover:bg-white/10"
              >
                <Trash2 className="mr-1.5 h-4 w-4" /> Discard
              </Button>
              <Button
                type="button"
                onClick={onDone}
                className="h-11 flex-1 rounded-xl bg-rose-600 font-black uppercase tracking-wider text-white hover:bg-rose-500"
              >
                {serverPolling ? 'Save in Background' : 'Back to ViMore'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-cyan-500/20 bg-cyan-500/5 p-4">
            <div className="flex items-center gap-2">
              <Film className="h-4 w-4 text-cyan-400" />
              <p className="text-xs font-black uppercase tracking-wider text-cyan-300">
                {exceeds10Min
                  ? 'Select Which 10-Min Clip to Save'
                  : 'Save Replay Clip (Up to 10 Mins)'}
              </p>
            </div>
            <p className="text-[11px] text-white/60">
              {exceeds10Min
                ? 'Replays are capped at 10 minutes max to save space. Full raw recording is never kept.'
                : `Your LIVE was ${formatLiveClock(analytics.durationSec)} (within 10 mins) and will save as "[LIVE REPLAY] ${title}".`}
            </p>

            {exceeds10Min && (
              <div className="space-y-2">
                {[
                  {
                    id: 'best_gifts_10' as const,
                    label: 'Best 10 mins with most gifts',
                    sub: `${formatLiveClock(analytics.best10MinWindow.startSec)} – ${formatLiveClock(analytics.best10MinWindow.endSec)} (${analytics.best10MinWindow.giftCredits} C gifts)`,
                    icon: Sparkles,
                  },
                  {
                    id: 'first_10' as const,
                    label: 'First 10 mins',
                    sub: '00:00 – 10:00',
                    icon: Clock,
                  },
                  {
                    id: 'last_10' as const,
                    label: 'Last 10 mins',
                    sub: `${formatLiveClock(Math.max(0, analytics.durationSec - MAX_REPLAY_DURATION_SEC))} – ${formatLiveClock(analytics.durationSec)}`,
                    icon: Clock,
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedClip(opt.id)}
                    className={cn(
                      'w-full flex items-center justify-between rounded-xl border p-3 text-left transition-all',
                      selectedClip === opt.id
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                    )}
                  >
                    <div>
                      <p className="text-xs font-black">{opt.label}</p>
                      <p className="text-[10px] text-white/50">{opt.sub}</p>
                    </div>
                    <opt.icon className="h-4 w-4 text-cyan-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}

            {isSaving && (
              <div className="space-y-1.5">
                <Progress value={uploadPct} className="h-2" />
                <p className="text-center text-[10px] font-bold text-cyan-300">
                  Compressing & uploading 10-min replay... {uploadPct}%
                </p>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => void handleDiscard()}
                className="h-11 rounded-xl border-white/10 bg-white/5 text-white/80 hover:bg-white/10"
              >
                <Trash2 className="mr-1.5 h-4 w-4" /> Discard
              </Button>
              <Button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveReplay()}
                className="h-11 flex-1 rounded-xl bg-cyan-500 font-black uppercase tracking-wider text-black hover:bg-cyan-400"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  'Save Replay as Reel'
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
