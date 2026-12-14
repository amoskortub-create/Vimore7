'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  isTrackReference,
  LiveKitRoom,
  RoomAudioRenderer,
  VideoTrack,
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
} from '@livekit/components-react';
import {
  AudioPresets,
  ConnectionState,
  RemoteTrackPublication,
  RoomEvent,
  Track,
  VideoPresets,
} from 'livekit-client';
import {
  Flag,
  Gift,
  Heart,
  Loader2,
  LogOut,
  Maximize2,
  Mic,
  Minimize2,
  Users,
  Video,
} from 'lucide-react';
import Link from 'next/link';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { usePosts } from '@/context/PostContext';
import { useNetwork } from '@/context/NetworkContext';
import { useLive, type LiveStreamDoc } from '@/context/LiveContext';
import { useToast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/auth-fetch';
import { isMediaUrl } from '@/lib/appwrite';
import { LIVE_AUDIO_CONSTRAINTS, setNativeVoiceCaptureMode } from '@/lib/voice-audio';
import {
  LIVE_BEAUTY_FILTERS,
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
  LiveAudioGuestsStrip,
  LiveOverlaysAndChat,
  LiveShareDialog,
  LiveVideoGuestPane,
  LiveViewerHeader,
  LiveViewerReportDialog,
  type FloatingHeart,
  type GiftBurst,
} from './LiveRoomShared';
import { cn } from '@/lib/utils';

export interface LiveViewerScreenProps {
  initialLive: LiveStreamDoc;
  initialToken: string;
  initialServerUrl: string;
  initialSnapshot?: any;
  initialBeautyFilter?: string;
  initialLowBandwidth?: boolean;
  onExit: () => void;
}

function ViewerRoomInner({
  live,
  setLive,
  guests,
  requests,
  comments,
  topGifters,
  hostFollowerCount,
  isFollowingHost,
  setIsFollowingHost,
  myGuest,
  beautyFilter,
  onRefreshState,
  onLeaveViewer,
}: {
  live: LiveStreamDoc;
  setLive: React.Dispatch<React.SetStateAction<LiveStreamDoc>>;
  guests: any[];
  requests: any[];
  comments: any[];
  topGifters: LiveTopGifter[];
  hostFollowerCount: number;
  isFollowingHost: boolean;
  setIsFollowingHost: React.Dispatch<React.SetStateAction<boolean>>;
  myGuest: any | null;
  beautyFilter: string;
  onRefreshState: () => Promise<void>;
  onLeaveViewer: () => Promise<void>;
}) {
  const { currentUser, openGiftHub, toggleFollowUser, triggerHaptic } = usePosts();
  const { toast } = useToast();
  const room = useRoomContext();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const connectionState = useConnectionState();
  const participants = useParticipants();
  const remoteParticipants = useRemoteParticipants();
  const cameraTracks = useTracks([Track.Source.Camera], { onlySubscribed: false });

  const loggedHostSubRef = useRef(false);
  const [canPlaybackAudio, setCanPlaybackAudio] = useState(true);

  useEffect(() => {
    if (!room) return;
    setCanPlaybackAudio(room.canPlaybackAudio);
    const syncAudioStatus = () => {
      setCanPlaybackAudio(room.canPlaybackAudio);
    };
    const tryUnlockAudio = () => {
      if (!room.canPlaybackAudio) {
        void room.startAudio().then(() => setCanPlaybackAudio(room.canPlaybackAudio)).catch(() => {});
      }
    };
    room.on(RoomEvent.AudioPlaybackStatusChanged, syncAudioStatus);
    window.addEventListener('pointerdown', tryUnlockAudio, { passive: true });
    return () => {
      room.off(RoomEvent.AudioPlaybackStatusChanged, syncAudioStatus);
      window.removeEventListener('pointerdown', tryUnlockAudio);
    };
  }, [room]);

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
  const [showReportSheet, setShowReportSheet] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [pkRemainingSec, setPkRemainingSec] = useState(0);

  const commentsEndRef = useRef<HTMLDivElement | null>(null);

  const myUserId = currentUser?.$id || '';
  const isActiveGuest = Boolean(myGuest && myGuest.status === 'ACTIVE');
  const canPublishVideo = isActiveGuest && myGuest?.slot_type === 'video';
  const canPublishAudio = isActiveGuest && !myGuest?.is_muted;

  const myPendingRequest = requests.find(
    (r) => r.user_id === myUserId && r.direction === 'REQUEST' && r.status === 'PENDING'
  );
  const myPendingInvite = requests.find(
    (r) => r.user_id === myUserId && r.direction === 'INVITE' && r.status === 'PENDING'
  );

  // Explicitly subscribe to host tracks & log when Viewer receives Host stream
  useEffect(() => {
    if (!room) return;

    const ensureHostSubscribed = () => {
      const hostRemote = remoteParticipants.find((p) => p.identity === live.host_id);
      if (!hostRemote) return;
      hostRemote.trackPublications.forEach((pub) => {
        if (pub instanceof RemoteTrackPublication) {
          if (!pub.isSubscribed) {
            pub.setSubscribed(true);
          } else if (!loggedHostSubRef.current && pub.kind === Track.Kind.Video) {
            loggedHostSubRef.current = true;
            console.log('Viewer subscribed to host');
          }
        }
      });
    };

    ensureHostSubscribed();

    const onTrackSubscribed = (_track: any, _pub: any, participant: any) => {
      if (participant?.identity === live.host_id) {
        loggedHostSubRef.current = true;
        console.log('Viewer subscribed to host');
      }
    };
    const onTrackPublished = (pub: RemoteTrackPublication, participant: any) => {
      if (participant?.identity === live.host_id && !pub.isSubscribed) {
        pub.setSubscribed(true);
      }
    };

    room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
    room.on(RoomEvent.TrackPublished, onTrackPublished);
    return () => {
      room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
      room.off(RoomEvent.TrackPublished, onTrackPublished);
    };
  }, [room, remoteParticipants, live.host_id]);

  // Only enable viewer mic/cam if promoted to active guest stage
  useEffect(() => {
    if (connectionState !== ConnectionState.Connected) return;
    if (!canPublishVideo && isCameraEnabled) {
      void localParticipant.setCameraEnabled(false).catch(() => {});
    }
    if (!canPublishAudio && isMicrophoneEnabled) {
      void localParticipant.setMicrophoneEnabled(false).catch(() => {});
    }
    if (canPublishAudio && isActiveGuest && !myGuest?.is_muted && !isMicrophoneEnabled) {
      void localParticipant.setMicrophoneEnabled(true).catch(() => {});
    }
    if (canPublishVideo && isActiveGuest && !isCameraEnabled) {
      void localParticipant.setCameraEnabled(true).catch(() => {});
    }
    setNativeVoiceCaptureMode(Boolean(canPublishAudio && isActiveGuest), true);
  }, [
    connectionState,
    canPublishVideo,
    canPublishAudio,
    isActiveGuest,
    myGuest?.is_muted,
    isCameraEnabled,
    isMicrophoneEnabled,
    localParticipant,
  ]);

  useEffect(() => {
    return () => {
      setNativeVoiceCaptureMode(false, false);
    };
  }, []);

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
      toast({ variant: 'destructive', title: 'Chat Blocked', description: err?.message });
    } finally {
      setIsSendingComment(false);
    }
  };

  const handleOpenGift = () => {
    openGiftHub(
      {
        $id: live.host_id,
        name: live.host_name,
        username: live.host_username,
        avatar: live.host_avatar,
      },
      {
        liveId: live.$id,
        onSuccess: (result) => {
          const giftId = result?.gift?.gift_id ? String(result.gift.gift_id) : undefined;
          const giftEmoji = result?.gift?.gift_emoji || '🎁';
          const giftName = result?.gift?.gift_name || 'Gift';
          const creditCost = Number(result?.gift?.credit_cost || 0);
          const burstId = result?.gift?.$id || String(Date.now());
          lastSeenGiftIdRef.current = burstId;
          setGiftBurst({
            id: burstId,
            senderName: currentUser?.name || 'You',
            giftEmoji,
            giftName,
            creditCost,
            giftId,
            gifUrl: getGiftGifUrl({ giftId, giftName, giftEmoji }),
            isBig: isBigGift(creditCost, giftName, giftEmoji),
            isGoldenBorder: isGoldenBorderGift(giftName, giftEmoji),
          });
          void onRefreshState();
          window.setTimeout(() => setGiftBurst(null), 4500);
        },
      }
    );
  };

  const handleRequestJoin = async (requestedType: 'video' | 'audio') => {
    try {
      const res = await authFetch('/api/live/request-join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveId: live.$id, action: 'request', requestedType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not request to join');
      toast({
        title: 'Request Sent',
        description: `Waiting for ${live.host_name} to accept your ${requestedType} join request.`,
      });
      await onRefreshState();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Join Request Failed', description: err?.message });
    }
  };

  const handleRespondInvite = async (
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
      toast({ variant: 'destructive', title: 'Invite Failed', description: err?.message });
    }
  };

  const handleLeaveStage = async (guestId: string) => {
    try {
      await authFetch('/api/live/guest-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveId: live.$id, guestId, action: 'leave' }),
      });
      await onRefreshState();
    } catch {}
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

  const handleReportLive = async () => {
    if (!reportReason.trim()) return;
    try {
      await authFetch('/api/live/moderate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          liveId: live.$id,
          action: 'report',
          reason: reportReason.trim(),
        }),
      });
      setShowReportSheet(false);
      setReportReason('');
      toast({ title: 'Report Submitted', description: 'Moderators will review this LIVE immediately.' });
    } catch {}
  };

  const cleanGuests = useMemo(
    () => guests.filter((g) => g.user_id !== live.host_id),
    [guests, live.host_id]
  );
  const videoGuests = useMemo(
    () => cleanGuests.filter((g) => g.slot_type === 'video').slice(0, 2),
    [cleanGuests]
  );
  const audioGuests = useMemo(
    () => cleanGuests.filter((g) => g.slot_type === 'audio').slice(0, 3),
    [cleanGuests]
  );

  const hostRemoteParticipant = remoteParticipants.find((p) => p.identity === live.host_id);
  const hostTrack = cameraTracks.find((t) => t.participant.identity === live.host_id);
  const hostTrackMuted = Boolean(hostTrack?.publication?.isMuted);
  const hostHasLiveVideo = Boolean(hostTrack && !hostTrackMuted && hostTrack.publication?.isSubscribed);
  const hostExplicitCamOff = Boolean(
    connectionState === ConnectionState.Connected &&
      hostRemoteParticipant &&
      (!hostTrack || hostTrackMuted)
  );

  const activeFilterCss =
    LIVE_BEAUTY_FILTERS.find((f) => f.id === beautyFilter)?.css || 'none';
  const shareUrl = getLiveShareUrl(live.host_username);
  const pinnedComment = comments.find((c) => c.is_pinned || c.$id === live.pinned_comment_id) || null;
  const activePoll = (live as any).active_poll || null;
  const activeQa = (live as any).active_qa || null;

  return (
    <div
      className={cn(
        'relative h-[100dvh] w-full overflow-hidden bg-black text-white select-none',
        giftBurst?.isBig && 'animate-vimore-live-shake'
      )}
      onDoubleClick={spawnHeart}
    >
      {/* ── REMOTE HOST + GUEST VIDEO STAGE ── */}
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
            'relative overflow-hidden bg-[#10121a]',
            videoGuests.length === 2 && 'col-span-2'
          )}
        >
          {hostHasLiveVideo && hostTrack && isTrackReference(hostTrack) ? (
            <VideoTrack
              trackRef={hostTrack}
              className={cn(
                'h-full w-full bg-black',
                cameraFitMode === 'natural' ? 'object-contain' : 'object-cover'
              )}
              style={activeFilterCss !== 'none' ? { filter: activeFilterCss } : undefined}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-rose-950/60 via-[#0e1018] to-purple-950/60">
              {isMediaUrl(live.cover_url || live.host_avatar) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={live.cover_url || live.host_avatar}
                  alt={live.host_name}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover opacity-25"
                />
              )}
              <Avatar className="relative z-10 h-24 w-24 border-4 border-rose-500 shadow-2xl">
                {isMediaUrl(live.host_avatar) && <AvatarImage src={live.host_avatar} />}
                <AvatarFallback className="text-2xl">{live.host_name?.[0] || 'H'}</AvatarFallback>
              </Avatar>
              <p className="relative z-10 mt-3 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-white/80">
                {hostExplicitCamOff ? (
                  'Host Camera Off'
                ) : (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-400" />
                    Connecting to host stream...
                  </>
                )}
              </p>
            </div>
          )}
        </div>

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
              isHost={false}
            />
          );
        })}
      </div>

      {/* Subtle Edge-Only Gradient Scrim */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-32 bg-gradient-to-b from-black/65 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-56 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

      <LiveAudioGuestsStrip audioGuests={audioGuests} participants={participants} />

      <LiveViewerHeader
        live={live}
        hostFollowerCount={hostFollowerCount}
        isFollowingHost={isFollowingHost}
        onToggleFollow={async () => {
          const next = !isFollowingHost;
          setIsFollowingHost(next);
          await toggleFollowUser(live.host_username);
        }}
        onShare={() => setShowShareSheet(true)}
        onLeave={() => void onLeaveViewer()}
        topGifters={topGifters}
      />

      {!canPlaybackAudio && (
        <div className="relative z-40 mx-3 mt-1 flex justify-center">
          <button
            type="button"
            onClick={() => {
              void room.startAudio().then(() => setCanPlaybackAudio(room.canPlaybackAudio)).catch(() => {});
            }}
            className="rounded-full bg-amber-500 px-4 py-1.5 text-xs font-black uppercase tracking-wider text-black shadow-lg animate-pulse"
          >
            Tap to Enable LIVE Sound
          </button>
        </div>
      )}

      {/* Invited Guest Banner for Viewer */}
      {myPendingInvite && !isActiveGuest && (
        <div className="relative z-30 mx-3 mt-1">
          <div className="mx-auto max-w-md rounded-2xl border border-emerald-400/40 bg-emerald-950/95 p-3 flex items-center justify-between gap-2">
            <p className="text-xs font-bold">
              🎙️ {live.host_name} invited you to join the LIVE stage!
            </p>
            <div className="flex gap-1.5 shrink-0">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void handleRespondInvite(myPendingInvite.$id, 'DECLINE')}
                className="h-8 text-xs"
              >
                Decline
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  void handleRespondInvite(
                    myPendingInvite.$id,
                    'ACCEPT',
                    myPendingInvite.requested_type
                  )
                }
                className="h-8 bg-emerald-500 text-black font-black text-xs"
              >
                Join Stage
              </Button>
            </div>
          </div>
        </div>
      )}

      <LiveOverlaysAndChat
        live={live}
        isHost={false}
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
        onModCommentClick={() => {}}
        onVotePoll={handleVotePoll}
        onPkAction={async () => {}}
        rightControls={
          <>
            <button
              type="button"
              onClick={() => {
                if (myPendingRequest && !isActiveGuest) {
                  void authFetch('/api/live/request-join', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ liveId: live.$id, action: 'cancel' }),
                  }).then(() => onRefreshState());
                } else {
                  setShowGuestsSheet(true);
                }
              }}
              aria-label="Request to Join"
              className={cn(
                'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border',
                isActiveGuest
                  ? 'bg-emerald-500 border-emerald-300 text-black'
                  : 'bg-black/70 border-white/15 text-white hover:bg-black/85'
              )}
            >
              <Users className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setCameraFitMode((m) => (m === 'natural' ? 'fill' : 'natural'))}
              aria-label="Toggle video framing"
              title={cameraFitMode === 'natural' ? 'Switch to Fill view' : 'Switch to 1.0x natural view'}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/70 border border-white/15 text-white/90 hover:bg-black/85"
            >
              {cameraFitMode === 'natural' ? (
                <Minimize2 className="h-4 w-4 text-cyan-300" />
              ) : (
                <Maximize2 className="h-4 w-4 text-amber-300" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowReportSheet(true)}
              aria-label="Report LIVE"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/70 border border-white/15 text-white/80 hover:bg-black/85"
            >
              <Flag className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={spawnHeart}
              aria-label="Send Heart"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-600/80 border border-rose-400/50 text-white shadow-lg active:scale-125 transition-transform"
            >
              <Heart className="h-5 w-5 fill-current" />
            </button>
            <button
              type="button"
              onClick={handleOpenGift}
              aria-label="Send Gift"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-purple-600 text-white shadow-lg shadow-cyan-500/30 active:scale-95 transition-transform"
            >
              <Gift className="h-5 w-5" />
            </button>
          </>
        }
      />

      {/* Viewer Request-to-Join / Active Guest Sheet */}
      <Dialog open={showGuestsSheet} onOpenChange={setShowGuestsSheet}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md rounded-3xl border-white/10 bg-[#0d1018] text-white">
          <DialogHeader>
            <DialogTitle className="font-black italic uppercase tracking-tight">
              Join the LIVE Stage
            </DialogTitle>
          </DialogHeader>
          {isActiveGuest ? (
            <div className="space-y-4">
              <p className="text-xs text-white/70">
                You are currently on stage as a{' '}
                <strong className="text-cyan-300">{myGuest.slot_type}</strong> guest (Slot #
                {myGuest.slot_index}).
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}
                  className="flex-1 h-11 rounded-xl border-white/15 bg-white/5 text-white"
                >
                  {isMicrophoneEnabled ? 'Mute My Mic' : 'Unmute My Mic'}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    void handleLeaveStage(myGuest.$id);
                    setShowGuestsSheet(false);
                  }}
                  className="flex-1 h-11 rounded-xl font-black"
                >
                  <LogOut className="mr-1.5 h-4 w-4" /> Leave Stage
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-white/70">
                Slots 1–2 support Video + Audio. Slots 3–5 support Audio-only (low bandwidth).
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Button
                  type="button"
                  onClick={() => {
                    void handleRequestJoin('video');
                    setShowGuestsSheet(false);
                  }}
                  className="h-14 rounded-2xl bg-cyan-500 text-black font-black flex-col gap-0.5 hover:bg-cyan-400"
                >
                  <Video className="h-5 w-5" />
                  <span className="text-xs">Request Video</span>
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    void handleRequestJoin('audio');
                    setShowGuestsSheet(false);
                  }}
                  className="h-14 rounded-2xl bg-emerald-500 text-black font-black flex-col gap-0.5 hover:bg-emerald-400"
                >
                  <Mic className="h-5 w-5" />
                  <span className="text-xs">Request Audio</span>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <LiveShareDialog
        open={showShareSheet}
        onOpenChange={setShowShareSheet}
        hostName={live.host_name}
        shareUrl={shareUrl}
        onCopied={() => toast({ title: 'Link Copied', description: shareUrl })}
      />

      <LiveViewerReportDialog
        open={showReportSheet}
        onOpenChange={setShowReportSheet}
        reportReason={reportReason}
        setReportReason={setReportReason}
        onSubmitReport={handleReportLive}
      />
    </div>
  );
}

export function LiveViewerScreen({
  initialLive,
  initialToken,
  initialServerUrl,
  initialSnapshot,
  initialBeautyFilter = 'none',
  initialLowBandwidth = true,
  onExit,
}: LiveViewerScreenProps) {
  const { currentUser } = usePosts();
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
  const [isFollowingHost, setIsFollowingHost] = useState<boolean>(
    Boolean(initialSnapshot?.isFollowing)
  );
  const [viewerEndedNotice, setViewerEndedNotice] = useState(false);

  const leftOnceRef = useRef(false);
  const viewerEndedRef = useRef(false);
  const myUserId = currentUser?.$id || '';
  const lowBandwidth = Boolean(
    tier === 'lite' || (initialLive.low_bandwidth_mode ?? initialLowBandwidth)
  );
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
          maxBitrate: initialLowBwRef.current ? 200_000 : 380_000,
          maxFramerate: 15,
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
  const myGuest = guests.find((g) => g.user_id === myUserId && g.status === 'ACTIVE') || null;
  const shouldPublishAudio = Boolean(myGuest && !myGuest.is_muted);
  const shouldPublishVideo = Boolean(myGuest && myGuest.slot_type === 'video');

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
      if (typeof data.isFollowing === 'boolean') {
        setIsFollowingHost(data.isFollowing);
      }

      if (data.live.status !== 'LIVE' && !viewerEndedRef.current) {
        viewerEndedRef.current = true;
        setViewerEndedNotice(true);
      }
      if (Array.isArray(data.blockedUserIds) && myUserId && data.blockedUserIds.includes(myUserId)) {
        toast({
          variant: 'destructive',
          title: 'Removed from LIVE',
          description: 'Host blocked you from this room.',
        });
        onExit();
      }
    } catch {}
  }, [live.$id, myUserId, onExit, toast]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshState();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refreshState]);

  const handleLeaveViewer = useCallback(async () => {
    if (leftOnceRef.current) {
      onExit();
      return;
    }
    leftOnceRef.current = true;
    await authFetch('/api/live/leave', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ liveId: live.$id }),
    }).catch(() => {});
    void refreshActiveLives();
    onExit();
  }, [live.$id, onExit, refreshActiveLives]);

  useEffect(() => {
    if (myUserId && myUserId === live.host_id) return;
    const onUnload = () => {
      if (!leftOnceRef.current) {
        leftOnceRef.current = true;
        navigator.sendBeacon?.(
          '/api/live/leave',
          new Blob([JSON.stringify({ liveId: live.$id })], { type: 'application/json' })
        );
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      if (!leftOnceRef.current) {
        leftOnceRef.current = true;
        void authFetch('/api/live/leave', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ liveId: live.$id }),
        }).catch(() => {});
      }
    };
  }, [live.$id, live.host_id, myUserId]);

  if (viewerEndedNotice) {
    return (
      <div className="fixed inset-0 z-[150] flex flex-col items-center justify-center bg-[#080a10] p-6 text-center text-white">
        <Avatar className="h-24 w-24 border-4 border-white/15 mb-4">
          {isMediaUrl(live.host_avatar) && <AvatarImage src={live.host_avatar} />}
          <AvatarFallback className="text-2xl">{live.host_name?.[0] || 'H'}</AvatarFallback>
        </Avatar>
        <h2 className="text-2xl font-black italic uppercase tracking-tight">LIVE Ended</h2>
        <p className="mt-2 text-sm text-white/60">
          {live.host_name}&apos;s broadcast has ended. Check their profile for replays!
        </p>
        <div className="mt-6 flex gap-3">
          <Link href={`/profile/${encodeURIComponent(live.host_username)}`}>
            <Button variant="outline" className="h-11 rounded-2xl border-white/15 bg-white/5 text-white">
              View Profile
            </Button>
          </Link>
          <Button onClick={onExit} className="h-11 rounded-2xl bg-rose-600 px-6 font-black text-white">
            Back to Feed
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[130] bg-black">
      <LiveKitRoom
        serverUrl={initialServerUrl}
        token={initialToken}
        connect
        audio={shouldPublishAudio}
        video={shouldPublishVideo}
        options={roomOptions}
        connectOptions={connectOptions}
        className="h-full w-full"
      >
        <RoomAudioRenderer />
        <ViewerRoomInner
          live={live}
          setLive={setLive}
          guests={guests}
          requests={requests}
          comments={comments}
          topGifters={topGifters}
          hostFollowerCount={hostFollowerCount}
          isFollowingHost={isFollowingHost}
          setIsFollowingHost={setIsFollowingHost}
          myGuest={myGuest}
          beautyFilter={initialBeautyFilter}
          onRefreshState={refreshState}
          onLeaveViewer={handleLeaveViewer}
        />
      </LiveKitRoom>
    </div>
  );
}
