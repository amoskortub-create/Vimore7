'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Radio,
  Sparkles,
  ImagePlus,
  Loader2,
  Users,
  Wifi,
  Film,
  X,
  Lock,
  Check,
  Video,
  Camera,
  RotateCcw,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { useLive } from '@/context/LiveContext';
import { usePosts } from '@/context/PostContext';
import { useNetwork } from '@/context/NetworkContext';
import { useToast } from '@/hooks/use-toast';
import { uploadLargeViaClient } from '@/lib/upload';
import { BUCKET, getFileUrl } from '@/lib/appwrite';
import { authFetch } from '@/lib/auth-fetch';
import { firePush } from '@/lib/push-fire';
import { LIVE_BEAUTY_FILTERS, LIVE_CATEGORIES } from '@/lib/live-utils';
import {
  clearPendingHostMediaStream,
  setPendingHostMediaStream,
} from '@/lib/live-media-handoff';
import {
  queryMediaPermissionState,
  requestMediaPermissionsAndStream,
  type MediaPermissionFailureReason,
} from '@/lib/media-permissions';
import { cn } from '@/lib/utils';

export function GoLiveModal() {
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const { tier } = useNetwork();
  const { currentUser } = usePosts();
  const {
    isGoLiveModalOpen,
    closeGoLiveModal,
    lockedGateMessage,
    dismissGatePopup,
    eligibility,
    refreshActiveLives,
  } = useLive();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(LIVE_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [saveReplay, setSaveReplay] = useState(true);
  const [lowBandwidth, setLowBandwidth] = useState(true);
  const [beautyFilter, setBeautyFilter] = useState<string>('none');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string>('');
  const [isStarting, setIsStarting] = useState(false);
  const [enteringLiveUrl, setEnteringLiveUrl] = useState<string | null>(null);

  const [permissionDeniedDetail, setPermissionDeniedDetail] = useState<string | null>(null);
  const [permissionFailureReason, setPermissionFailureReason] =
    useState<MediaPermissionFailureReason | null>(null);
  const [previewReady, setPreviewReady] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const handoffClaimedRef = useRef(false);

  useEffect(() => {
    if (tier === 'lite') {
      setLowBandwidth(true);
    }
  }, [tier]);

  const stopPreviewStream = useCallback(() => {
    if (previewStreamRef.current) {
      previewStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      previewStreamRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setPreviewReady(false);
  }, []);

  const attachPreviewStream = useCallback((stream: MediaStream) => {
    previewStreamRef.current = stream;
    setPreviewReady(true);
    setPermissionDeniedDetail(null);
    setPermissionFailureReason(null);
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = stream;
      previewVideoRef.current.play().catch(() => {});
    }
  }, []);

  const startPreviewStream = useCallback(async () => {
    const result = await requestMediaPermissionsAndStream({
      video: true,
      audio: true,
      facingMode: 'user',
      preferPortraitHd: true,
    });
    if (result.ok) {
      attachPreviewStream(result.stream);
      return;
    }
    setPreviewReady(false);
    setPermissionFailureReason(result.reason);
    setPermissionDeniedDetail(result.message);
  }, [attachPreviewStream]);

  // Close GoLiveModal cleanly once Next.js route actually enters the target /live/[host] page
  useEffect(() => {
    if (!enteringLiveUrl || !pathname) return;
    const expectedPath = enteringLiveUrl.split('?')[0];
    if (pathname === expectedPath || pathname.startsWith('/live/')) {
      setEnteringLiveUrl(null);
      closeGoLiveModal();
    }
  }, [closeGoLiveModal, enteringLiveUrl, pathname]);

  // Prefetch host live route while setup dialog is open for zero-lag transition
  useEffect(() => {
    if (!isGoLiveModalOpen || !currentUser) return;
    const hostSlug = currentUser.username || currentUser.$id;
    if (hostSlug) {
      router.prefetch(`/live/${encodeURIComponent(hostSlug)}`);
    }
  }, [currentUser, isGoLiveModalOpen, router]);

  // Auto-open preview ONLY when camera permission is already granted; otherwise wait for user tap so browser prompt works reliably
  useEffect(() => {
    if (!isGoLiveModalOpen) {
      if (!handoffClaimedRef.current) {
        stopPreviewStream();
      }
      handoffClaimedRef.current = false;
      setPermissionDeniedDetail(null);
      setPermissionFailureReason(null);
      setEnteringLiveUrl(null);
      return;
    }

    let cancelled = false;
    handoffClaimedRef.current = false;

    void queryMediaPermissionState('camera').then(async (camState) => {
      if (cancelled || camState !== 'granted') return;
      const micState = await queryMediaPermissionState('microphone');
      if (cancelled) return;
      const result = await requestMediaPermissionsAndStream({
        video: true,
        audio: micState === 'granted',
        facingMode: 'user',
        preferPortraitHd: true,
      });
      if (cancelled) {
        if (result.ok) result.stream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (result.ok) {
        attachPreviewStream(result.stream);
      } else {
        setPreviewReady(false);
      }
    });

    return () => {
      cancelled = true;
      if (!handoffClaimedRef.current) {
        stopPreviewStream();
      }
    };
  }, [attachPreviewStream, isGoLiveModalOpen, stopPreviewStream]);

  const handleCoverPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCoverPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const acquireCameraAndMic = async (): Promise<MediaStream | null> => {
    // Reuse an active video+audio preview stream obtained from the user's permission tap
    const existing = previewStreamRef.current;
    if (existing) {
      const hasLiveVideo = existing.getVideoTracks().some((t) => t.readyState === 'live');
      const hasLiveAudio = existing.getAudioTracks().some((t) => t.readyState === 'live');
      if (hasLiveVideo && hasLiveAudio) {
        setPermissionDeniedDetail(null);
        setPermissionFailureReason(null);
        return existing;
      }
    }

    // Request permissions immediately while user activation is active, then release old video-only preview if needed
    const result = await requestMediaPermissionsAndStream({
      video: true,
      audio: true,
      facingMode: 'user',
      preferPortraitHd: true,
    });

    if (result.ok) {
      if (existing && existing !== result.stream) {
        existing.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
      }
      attachPreviewStream(result.stream);
      return result.stream;
    }

    // If camera HAL was busy holding the video-only preview stream, stop it and retry once
    if (existing) {
      stopPreviewStream();
      const retry = await requestMediaPermissionsAndStream({
        video: true,
        audio: true,
        facingMode: 'user',
        preferPortraitHd: true,
      });
      if (retry.ok) {
        attachPreviewStream(retry.stream);
        return retry.stream;
      }
      setPermissionFailureReason(retry.reason);
      setPermissionDeniedDetail(retry.message);
      return null;
    }

    setPermissionFailureReason(result.reason);
    setPermissionDeniedDetail(result.message);
    return null;
  };

  const handleStartLive = async () => {
    if (!currentUser || isStarting) return;
    setIsStarting(true);

    let liveMediaStream: MediaStream | null = null;
    try {
      // STEP 1: MUST start Camera + Mic BEFORE creating LIVE in DB
      liveMediaStream = await acquireCameraAndMic();
      if (!liveMediaStream) {
        setIsStarting(false);
        return;
      }

      let coverFileId = '';
      if (coverFile) {
        coverFileId = await uploadLargeViaClient(coverFile, BUCKET.COVERS);
      }

      const res = await authFetch('/api/live/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || `${currentUser.name || currentUser.username} is LIVE`,
          category,
          description: description.trim(),
          coverFileId,
          coverUrl: coverFileId ? getFileUrl(BUCKET.COVERS, coverFileId) : undefined,
          saveReplay,
          lowBandwidthMode: lowBandwidth,
          profanityFilter: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.live?.$id) {
        throw new Error(data?.error || 'Could not start LIVE');
      }

      // Hand off active { video, audio } MediaStream directly to LiveHostScreen
      handoffClaimedRef.current = true;
      previewStreamRef.current = null;
      setPendingHostMediaStream(data.live.$id, liveMediaStream);

      // Save host bootstrap session so /live/[username] opens LiveHostScreen immediately
      try {
        sessionStorage.setItem(
          `vimore_live_bootstrap_${data.live.$id}`,
          JSON.stringify({
            hostId: data.live.host_id,
            token: data.token,
            serverUrl: data.serverUrl,
            beautyFilter,
            lowBandwidth,
            snapshot: data,
          })
        );
      } catch {}

      const hostSlug = String(data.live.host_username || currentUser.username || currentUser.$id);
      const targetUrl = `/live/${encodeURIComponent(hostSlug)}?liveId=${encodeURIComponent(data.live.$id)}`;

      // Push notification to followers: "[Name] is LIVE now!"
      if (Array.isArray(data.followerIds) && data.followerIds.length > 0) {
        firePush({
          userIds: data.followerIds.slice(0, 150),
          title: `${currentUser.name || currentUser.username} is LIVE now!`,
          body: title.trim() || 'Tap to join the stream on ViMore',
          url: `/live/${encodeURIComponent(hostSlug)}`,
          icon: currentUser.avatar || '/icons/icon-192.png',
          tag: `live_${data.live.$id}`,
        });
      }

      void refreshActiveLives();

      // Navigate FIRST while showing loading state inside modal; only fall back if still off /live/
      setEnteringLiveUrl(targetUrl);
      router.push(targetUrl);
      const expectedPath = decodeURIComponent(targetUrl.split('?')[0]).replace(/\/+$/, '');
      window.setTimeout(() => {
        if (typeof window === 'undefined') return;
        const currentPath = decodeURIComponent(window.location.pathname).replace(/\/+$/, '');
        if (currentPath !== expectedPath && !currentPath.startsWith('/live/')) {
          window.location.assign(targetUrl);
        }
      }, 2500);
    } catch (err: any) {
      handoffClaimedRef.current = false;
      clearPendingHostMediaStream();
      liveMediaStream?.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      toast({
        variant: 'destructive',
        title: 'Cannot Start LIVE',
        description: err?.message || 'Failed to start LIVE stream.',
      });
    } finally {
      setIsStarting(false);
    }
  };

  const activeFilterCss =
    LIVE_BEAUTY_FILTERS.find((f) => f.id === beautyFilter)?.css || 'none';

  return (
    <>
      {/* Follower Gate Popup (< 1,000 followers) */}
      <Dialog open={Boolean(lockedGateMessage)} onOpenChange={(o) => !o && dismissGatePopup()}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-sm rounded-3xl border-border bg-card p-6 text-center">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-500 border border-rose-500/20">
            <Lock className="h-8 w-8" />
          </div>
          <DialogHeader className="space-y-2 text-center">
            <DialogTitle className="text-xl font-black italic uppercase tracking-tight">
              LIVE Locked
            </DialogTitle>
            <DialogDescription className="text-sm font-medium text-foreground/80 leading-relaxed">
              {lockedGateMessage}
            </DialogDescription>
          </DialogHeader>
          {eligibility && !eligibility.isBannedFromLive && (
            <div className="mt-4 space-y-2 rounded-2xl bg-secondary/50 p-4 text-left">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Users className="h-3.5 w-3.5 text-primary" /> Your Followers
                </span>
                <span className="text-foreground tabular-nums">
                  {eligibility.followerCount.toLocaleString()} / 1,000
                </span>
              </div>
              <Progress
                value={Math.min(100, (eligibility.followerCount / 1000) * 100)}
                className="h-2"
              />
            </div>
          )}
          <Button
            onClick={dismissGatePopup}
            className="mt-4 h-12 w-full rounded-2xl font-black uppercase tracking-widest"
          >
            Got It
          </Button>
        </DialogContent>
      </Dialog>

      {/* Camera & Mic Permission Popup */}
      <Dialog
        open={Boolean(permissionDeniedDetail)}
        onOpenChange={(o) => {
          if (!o) {
            setPermissionDeniedDetail(null);
            setPermissionFailureReason(null);
          }
        }}
      >
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-sm rounded-3xl border-white/10 bg-[#0d1018] text-white p-6 text-center z-[520]">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400 border border-rose-500/30">
            <Camera className="h-7 w-7" />
          </div>
          <DialogHeader className="space-y-2 text-center">
            <DialogTitle className="text-lg font-black">
              Allow camera &amp; mic to go live
            </DialogTitle>
            <DialogDescription className="text-xs text-white/70 leading-relaxed">
              {permissionDeniedDetail ||
                'Tap "Allow Permission" below and accept camera & microphone access when prompted.'}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPermissionDeniedDetail(null);
                setPermissionFailureReason(null);
              }}
              className="h-11 flex-1 rounded-xl border-white/15 bg-white/5 text-white"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                setPermissionDeniedDetail(null);
                setPermissionFailureReason(null);
                void handleStartLive();
              }}
              className="h-11 flex-1 rounded-xl bg-rose-600 font-black text-white hover:bg-rose-500"
            >
              <RotateCcw className="mr-1.5 h-4 w-4" />
              {permissionFailureReason === 'iframe-blocked' ? 'Retry Request' : 'Allow Permission'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Immediate Transition Overlay while opening Host LIVE Studio */}
      {enteringLiveUrl && (
        <div className="fixed inset-0 z-[600] flex flex-col items-center justify-center gap-3 bg-[#06070c] text-white">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-600/20 border border-rose-500/40">
            <Radio className="h-8 w-8 text-rose-500 animate-pulse" />
          </div>
          <div className="flex items-center gap-2 text-sm font-black uppercase tracking-widest">
            <Loader2 className="h-4 w-4 animate-spin text-rose-400" />
            Opening LIVE Studio...
          </div>
        </div>
      )}

      {/* Go LIVE Studio Setup Modal — Responsive Mobile-Safe Fit */}
      <Dialog open={isGoLiveModalOpen && !enteringLiveUrl} onOpenChange={(o) => !o && !enteringLiveUrl && closeGoLiveModal()}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-full max-w-lg max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] overflow-hidden flex flex-col gap-0 rounded-2xl sm:rounded-3xl border-white/10 bg-[#0b0d14] text-white p-0 [&>button:last-child]:hidden shadow-2xl">
          <button
            type="button"
            onClick={closeGoLiveModal}
            aria-label="Close LIVE setup"
            className="absolute top-2.5 right-2.5 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-black/65 backdrop-blur-sm text-white hover:bg-black/85 shadow-md"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex-1 min-h-0 w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch]">
          {/* Camera Preview Header */}
          <div className="relative h-32 min-[380px]:h-36 sm:h-52 w-full shrink-0 overflow-hidden bg-black">
            <video
              ref={previewVideoRef}
              muted
              playsInline
              autoPlay
              className="h-full w-full object-contain scale-x-[-1]"
              style={activeFilterCss !== 'none' ? { filter: activeFilterCss } : undefined}
            />
            {!previewReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 px-4 text-center">
                <Camera className="h-7 w-7 text-rose-400" />
                <p className="text-xs font-semibold text-white/80">
                  Tap below to allow camera &amp; microphone preview
                </p>
                <button
                  type="button"
                  onClick={() => void startPreviewStream()}
                  className="rounded-full bg-rose-600 px-4 py-1.5 text-xs font-bold text-white shadow hover:bg-rose-500"
                >
                  Allow Camera &amp; Mic
                </button>
              </div>
            )}
            {coverPreview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={coverPreview}
                alt="LIVE Cover Preview"
                referrerPolicy="no-referrer"
                className="absolute bottom-3 left-3 z-10 h-14 w-11 rounded-xl object-cover border-2 border-white shadow-lg"
              />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b0d14] via-transparent to-black/45" />
            <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1 text-[10px] font-black uppercase tracking-widest shadow-lg">
              <Radio className="h-3.5 w-3.5 animate-pulse" /> LIVE Studio
            </div>
            {eligibility?.isSuperAdmin && (
              <div className="absolute top-3 right-12 rounded-full bg-amber-500/20 border border-amber-400/40 px-2.5 py-1 text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-amber-300 max-w-[42vw] truncate">
                Super Admin
              </div>
            )}
          </div>

          {/* Setup Form */}
          <div className="w-full min-w-0 box-border space-y-3.5 px-4 sm:px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2">
            <div className="min-w-0 w-full">
              <Label className="text-[11px] font-black uppercase tracking-widest text-white/60">
                LIVE Title
              </Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="What are we talking about today?"
                maxLength={140}
                className="mt-1.5 h-11 w-full min-w-0 rounded-xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/30"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
              <div className="min-w-0">
                <Label className="text-[11px] font-black uppercase tracking-widest text-white/60">
                  Category
                </Label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1.5 h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#151926] px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                >
                  {LIVE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <Label className="text-[11px] font-black uppercase tracking-widest text-white/60">
                  Cover Image
                </Label>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleCoverPick}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => coverInputRef.current?.click()}
                  className="mt-1.5 h-11 w-full min-w-0 justify-start gap-2 rounded-xl border-white/10 bg-white/5 text-white hover:bg-white/10"
                >
                  <ImagePlus className="h-4 w-4 shrink-0 text-rose-400" />
                  <span className="truncate text-xs">
                    {coverFile ? coverFile.name : 'Upload Cover Photo'}
                  </span>
                </Button>
              </div>
            </div>

            <div className="min-w-0 w-full">
              <Label className="text-[11px] font-black uppercase tracking-widest text-white/60">
                Description (Optional)
              </Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tell viewers what to expect..."
                maxLength={300}
                rows={2}
                className="mt-1.5 w-full min-w-0 rounded-xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/30"
              />
            </div>

            {/* Beauty Filter Picker */}
            <div className="min-w-0 w-full">
              <Label className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-white/60 mb-2">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-pink-400" /> Beauty &amp; Camera Filter
              </Label>
              <div className="flex w-full max-w-full gap-2 overflow-x-auto pb-1">
                {LIVE_BEAUTY_FILTERS.map((f) => {
                  const selected = beautyFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setBeautyFilter(f.id)}
                      className={cn(
                        'shrink-0 flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition-all min-h-[40px] whitespace-nowrap',
                        selected
                          ? 'bg-rose-600 border-rose-400 text-white'
                          : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                      )}
                    >
                      <span>{f.badge}</span>
                      <span>{f.label}</span>
                      {selected && <Check className="h-3 w-3" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Replay & Bandwidth Controls */}
            <div className="w-full min-w-0 space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-white">
                    <Film className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span className="truncate">Save Replay Clip (Max 10 mins)</span>
                  </p>
                  <p className="text-[11px] text-white/50 leading-snug">
                    Auto-records via MTL RTC (first 10 mins max) &amp; posts as a Reel when LIVE ends.
                  </p>
                </div>
                <Switch checked={saveReplay} onCheckedChange={setSaveReplay} className="shrink-0" />
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-white">
                    <Wifi className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span className="truncate">Low Bandwidth Data Saver</span>
                  </p>
                  <p className="text-[11px] text-white/50 leading-snug">
                    Adapts video bitrate for smooth streaming on slow mobile data.
                  </p>
                </div>
                <Switch checked={lowBandwidth} onCheckedChange={setLowBandwidth} className="shrink-0" />
              </div>
            </div>

            <Button
              type="button"
              disabled={isStarting}
              onClick={handleStartLive}
              className="h-12 w-full min-w-0 rounded-2xl bg-gradient-to-r from-rose-600 via-pink-600 to-rose-500 px-4 text-sm sm:text-base font-black italic uppercase tracking-wider text-white shadow-xl shadow-rose-600/30 hover:opacity-95"
            >
              {isStarting ? (
                <span className="flex items-center justify-center gap-2 truncate">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span>Starting Camera &amp; LIVE...</span>
                </span>
              ) : (
                <span className="flex items-center justify-center gap-2 truncate">
                  <Video className="h-4 w-4 shrink-0" />
                  <span>Go LIVE Now</span>
                </span>
              )}
            </Button>
          </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
