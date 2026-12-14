'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  useTracks,
} from '@livekit/components-react';
import {
  AudioPresets,
  ConnectionState,
  LocalAudioTrack,
  LocalVideoTrack,
  RoomEvent,
  Track,
  VideoPresets,
} from 'livekit-client';
import {
  Camera,
  CheckCircle2,
  Eye,
  Heart,
  Mic,
  MicOff,
  Minimize2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { usePosts } from '@/context/PostContext';
import { useNetwork } from '@/context/NetworkContext';
import { useLive, type LiveStreamDoc } from '@/context/LiveContext';
import { useToast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/auth-fetch';
import { isMediaUrl } from '@/lib/appwrite';
import { consumePendingHostMediaStream } from '@/lib/live-media-handoff';
import { requestMediaPermissionsAndStream } from '@/lib/media-permissions';
import {
  LIVE_AUDIO_CONSTRAINTS,
  VOICE_AUDIO_BITRATE,
  setNativeVoiceCaptureMode,
} from '@/lib/voice-audio';
import {
  LIVE_BEAUTY_FILTERS,
  LIVE_FACE_STICKERS,
  MAX_REPLAY_DURATION_SEC,
  getLiveShareUrl,
  type LiveTopGifter,
} from '@/lib/live-utils';
import {
  LIKE_PARTICLE_GIFS,
  getGiftGifUrl,
  isBigGift,
  isGoldenBorderGift,
} from '@/lib/gift-gifs';
import {
  LiveEndSummaryModal,
  type LiveEndAnalytics,
  type RecordedChunk,
} from './LiveEndSummaryModal';
import {
  LiveAudioGuestsStrip,
  LiveHostModals,
  LiveOverlaysAndChat,
  LiveShareDialog,
  LiveTopGiftersStrip,
  LiveVideoGuestPane,
  type FloatingHeart,
  type GiftBurst,
} from './LiveRoomShared';
import { cn } from '@/lib/utils';

export interface LiveHostScreenProps {
  initialLive: LiveStreamDoc;
  initialToken: string;
  initialServerUrl: string;
  initialSnapshot?: any;
  initialBeautyFilter?: string;
  initialLowBandwidth?: boolean;
  onExit: () => void;
}

function HostRoomInner({
  live,
  setLive,
  guests,
  requests,
  comments,
  topGifters,
  hostFollowerCount,
  beautyFilter,
  setBeautyFilter,
  faceSticker,
  setFaceSticker,
  lowBandwidth,
  setLowBandwidth,
  localStream,
  camOn,
  micOn,
  manualCamOff,
  isFrontCamera,
  cameraError,
  permissionError,
  onRetryCamera,
  onToggleCam,
  onToggleMic,
  onFlipCamera,
  onRefreshState,
  onEndLive,
  recordedChunksRef,
  flushRecorderRef,
}: {
  live: LiveStreamDoc;
  setLive: React.Dispatch<React.SetStateAction<LiveStreamDoc>>;
  guests: any[];
  requests: any[];
  comments: any[];
  topGifters: LiveTopGifter[];
  hostFollowerCount: number;
  beautyFilter: string;
  setBeautyFilter: (id: string) => void;
  faceSticker: string;
  setFaceSticker: (id: string) => void;
  lowBandwidth: boolean;
  setLowBandwidth: (v: boolean) => void;
  localStream: MediaStream | null;
  camOn: boolean;
  micOn: boolean;
  manualCamOff: boolean;
  isFrontCamera: boolean;
  cameraError: string | null;
  permissionError: string | null;
  onRetryCamera: () => Promise<void>;
  onToggleCam: () => Promise<void>;
  onToggleMic: () => Promise<void>;
  onFlipCamera: () => Promise<void>;
  onRefreshState: () => Promise<void>;
  onEndLive: () => Promise<void>;
  recordedChunksRef: React.MutableRefObject<RecordedChunk[]>;
  flushRecorderRef: React.MutableRefObject<(() => Promise<void>) | null>;
}) {
  const { currentUser, triggerHaptic } = usePosts();
  const { toast } = useToast();
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const connectionState = useConnectionState();
  const participants = useParticipants();
  const cameraTracks = useTracks([Track.Source.Camera], { onlySubscribed: false });

  useEffect(() => {
    if (!room) return;
    const tryStartAudio = () => {
      if (!room.canPlaybackAudio) {
        void room.startAudio().catch(() => {});
      }
    };
    tryStartAudio();
    room.on(RoomEvent.AudioPlaybackStatusChanged, tryStartAudio);
    window.addEventListener('pointerdown', tryStartAudio, { passive: true });
    return () => {
      room.off(RoomEvent.AudioPlaybackStatusChanged, tryStartAudio);
      window.removeEventListener('pointerdown', tryStartAudio);
    };
  }, [room]);

  const localVideoElRef = useRef<HTMLVideoElement | null>(null);
  const publishedVideoTrackRef = useRef<LocalVideoTrack | null>(null);
  const publishedAudioTrackRef = useRef<LocalAudioTrack | null>(null);
  const publishedStreamTrackIdsRef = useRef<{ videoId?: string; audioId?: string }>({});
  const isPublishingRef = useRef(false);

  const [cameraFitMode, setCameraFitMode] = useState<'natural' | 'fill'>('natural');
  const [commentInput, setCommentInput] = useState('');
  const [isSendingComment, setIsSendingComment] = useState(false);
  const [isQaComment, setIsQaComment] = useState(false);

  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const heartIdRef = useRef(1);
  const pendingHeartsRef = useRef(0);

  const [giftBurst, setGiftBurst] = useState<GiftBurst | null>(null);
  const lastSeenGiftIdRef = useRef<string | null>(null);

  const [showGuestsSheet, setShowGuestsSheet] = useState(false);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [showToolsSheet, setShowToolsSheet] = useState(false);
  const [showPkSheet, setShowPkSheet] = useState(false);
  const [modTargetComment, setModTargetComment] = useState<any | null>(null);

  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptA, setPollOptA] = useState('');
  const [pollOptB, setPollOptB] = useState('');
  const [qaPromptInput, setQaPromptInput] = useState('');
  const [pkCandidates, setPkCandidates] = useState<any[]>([]);
  const [pkRemainingSec, setPkRemainingSec] = useState(0);

  const commentsEndRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mtlRecordingRequestedRef = useRef(false);
  const mtlRecordingStoppedRef = useRef(false);
  const [mtlRecordingStatus, setMtlRecordingStatus] = useState<'idle' | 'recording' | 'capped'>('idle');
  const streamStartMsRef = useRef<number>(
    live.started_at ? Date.parse(live.started_at) || Date.now() : Date.now()
  );
  const initialLowBwPublishRef = useRef(lowBandwidth);
  const isFrontCameraRef = useRef(isFrontCamera);
  isFrontCameraRef.current = isFrontCamera;
  const micOnRef = useRef(micOn);
  micOnRef.current = micOn;
  const camOnRef = useRef(camOn);
  camOnRef.current = camOn;
  const manualCamOffRef = useRef(manualCamOff);
  manualCamOffRef.current = manualCamOff;

  // Bind local MediaStream immediately to <video id="host-local-video">
  useEffect(() => {
    const videoEl = localVideoElRef.current;
    if (!videoEl) return;
    if (localStream && camOn && !manualCamOff) {
      if (videoEl.srcObject !== localStream) {
        videoEl.srcObject = localStream;
      }
      videoEl.play().catch(() => {});
    } else {
      videoEl.srcObject = null;
    }
  }, [localStream, camOn, manualCamOff]);

  // Publish verified local video + audio tracks to MTL RTC / LiveKit as soon as connected (stable against mute/bandwidth toggles)
  useEffect(() => {
    if (connectionState !== ConnectionState.Connected) return;
    if (!localStream || isPublishingRef.current) return;

    const rawVideo = localStream.getVideoTracks()[0];
    const rawAudio = localStream.getAudioTracks()[0];

    const alreadyPublishedVideo =
      !rawVideo ||
      publishedStreamTrackIdsRef.current.videoId === rawVideo.id;
    const alreadyPublishedAudio =
      !rawAudio || publishedStreamTrackIdsRef.current.audioId === rawAudio.id;

    if (alreadyPublishedVideo && alreadyPublishedAudio) return;

    let cancelled = false;
    const publishTracks = async () => {
      isPublishingRef.current = true;
      try {
        if (rawVideo && publishedStreamTrackIdsRef.current.videoId !== rawVideo.id) {
          if (publishedVideoTrackRef.current) {
            try {
              await localParticipant.unpublishTrack(publishedVideoTrackRef.current, false);
            } catch {}
          }
          const lkVideo = new LocalVideoTrack(
            rawVideo,
            { facingMode: isFrontCameraRef.current ? 'user' : 'environment' },
            true
          );
          if (manualCamOffRef.current || !camOnRef.current) {
            await lkVideo.mute().catch(() => {});
          }
          await localParticipant.publishTrack(lkVideo, {
            source: Track.Source.Camera,
            name: 'host-camera',
            simulcast: false,
            videoEncoding: {
              maxBitrate: initialLowBwPublishRef.current ? 220_000 : 420_000,
              maxFramerate: initialLowBwPublishRef.current ? 15 : 20,
            },
          });
          if (!cancelled) {
            publishedVideoTrackRef.current = lkVideo;
            publishedStreamTrackIdsRef.current.videoId = rawVideo.id;
          }
        }

        if (rawAudio && publishedStreamTrackIdsRef.current.audioId !== rawAudio.id) {
          if (publishedAudioTrackRef.current) {
            try {
              await localParticipant.unpublishTrack(publishedAudioTrackRef.current, false);
            } catch {}
          }
          const lkAudio = new LocalAudioTrack(rawAudio, undefined, true);
          if (!micOnRef.current) {
            await lkAudio.mute().catch(() => {});
          }
          await localParticipant.publishTrack(lkAudio, {
            source: Track.Source.Microphone,
            name: 'host-microphone',
            audioPreset: initialLowBwPublishRef.current
              ? AudioPresets.music
              : AudioPresets.musicHighQuality,
            dtx: false,
            red: true,
          });
          if (!cancelled) {
            publishedAudioTrackRef.current = lkAudio;
            publishedStreamTrackIdsRef.current.audioId = rawAudio.id;
          }
        }

        // Start server-side MTL RTC Egress recording right after host media is live in the room
        if (!cancelled && live.save_replay !== false && !mtlRecordingRequestedRef.current) {
          mtlRecordingRequestedRef.current = true;
          const triggerStartRecording = async (attempt = 1): Promise<void> => {
            try {
              const res = await authFetch('/api/live/recording', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ liveId: live.$id, action: 'start' }),
              });
              const data = await res.json().catch(() => ({}));
              if (res.ok && data?.ok) {
                setMtlRecordingStatus('recording');
                return;
              }
              if (attempt < 2) {
                window.setTimeout(() => void triggerStartRecording(attempt + 1), 2500);
              }
            } catch {
              if (attempt < 2) {
                window.setTimeout(() => void triggerStartRecording(attempt + 1), 2500);
              }
            }
          };
          window.setTimeout(() => void triggerStartRecording(1), 1200);
        }
      } catch (err: any) {
        console.error('Host track publish error:', err);
      } finally {
        isPublishingRef.current = false;
      }
    };

    void publishTracks();
    return () => {
      cancelled = true;
    };
  }, [connectionState, localStream, localParticipant, live.$id, live.save_replay]);

  // Strict 10-minute server-side recording cap: auto-stop MTL RTC recording at 600s so max 10 mins is saved
  useEffect(() => {
    if (live.save_replay === false || mtlRecordingStoppedRef.current) return;
    const elapsedMs = Math.max(0, Date.now() - streamStartMsRef.current);
    const remainingMs = Math.max(1000, MAX_REPLAY_DURATION_SEC * 1000 - elapsedMs);

    const timer = window.setTimeout(async () => {
      if (mtlRecordingStoppedRef.current) return;
      mtlRecordingStoppedRef.current = true;
      try {
        await authFetch('/api/live/recording', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ liveId: live.$id, action: 'stop', reason: '10min_cap' }),
        });
        setMtlRecordingStatus('capped');
        toast({
          title: '10-Min Replay Capped & Saved',
          description: 'Recording stopped at 10 minutes to save space. Your LIVE continues uninterrupted!',
        });
      } catch {}
    }, remainingMs);

    return () => window.clearTimeout(timer);
  }, [live.$id, live.save_replay, toast]);

  // Sync mute state on published LiveKit video/audio tracks
  useEffect(() => {
    const vTrack = publishedVideoTrackRef.current;
    if (vTrack) {
      if (manualCamOff || !camOn) {
        if (!vTrack.isMuted) void vTrack.mute().catch(() => {});
      } else if (vTrack.isMuted) {
        void vTrack.unmute().catch(() => {});
      }
    }
    const aTrack = publishedAudioTrackRef.current;
    if (aTrack) {
      if (!micOn) {
        if (!aTrack.isMuted) void aTrack.mute().catch(() => {});
      } else if (aTrack.isMuted) {
        void aTrack.unmute().catch(() => {});
      }
    }
  }, [camOn, micOn, manualCamOff]);

  // Host local replay recorder: runs locally (0 extra network bandwidth) with ultra-light bitrate & strict RAM cap
  // so <= 10 min replays ALWAYS save reliably even on Vercel where server webhooks > 4.5 MB hit payload limits.
  useEffect(() => {
    if (
      live.save_replay === false ||
      !localStream ||
      typeof MediaRecorder === 'undefined' ||
      mediaRecorderRef.current
    ) {
      return;
    }
    const deviceMem =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined;
    if (typeof deviceMem === 'number' && deviceMem <= 1) return;

    let cancelled = false;
    let totalRecordedBytes = recordedChunksRef.current.reduce((sum, c) => sum + c.blob.size, 0);
    const isLiteDevice = Boolean(lowBandwidth || (typeof deviceMem === 'number' && deviceMem <= 3));
    const MAX_REPLAY_BYTES = isLiteDevice ? 10 * 1024 * 1024 : 14 * 1024 * 1024;
    let stopResolve: (() => void) | null = null;

    flushRecorderRef.current = () =>
      new Promise<void>((resolve) => {
        const rec = mediaRecorderRef.current;
        if (!rec || rec.state === 'inactive') {
          resolve();
          return;
        }
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          stopResolve = null;
          resolve();
        };
        stopResolve = finish;
        window.setTimeout(finish, 500);
        try {
          if (rec.state === 'recording') {
            try {
              rec.requestData();
            } catch {}
          }
          rec.stop();
        } catch {
          finish();
        }
      });

    const startTimer = window.setTimeout(() => {
      if (cancelled || mediaRecorderRef.current) return;
      try {
        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
          ? 'video/webm;codecs=vp8,opus'
          : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : MediaRecorder.isTypeSupported('video/mp4')
          ? 'video/mp4'
          : '';

        const recorder = new MediaRecorder(localStream, {
          ...(mimeType ? { mimeType } : {}),
          videoBitsPerSecond: isLiteDevice ? 140_000 : 200_000,
          audioBitsPerSecond: VOICE_AUDIO_BITRATE,
        });

        let lastChunkTimeSec = Math.max(0, (Date.now() - streamStartMsRef.current) / 1000);
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            const nowSec = Math.max(0, (Date.now() - streamStartMsRef.current) / 1000);
            recordedChunksRef.current.push({
              blob: ev.data,
              startSec: lastChunkTimeSec,
              endSec: nowSec,
            });
            totalRecordedBytes += ev.data.size;
            // Keep initialization header (index 0) and drop oldest middle chunks if exceeding RAM cap
            while (totalRecordedBytes > MAX_REPLAY_BYTES && recordedChunksRef.current.length > 2) {
              const removed = recordedChunksRef.current.splice(1, 1)[0];
              if (removed) totalRecordedBytes -= removed.blob.size;
            }
            lastChunkTimeSec = nowSec;
          }
        };
        recorder.onstop = () => {
          if (stopResolve) stopResolve();
        };

        recorder.start(4_000);
        mediaRecorderRef.current = recorder;
      } catch {
        // Browser does not support MediaRecorder with active tracks
      }
    }, 1200);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      flushRecorderRef.current = null;
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      mediaRecorderRef.current = null;
    };
  }, [live.save_replay, lowBandwidth, localStream, recordedChunksRef, flushRecorderRef]);

  useEffect(() => {
    commentsEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [comments.length]);

  useEffect(() => {
    const giftComments = comments.filter((c) => c.type === 'GIFT');
    const latest = giftComments[giftComments.length - 1];
    if (!latest) return;
    if (lastSeenGiftIdRef.current === null) {
      lastSeenGiftIdRef.current = latest.$id;
      return;
    }
    if (latest.$id !== lastSeenGiftIdRef.current) {
      lastSeenGiftIdRef.current = latest.$id;
      const emojiMatch = String(latest.content || '').match(/sent\s+(\S+)\s+(.+?)\s+\((\d+)/);
      const giftEmoji = emojiMatch?.[1] || '🎁';
      const giftName = emojiMatch?.[2] || 'Gift';
      const creditCost = Number(emojiMatch?.[3] || 0);
      setGiftBurst({
        id: latest.$id,
        senderName: String(latest.name || latest.username || 'Supporter'),
        giftEmoji,
        giftName,
        creditCost,
        gifUrl: getGiftGifUrl({ giftName, giftEmoji }),
        isBig: isBigGift(creditCost, giftName, giftEmoji),
        isGoldenBorder: isGoldenBorderGift(giftName, giftEmoji),
      });
      const t = window.setTimeout(() => setGiftBurst(null), 4500);
      return () => window.clearTimeout(t);
    }
  }, [comments]);

  useEffect(() => {
    if (live.pk_status !== 'ACTIVE' || !live.pk_ends_at) {
      setPkRemainingSec(0);
      return;
    }
    const updateTimer = () => {
      const rem = Math.max(0, Math.floor((Date.parse(String(live.pk_ends_at)) - Date.now()) / 1000));
      setPkRemainingSec(rem);
    };
    updateTimer();
    const id = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(id);
  }, [live.pk_status, live.pk_ends_at]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (pendingHeartsRef.current > 0) {
        const count = pendingHeartsRef.current;
        pendingHeartsRef.current = 0;
        void authFetch('/api/live/heart', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ liveId: live.$id, count }),
        }).catch(() => {});
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [live.$id]);

  const spawnHeart = useCallback(() => {
    triggerHaptic(5);
    const colors = ['#f43f5e', '#ec4899', '#a855f7', '#fb7185', '#f59e0b'];
    const burstCount = 2 + (heartIdRef.current % 2);
    const createdIds: number[] = [];
    const newItems: FloatingHeart[] = [];
    for (let i = 0; i < burstCount; i++) {
      const id = heartIdRef.current++;
      createdIds.push(id);
      const speedMs = 2100 + Math.floor(Math.random() * 1200);
      newItems.push({
        id,
        leftOffset: Math.floor(Math.random() * 48) - 24,
        color: colors[id % colors.length],
        gifUrl: LIKE_PARTICLE_GIFS[id % LIKE_PARTICLE_GIFS.length],
        speedMs,
        scale: 0.78 + Math.random() * 0.48,
        driftX: Math.floor(Math.random() * 52) - 26,
      });
    }
    setFloatingHearts((prev) => [...prev.slice(-28), ...newItems]);
    pendingHeartsRef.current += 1;
    setLive((prev) => ({ ...prev, total_likes: Number(prev.total_likes || 0) + 1 }));
    window.setTimeout(() => {
      setFloatingHearts((prev) => prev.filter((h) => !createdIds.includes(h.id)));
    }, 3500);
  }, [setLive, triggerHaptic]);

  const handleSendComment = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = commentInput.trim();
    if (!text || isSendingComment) return;
    setIsSendingComment(true);
    try {
      const res = await authFetch('/api/live/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          liveId: live.$id,
          content: text,
          type: isQaComment ? 'QA' : 'CHAT',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not send comment');
      setCommentInput('');
      setIsQaComment(false);
      await onRefreshState();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Chat Error', description: err?.message });
    } finally {
      setIsSendingComment(false);
    }
  };

  const handleRespondRequest = async (
    requestId: string,
    decision: 'ACCEPT' | 'DECLINE',
    slotType?: 'video' | 'audio'
  ) => {
    try {
      const res = await authFetch('/api/live/accept-guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, decision, slotType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Action failed');
      await onRefreshState();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Guest Action Failed', description: err?.message });
    }
  };

  const handleGuestControl = async (
    action: 'mute' | 'unmute' | 'kick' | 'promote' | 'demote' | 'leave',
    guestId?: string
  ) => {
    try {
      const res = await authFetch('/api/live/guest-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveId: live.$id, guestId, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Action failed');
      await onRefreshState();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Control Failed', description: err?.message });
    }
  };

  const handleModComment = async (action: 'pin' | 'unpin' | 'delete' | 'mute_user' | 'block_user') => {
    if (!modTargetComment) return;
    try {
      if (action === 'pin' || action === 'unpin' || action === 'delete') {
        await authFetch('/api/live/comment', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            liveId: live.$id,
            commentId: modTargetComment.$id,
            action,
          }),
        });
      } else {
        await authFetch('/api/live/moderate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            liveId: live.$id,
            action,
            targetUserId: modTargetComment.user_id,
            targetUsername: modTargetComment.username,
          }),
        });
      }
      setModTargetComment(null);
      await onRefreshState();
      toast({ title: 'Moderation applied' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Moderation failed', description: err?.message });
    }
  };

  const handleVotePoll = async (optionId: string) => {
    try {
      await authFetch('/api/live/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveId: live.$id, action: 'vote_poll', optionId }),
      });
      await onRefreshState();
    } catch {}
  };

  const handleCreatePoll = async () => {
    if (!pollQuestion.trim() || !pollOptA.trim() || !pollOptB.trim()) return;
    try {
      const res = await authFetch('/api/live/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          liveId: live.$id,
          action: 'create_poll',
          question: pollQuestion.trim(),
          options: [pollOptA.trim(), pollOptB.trim()],
        }),
      });
      if (!res.ok) throw new Error('Could not create poll');
      setPollQuestion('');
      setPollOptA('');
      setPollOptB('');
      setShowToolsSheet(false);
      await onRefreshState();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Poll failed', description: err?.message });
    }
  };

  const handleCreateQa = async () => {
    if (!qaPromptInput.trim()) return;
    try {
      await authFetch('/api/live/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          liveId: live.$id,
          action: 'create_qa',
          prompt: qaPromptInput.trim(),
        }),
      });
      setQaPromptInput('');
      setShowToolsSheet(false);
      await onRefreshState();
    } catch {}
  };

  const handleUpdateRoomSetting = async (patch: Record<string, any>) => {
    try {
      await authFetch('/api/live/moderate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveId: live.$id, action: 'settings', ...patch }),
      });
      await onRefreshState();
    } catch {}
  };

  const loadPkCandidates = async () => {
    setShowPkSheet(true);
    try {
      const res = await authFetch('/api/live/pk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveId: live.$id, action: 'candidates' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setPkCandidates(data.candidates || []);
    } catch {}
  };

  const handlePkAction = async (
    action: 'invite' | 'accept' | 'decline' | 'end',
    targetLiveId?: string
  ) => {
    try {
      const res = await authFetch('/api/live/pk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveId: live.$id, action, targetLiveId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'PK failed');
      setShowPkSheet(false);
      await onRefreshState();
      toast({ title: action === 'invite' ? 'PK Challenge Sent!' : 'PK Updated' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'PK Error', description: err?.message });
    }
  };

  // Host is NEVER in guest list or request queue
  const cleanGuests = useMemo(
    () => guests.filter((g) => g.user_id !== live.host_id),
    [guests, live.host_id]
  );
  const cleanRequests = useMemo(
    () => requests.filter((r) => r.user_id !== live.host_id),
    [requests, live.host_id]
  );
  const videoGuests = useMemo(
    () => cleanGuests.filter((g) => g.slot_type === 'video').slice(0, 2),
    [cleanGuests]
  );
  const audioGuests = useMemo(
    () => cleanGuests.filter((g) => g.slot_type === 'audio').slice(0, 3),
    [cleanGuests]
  );

  const activeFilterCss =
    LIVE_BEAUTY_FILTERS.find((f) => f.id === beautyFilter)?.css || 'none';
  const activeStickerObj = LIVE_FACE_STICKERS.find((s) => s.id === faceSticker);
  const shareUrl = getLiveShareUrl(live.host_username);
  const pinnedComment = comments.find((c) => c.is_pinned || c.$id === live.pinned_comment_id) || null;
  const activePoll = (live as any).active_poll || null;
  const activeQa = (live as any).active_qa || null;
  const myUserId = currentUser?.$id || live.host_id;

  return (
    <div
      className={cn(
        'relative h-[100dvh] w-full overflow-hidden bg-black text-white select-none',
        giftBurst?.isBig && 'animate-vimore-live-shake'
      )}
      onDoubleClick={spawnHeart}
    >
      {/* ── HOST LOCAL VIDEO + GUEST SPLIT STAGE ── */}
      <div
        className={cn(
          'absolute inset-0 z-0 grid gap-1 bg-black',
          videoGuests.length === 0
            ? 'grid-cols-1 grid-rows-1'
            : videoGuests.length === 1
            ? 'grid-cols-1 sm:grid-cols-2 grid-rows-2 sm:grid-rows-1'
            : 'grid-cols-2 grid-rows-2'
        )}
      >
        <div
          className={cn(
            'relative overflow-hidden bg-black',
            videoGuests.length === 2 && 'col-span-2'
          )}
        >
          {/* Host Local Camera Video — Natural 1.00x FOV by default (toggleable to Fill) */}
          <video
            id="host-local-video"
            ref={localVideoElRef}
            autoPlay
            playsInline
            muted
            className={cn(
              'h-full w-full bg-black',
              cameraFitMode === 'natural' ? 'object-contain' : 'object-cover',
              isFrontCamera && 'scale-x-[-1]',
              (manualCamOff || cameraError) && 'hidden'
            )}
            style={activeFilterCss !== 'none' ? { filter: activeFilterCss } : undefined}
          />

          {/* Show avatar ONLY when host manually turns camera off */}
          {manualCamOff && !cameraError && (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-rose-950/70 via-[#0e1018] to-purple-950/70">
              <Avatar className="h-24 w-24 border-4 border-rose-500 shadow-2xl">
                {isMediaUrl(live.host_avatar) && <AvatarImage src={live.host_avatar} />}
                <AvatarFallback className="text-2xl">{live.host_name?.[0] || 'H'}</AvatarFallback>
              </Avatar>
              <p className="mt-3 text-xs font-black uppercase tracking-widest text-white/80">
                HOST CAMERA OFF
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => void onToggleCam()}
                className="mt-3 h-9 rounded-full bg-rose-600 px-4 text-xs font-black text-white hover:bg-rose-500"
              >
                <Video className="mr-1.5 h-3.5 w-3.5" /> Turn Camera On
              </Button>
            </div>
          )}

          {/* Show error + retry if camera track failed — never silently show avatar */}
          {cameraError && !manualCamOff && (
            <div className="flex h-full w-full flex-col items-center justify-center bg-[#0d1018] px-6 text-center">
              <VideoOff className="mb-3 h-10 w-10 text-rose-400" />
              <p className="text-sm font-bold text-rose-300 max-w-xs">
                Camera failed to start: {cameraError}. Tap to retry
              </p>
              <Button
                type="button"
                onClick={() => void onRetryCamera()}
                className="mt-4 h-10 rounded-xl bg-rose-600 px-5 text-xs font-black text-white hover:bg-rose-500"
              >
                <RotateCcw className="mr-1.5 h-4 w-4" /> Tap to Retry
              </Button>
            </div>
          )}

          {activeStickerObj && activeStickerObj.id !== 'none' && !manualCamOff && (
            <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 text-5xl drop-shadow-xl animate-bounce">
              {activeStickerObj.emoji}
            </div>
          )}
        </div>

        {/* Video Guest 1 & 2 Panes */}
        {videoGuests.map((guest) => {
          const gTrack = cameraTracks.find((t) => t.participant.identity === guest.user_id);
          const participantObj = participants.find((p) => p.identity === guest.user_id);
          return (
            <LiveVideoGuestPane
              key={guest.$id}
              guest={guest}
              trackRef={gTrack}
              participantObj={participantObj}
              activeFilterCss={activeFilterCss}
              isHost
              onManageGuests={() => setShowGuestsSheet(true)}
            />
          );
        })}
      </div>

      {/* Subtle Edge-Only Gradient Scrim (never obscures center video) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-32 bg-gradient-to-b from-black/65 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-56 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

      <LiveAudioGuestsStrip audioGuests={audioGuests} participants={participants} />

      {/* ── HOST TOP HUD ── */}
      <header className="relative z-30 px-3 pt-[max(0.85rem,env(safe-area-inset-top))] space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 rounded-full bg-black/70 p-1 pr-3 border border-white/10 max-w-[62vw]">
            <Link href={`/profile/${encodeURIComponent(live.host_username)}`} className="shrink-0">
              <Avatar className="h-9 w-9 border-2 border-rose-500">
                {isMediaUrl(live.host_avatar) && <AvatarImage src={live.host_avatar} />}
                <AvatarFallback>{live.host_name?.[0] || 'H'}</AvatarFallback>
              </Avatar>
            </Link>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1">
                <span className="truncate text-xs font-black">{live.host_name}</span>
                {live.host_verified && <CheckCircle2 className="h-3 w-3 shrink-0 text-cyan-400" />}
              </div>
              <p className="text-[10px] text-white/70 tabular-nums">
                {hostFollowerCount.toLocaleString()} followers · {live.total_likes || 0} ❤️
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1.5 text-xs font-black border border-white/10 tabular-nums">
              <Eye className="h-3.5 w-3.5 text-rose-400" />
              <span>{Number(live.viewer_count || 0)}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowShareSheet(true)}
              aria-label="Share LIVE"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white border border-white/10 hover:bg-black/85"
            >
              <Share2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void onEndLive()}
              aria-label="End LIVE"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-600/90 text-white shadow-lg hover:bg-rose-500"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1.5 max-w-[75%]">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-[10px] font-bold max-w-full">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping shrink-0" />
                <span className="truncate">{live.title}</span>
                <span className="text-white/50 shrink-0">· {live.category}</span>
              </div>
              {live.save_replay !== false && mtlRecordingStatus !== 'idle' && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-wider border',
                    mtlRecordingStatus === 'recording'
                      ? 'bg-rose-600/80 border-rose-400/50 text-white'
                      : 'bg-emerald-600/80 border-emerald-400/50 text-white'
                  )}
                >
                  {mtlRecordingStatus === 'recording' ? 'REC · 10m Max' : '10m Replay Ready'}
                </span>
              )}
            </div>

            {/* Host Mic / Camera / Flip / 1.0x Framing Controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void onToggleMic()}
                className={cn(
                  'flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold border border-white/15',
                  micOn ? 'bg-black/70 text-white' : 'bg-rose-600 text-white'
                )}
              >
                {micOn ? <Mic className="h-3 w-3 text-emerald-400" /> : <MicOff className="h-3 w-3" />}
                {micOn ? 'Mic On' : 'Muted'}
              </button>
              <button
                type="button"
                onClick={() => void onToggleCam()}
                className={cn(
                  'flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold border border-white/15',
                  camOn && !manualCamOff ? 'bg-black/70 text-white' : 'bg-rose-600 text-white'
                )}
              >
                {camOn && !manualCamOff ? (
                  <Video className="h-3 w-3 text-cyan-400" />
                ) : (
                  <VideoOff className="h-3 w-3" />
                )}
                {camOn && !manualCamOff ? 'Cam On' : 'Cam Off'}
              </button>
              <button
                type="button"
                onClick={() => void onFlipCamera()}
                aria-label="Flip camera"
                className="flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-bold text-white border border-white/15 hover:bg-black/85"
              >
                <RefreshCw className="h-3 w-3" /> Flip
              </button>
              <button
                type="button"
                onClick={() => setCameraFitMode((m) => (m === 'natural' ? 'fill' : 'natural'))}
                aria-label="Toggle camera framing"
                className="flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-bold text-white border border-white/15 hover:bg-black/85"
              >
                {cameraFitMode === 'natural' ? (
                  <>
                    <Minimize2 className="h-3 w-3 text-cyan-300" /> 1.0x
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3 w-3 text-amber-300" /> Fill
                  </>
                )}
              </button>
            </div>
          </div>

          <LiveTopGiftersStrip topGifters={topGifters} />
        </div>
      </header>

      {/* ── OVERLAYS, COMMENTS & HOST ACTION BAR ── */}
      <LiveOverlaysAndChat
        live={live}
        isHost
        comments={comments}
        commentsEndRef={commentsEndRef}
        pinnedComment={pinnedComment}
        activePoll={activePoll}
        activeQa={activeQa}
        myUserId={myUserId}
        pkRemainingSec={pkRemainingSec}
        floatingHearts={floatingHearts}
        giftBurst={giftBurst}
        commentInput={commentInput}
        setCommentInput={setCommentInput}
        isSendingComment={isSendingComment}
        isQaComment={isQaComment}
        setIsQaComment={setIsQaComment}
        onSendComment={handleSendComment}
        onModCommentClick={(c) => setModTargetComment(c)}
        onVotePoll={handleVotePoll}
        onClosePoll={async () => {
          await authFetch('/api/live/poll', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ liveId: live.$id, action: 'close_poll' }),
          });
          await onRefreshState();
        }}
        onCloseQa={async () => {
          await authFetch('/api/live/poll', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ liveId: live.$id, action: 'close_qa' }),
          });
          await onRefreshState();
        }}
        onPkAction={handlePkAction}
        rightControls={
          <>
            <button
              type="button"
              onClick={() => setShowGuestsSheet(true)}
              aria-label="Manage Guests"
              className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/70 border border-white/15 text-white hover:bg-black/85"
            >
              <Users className="h-5 w-5" />
              {cleanRequests.filter((r) => r.direction === 'REQUEST').length > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white shadow">
                  {cleanRequests.filter((r) => r.direction === 'REQUEST').length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowToolsSheet(true)}
              aria-label="Host LIVE tools"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/70 border border-white/15 text-white hover:bg-black/85"
            >
              <SlidersHorizontal className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={spawnHeart}
              aria-label="Send Heart"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-600/80 border border-rose-400/50 text-white shadow-lg active:scale-125 transition-transform"
            >
              <Heart className="h-5 w-5 fill-current" />
            </button>
          </>
        }
      />

      {/* Camera & Mic Permission Required Popup */}
      <Dialog open={Boolean(permissionError)} onOpenChange={() => {}}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-sm rounded-3xl border-white/10 bg-[#0d1018] text-white p-6 text-center z-[530]">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400 border border-rose-500/30">
            <Camera className="h-7 w-7" />
          </div>
          <DialogHeader className="space-y-2 text-center">
            <DialogTitle className="text-lg font-black">
              Allow camera &amp; mic to go live
            </DialogTitle>
            <DialogDescription className="text-xs text-white/70">
              {permissionError}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void onEndLive()}
              className="h-11 flex-1 rounded-xl border-white/15 bg-white/5 text-white"
            >
              End LIVE
            </Button>
            <Button
              type="button"
              onClick={() => void onRetryCamera()}
              className="h-11 flex-1 rounded-xl bg-rose-600 font-black text-white hover:bg-rose-500"
            >
              <RotateCcw className="mr-1.5 h-4 w-4" /> Retry
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <LiveHostModals
        live={live}
        guests={cleanGuests}
        requests={cleanRequests}
        videoGuests={videoGuests}
        audioGuests={audioGuests}
        showGuestsSheet={showGuestsSheet}
        setShowGuestsSheet={setShowGuestsSheet}
        showToolsSheet={showToolsSheet}
        setShowToolsSheet={setShowToolsSheet}
        showPkSheet={showPkSheet}
        setShowPkSheet={setShowPkSheet}
        pkCandidates={pkCandidates}
        modTargetComment={modTargetComment}
        setModTargetComment={setModTargetComment}
        beautyFilter={beautyFilter}
        setBeautyFilter={setBeautyFilter}
        faceSticker={faceSticker}
        setFaceSticker={setFaceSticker}
        lowBandwidth={lowBandwidth}
        setLowBandwidth={setLowBandwidth}
        pollQuestion={pollQuestion}
        setPollQuestion={setPollQuestion}
        pollOptA={pollOptA}
        setPollOptA={setPollOptA}
        pollOptB={pollOptB}
        setPollOptB={setPollOptB}
        qaPromptInput={qaPromptInput}
        setQaPromptInput={setQaPromptInput}
        onRespondRequest={handleRespondRequest}
        onGuestControl={handleGuestControl}
        onCreatePoll={handleCreatePoll}
        onCreateQa={handleCreateQa}
        onUpdateRoomSetting={handleUpdateRoomSetting}
        onLoadPkCandidates={loadPkCandidates}
        onPkAction={handlePkAction}
        onModComment={handleModComment}
        onInviteFromComment={async (targetUserId) => {
          await authFetch('/api/live/request-join', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              liveId: live.$id,
              action: 'invite',
              targetUserId,
              requestedType: 'video',
            }),
          });
          setModTargetComment(null);
          toast({ title: 'Guest Invite Sent' });
        }}
      />

      <LiveShareDialog
        open={showShareSheet}
        onOpenChange={setShowShareSheet}
        hostName={live.host_name}
        shareUrl={shareUrl}
        onCopied={() => toast({ title: 'Link Copied', description: shareUrl })}
      />
    </div>
  );
}

export function LiveHostScreen({
  initialLive,
  initialToken,
  initialServerUrl,
  initialSnapshot,
  initialBeautyFilter = 'none',
  initialLowBandwidth = true,
  onExit,
}: LiveHostScreenProps) {
  const { tier } = useNetwork();
  const { refreshActiveLives } = useLive();
  const { toast } = useToast();

  const [live, setLive] = useState<LiveStreamDoc>(initialLive);
  const [guests, setGuests] = useState<any[]>(
    (initialSnapshot?.guests || []).filter((g: any) => g.user_id !== initialLive.host_id)
  );
  const [requests, setRequests] = useState<any[]>(
    (initialSnapshot?.requests || []).filter((r: any) => r.user_id !== initialLive.host_id)
  );
  const [comments, setComments] = useState<any[]>(initialSnapshot?.comments || []);
  const [topGifters, setTopGifters] = useState<LiveTopGifter[]>(initialSnapshot?.topGifters || []);
  const [hostFollowerCount, setHostFollowerCount] = useState<number>(
    Number(initialSnapshot?.hostFollowerCount || 0)
  );

  const [beautyFilter, setBeautyFilter] = useState(initialBeautyFilter);
  const [faceSticker, setFaceSticker] = useState('none');
  const [lowBandwidth, setLowBandwidth] = useState(
    Boolean(tier === 'lite' || (initialLive.low_bandwidth_mode ?? initialLowBandwidth))
  );
  const [endedSummary, setEndedSummary] = useState<LiveEndAnalytics | null>(null);
  const recordedChunksRef = useRef<RecordedChunk[]>([]);
  const flushRecorderRef = useRef<(() => Promise<void>) | null>(null);

  // Local Host Camera & Mic state — DEFAULT Cam On + Mic On
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [manualCamOff, setManualCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const stopAllLocalTracks = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      localStreamRef.current = null;
    }
    setLocalStream(null);
  }, []);

  const acquireHostMedia = useCallback(
    async (mode: 'user' | 'environment' = facingMode) => {
      setCameraError(null);
      setPermissionError(null);

      const result = await requestMediaPermissionsAndStream({
        video: true,
        audio: true,
        facingMode: mode,
        preferPortraitHd: true,
      });

      if (!result.ok) {
        if (result.reason === 'denied' || result.reason === 'iframe-blocked') {
          setPermissionError(result.message);
        } else {
          setCameraError(result.message);
        }
        return;
      }

      const stream = result.stream;
      // Stop old stream only after replacement succeeded
      if (localStreamRef.current && localStreamRef.current !== stream) {
        localStreamRef.current.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
      }
      localStreamRef.current = stream;
      setLocalStream(stream);
      setCamOn(true);
      setMicOn(true);
      setManualCamOff(false);
    },
    [facingMode]
  );

  // Only enable native voice-communication AEC routing when a remote guest is speaking;
  // solo broadcasts stay in full-bandwidth media mic mode.
  const hasActiveRemoteSpeaker = guests.some((g) => g.status === 'ACTIVE' && !g.is_muted);
  useEffect(() => {
    setNativeVoiceCaptureMode(hasActiveRemoteSpeaker, true);
  }, [hasActiveRemoteSpeaker]);

  // Claim pre-started stream from GoLiveModal OR acquire fresh camera + mic immediately
  useEffect(() => {
    const handoffStream = consumePendingHostMediaStream(initialLive.$id);
    if (handoffStream) {
      localStreamRef.current = handoffStream;
      setLocalStream(handoffStream);
      setCamOn(true);
      setMicOn(true);
      setManualCamOff(false);
      setCameraError(null);
      setPermissionError(null);
    } else {
      void acquireHostMedia('user');
    }

    return () => {
      setNativeVoiceCaptureMode(false, false);
      stopAllLocalTracks();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLive.$id]);

  const handleToggleMic = async () => {
    const nextMic = !micOn;
    setMicOn(nextMic);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = nextMic;
    });
  };

  const handleToggleCam = async () => {
    if (camOn && !manualCamOff) {
      // Host manually turns camera OFF
      setManualCamOff(true);
      setCamOn(false);
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = false;
      });
    } else {
      // Host turns camera back ON
      setManualCamOff(false);
      const hasLiveVideo = localStreamRef.current
        ?.getVideoTracks()
        .some((t) => t.readyState === 'live');
      if (hasLiveVideo && localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.enabled = true;
        });
        setCamOn(true);
      } else {
        await acquireHostMedia(facingMode);
      }
    }
  };

  const handleFlipCamera = async () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    await acquireHostMedia(nextMode);
  };

  const refreshState = useCallback(async () => {
    try {
      const res = await authFetch(`/api/live/state?liveId=${encodeURIComponent(live.$id)}`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.live) return;

      setLive(data.live);
      setGuests(
        Array.isArray(data.guests)
          ? data.guests.filter((g: any) => g.user_id !== data.live.host_id)
          : []
      );
      setRequests(
        Array.isArray(data.requests)
          ? data.requests.filter((r: any) => r.user_id !== data.live.host_id)
          : []
      );
      setComments(Array.isArray(data.comments) ? data.comments : []);
      setTopGifters(Array.isArray(data.topGifters) ? data.topGifters : []);
      if (typeof data.hostFollowerCount === 'number') {
        setHostFollowerCount(data.hostFollowerCount);
      }
    } catch {}
  }, [live.$id]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshState();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refreshState]);

  const handleEndLive = async () => {
    try {
      await flushRecorderRef.current?.();
      stopAllLocalTracks();
      const res = await authFetch('/api/live/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveId: live.$id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not end LIVE');
      void refreshActiveLives();
      setEndedSummary(data.analytics);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err?.message });
      onExit();
    }
  };

  const initialLowBwRef = useRef(lowBandwidth);
  const roomOptions = useMemo(
    () => ({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: LIVE_AUDIO_CONSTRAINTS,
      videoCaptureDefaults: {
        resolution: VideoPresets.h360.resolution,
      },
      publishDefaults: {
        simulcast: false,
        audioPreset: initialLowBwRef.current
          ? AudioPresets.music
          : AudioPresets.musicHighQuality,
        dtx: false,
        red: true,
        videoEncoding: {
          maxBitrate: initialLowBwRef.current ? 220_000 : 420_000,
          maxFramerate: initialLowBwRef.current ? 15 : 20,
        },
      },
    }),
    []
  );
  const connectOptions = useMemo(
    () => ({
      autoSubscribe: true,
      maxRetries: 5,
      peerConnectionTimeout: 20000,
    }),
    []
  );

  if (endedSummary) {
    return (
      <LiveEndSummaryModal
        liveId={live.$id}
        title={live.title}
        saveReplayEnabled={live.save_replay !== false}
        analytics={endedSummary}
        recordedChunks={recordedChunksRef.current}
        onDone={onExit}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-[130] bg-black">
      <LiveKitRoom
        serverUrl={initialServerUrl}
        token={initialToken}
        connect
        audio={false}
        video={false}
        options={roomOptions}
        connectOptions={connectOptions}
        className="h-full w-full"
      >
        <RoomAudioRenderer />
        <HostRoomInner
          live={live}
          setLive={setLive}
          guests={guests}
          requests={requests}
          comments={comments}
          topGifters={topGifters}
          hostFollowerCount={hostFollowerCount}
          beautyFilter={beautyFilter}
          setBeautyFilter={setBeautyFilter}
          faceSticker={faceSticker}
          setFaceSticker={setFaceSticker}
          lowBandwidth={lowBandwidth}
          setLowBandwidth={setLowBandwidth}
          localStream={localStream}
          camOn={camOn}
          micOn={micOn}
          manualCamOff={manualCamOff}
          isFrontCamera={facingMode === 'user'}
          cameraError={cameraError}
          permissionError={permissionError}
          onRetryCamera={() => acquireHostMedia(facingMode)}
          onToggleCam={handleToggleCam}
          onToggleMic={handleToggleMic}
          onFlipCamera={handleFlipCamera}
          onRefreshState={refreshState}
          onEndLive={handleEndLive}
          recordedChunksRef={recordedChunksRef}
          flushRecorderRef={flushRecorderRef}
        />
      </LiveKitRoom>
    </div>
  );
}
