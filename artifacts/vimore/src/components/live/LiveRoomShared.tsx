'use client';

import {
  isTrackReference,
  VideoTrack,
  type TrackReferenceOrPlaceholder,
} from '@livekit/components-react';
import {
  Ban,
  BarChart2,
  CheckCircle2,
  Copy,
  Crown,
  Flag,
  Gift,
  Heart,
  HelpCircle,
  Loader2,
  LogOut,
  MessageCircleOff,
  Mic,
  MicOff,
  Pin,
  Send,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trash2,
  UserPlus,
  Users,
  Video,
  ArrowDownCircle,
  ArrowUpCircle,
  Wifi,
  X,
  Eye,
} from 'lucide-react';
import Link from 'next/link';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { isMediaUrl } from '@/lib/appwrite';
import { type LiveStreamDoc } from '@/context/LiveContext';
import {
  LIVE_BEAUTY_FILTERS,
  LIVE_FACE_STICKERS,
  formatLiveClock,
  type LiveTopGifter,
} from '@/lib/live-utils';
import {
  LIKE_PARTICLE_GIFS,
  getGiftGifUrl,
  isBigGift,
  isGoldenBorderGift,
} from '@/lib/gift-gifs';
import { cn } from '@/lib/utils';

export interface FloatingHeart {
  id: number;
  leftOffset: number;
  color: string;
  gifUrl?: string;
  speedMs?: number;
  scale?: number;
  driftX?: number;
}

export interface GiftBurst {
  id: string;
  senderName: string;
  giftName: string;
  giftEmoji: string;
  creditCost: number;
  giftId?: string;
  gifUrl?: string;
  isBig?: boolean;
  isGoldenBorder?: boolean;
}

const CONFETTI_PIECES = Array.from({ length: 24 }, (_, idx) => ({
  id: idx,
  left: `${(idx * 4.2 + (idx % 3) * 2) % 98}%`,
  delay: `${(idx % 6) * 0.14}s`,
  duration: `${2.2 + (idx % 5) * 0.35}s`,
  drift: `${(idx % 2 === 0 ? 1 : -1) * (16 + (idx % 4) * 14)}px`,
  color: ['#fbbf24', '#22d3ee', '#f43f5e', '#a855f7', '#34d399', '#ffffff'][idx % 6],
}));

export function LiveAudioGuestsStrip({
  audioGuests,
  participants,
}: {
  audioGuests: any[];
  participants: any[];
}) {
  if (audioGuests.length === 0) return null;
  return (
    <div className="absolute right-14 bottom-48 z-20 flex flex-col gap-2.5 sm:flex-row sm:bottom-28 sm:right-4">
      {audioGuests.map((guest) => {
        const participantObj = participants.find((p) => p.identity === guest.user_id);
        const isSpeaking = participantObj?.isSpeaking;
        return (
          <div
            key={guest.$id}
            className="flex flex-col items-center gap-1 rounded-2xl bg-black/70 p-2 border border-white/10"
          >
            <div className="relative">
              {isSpeaking && !guest.is_muted && (
                <span className="absolute -inset-1 rounded-full border-2 border-emerald-400 animate-ping" />
              )}
              <Avatar
                className={cn(
                  'h-12 w-12 border-2',
                  guest.is_muted ? 'border-white/30' : 'border-emerald-400'
                )}
              >
                {isMediaUrl(guest.avatar) && <AvatarImage src={guest.avatar} />}
                <AvatarFallback>{guest.name?.[0] || 'A'}</AvatarFallback>
              </Avatar>
              <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black border border-white/20">
                {guest.is_muted ? (
                  <MicOff className="h-2.5 w-2.5 text-rose-400" />
                ) : (
                  <Mic className="h-2.5 w-2.5 text-emerald-400 animate-pulse" />
                )}
              </span>
            </div>
            <span className="max-w-[64px] truncate text-[10px] font-bold text-white/90">
              {guest.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function LiveVideoGuestPane({
  guest,
  trackRef,
  participantObj,
  activeFilterCss,
  isHost,
  onManageGuests,
}: {
  guest: any;
  trackRef?: TrackReferenceOrPlaceholder;
  participantObj?: any;
  activeFilterCss: string;
  isHost: boolean;
  onManageGuests?: () => void;
}) {
  return (
    <div className="relative overflow-hidden bg-[#141722] border border-white/10">
      {trackRef && isTrackReference(trackRef) && !trackRef.publication.isMuted ? (
        <VideoTrack
          trackRef={trackRef}
          className="h-full w-full object-contain bg-black"
          style={activeFilterCss !== 'none' ? { filter: activeFilterCss } : undefined}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center">
          <Avatar className="h-16 w-16 border-2 border-cyan-400">
            {isMediaUrl(guest.avatar) && <AvatarImage src={guest.avatar} />}
            <AvatarFallback>{guest.name?.[0] || 'G'}</AvatarFallback>
          </Avatar>
          <p className="mt-2 text-xs font-bold text-white/70">{guest.name}</p>
        </div>
      )}
      <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-bold">
        <span>@{guest.username}</span>
        {(guest.is_muted || !participantObj?.isMicrophoneEnabled) && (
          <MicOff className="h-3 w-3 text-rose-400" />
        )}
      </div>
      {isHost && onManageGuests && (
        <button
          type="button"
          onClick={onManageGuests}
          className="absolute top-2 right-2 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-bold text-white/80 hover:bg-black/80"
        >
          Manage
        </button>
      )}
    </div>
  );
}

export function LiveTopGiftersStrip({ topGifters }: { topGifters: LiveTopGifter[] }) {
  if (!topGifters.length) return null;
  return (
    <div className="flex flex-col items-end gap-1">
      {topGifters.map((g, idx) => {
        const giftGif = getGiftGifUrl({
          giftId: g.lastGiftId,
          giftName: g.lastGiftName,
          giftEmoji: g.lastGiftEmoji,
        });
        return (
          <div
            key={g.userId}
            className="flex items-center gap-1.5 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-bold border border-white/15 shadow-md"
          >
            <Crown
              className={cn(
                'h-3 w-3 shrink-0',
                idx === 0 ? 'text-amber-400' : idx === 1 ? 'text-slate-300' : 'text-amber-600'
              )}
            />
            <Avatar className="h-4 w-4">
              {isMediaUrl(g.avatar) && <AvatarImage src={g.avatar} />}
              <AvatarFallback className="text-[8px]">{g.name?.[0] || 'G'}</AvatarFallback>
            </Avatar>
            <span className="max-w-[68px] truncate text-white">{g.name}</span>
            <img
              src={giftGif}
              alt={g.lastGiftName || 'Gift'}
              className="h-4 w-4 shrink-0 object-contain"
            />
            <span className="text-cyan-300 tabular-nums">{g.totalCredits}</span>
          </div>
        );
      })}
    </div>
  );
}

export function LiveOverlaysAndChat({
  live,
  isHost,
  comments,
  commentsEndRef,
  pinnedComment,
  activePoll,
  activeQa,
  myUserId,
  pkRemainingSec,
  floatingHearts,
  giftBurst,
  commentInput,
  setCommentInput,
  isSendingComment,
  isQaComment,
  setIsQaComment,
  onSendComment,
  onModCommentClick,
  onVotePoll,
  onClosePoll,
  onCloseQa,
  onPkAction,
  rightControls,
}: {
  live: LiveStreamDoc;
  isHost: boolean;
  comments: any[];
  commentsEndRef: React.RefObject<HTMLDivElement | null>;
  pinnedComment: any | null;
  activePoll: any | null;
  activeQa: any | null;
  myUserId: string;
  pkRemainingSec: number;
  floatingHearts: FloatingHeart[];
  giftBurst: GiftBurst | null;
  commentInput: string;
  setCommentInput: (v: string) => void;
  isSendingComment: boolean;
  isQaComment: boolean;
  setIsQaComment: React.Dispatch<React.SetStateAction<boolean>>;
  onSendComment: (e?: React.FormEvent) => Promise<void>;
  onModCommentClick: (c: any) => void;
  onVotePoll: (optionId: string) => Promise<void>;
  onClosePoll?: () => Promise<void>;
  onCloseQa?: () => Promise<void>;
  onPkAction: (action: 'invite' | 'accept' | 'decline' | 'end', targetLiveId?: string) => Promise<void>;
  rightControls: React.ReactNode;
}) {
  const pkHostScore = Number(live.pk_host_score || 0);
  const pkPartnerScore = Number(live.pk_partner_score || 0);
  const pkTotal = pkHostScore + pkPartnerScore;
  const pkHostPct = pkTotal > 0 ? Math.round((pkHostScore / pkTotal) * 100) : 50;

  return (
    <>
      {/* PK / Polls / Q&A Top Center Cards */}
      <div className="pointer-events-none relative z-30 px-3 pt-1 space-y-2">
        {live.pk_status === 'INCOMING' && isHost && (
          <div className="pointer-events-auto mx-auto max-w-md rounded-2xl border border-amber-400/40 bg-[#0d1018]/95 p-3 shadow-xl flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-black text-amber-300">⚔️ PK Battle Challenge!</p>
              <p className="truncate text-[11px] text-white/80">
                {live.pk_partner_name} (@{live.pk_partner_username}) invited you (5 mins)
              </p>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <Button size="sm" variant="ghost" onClick={() => void onPkAction('decline')} className="h-8 text-xs text-white/70">
                Decline
              </Button>
              <Button size="sm" onClick={() => void onPkAction('accept')} className="h-8 bg-amber-500 text-black font-black text-xs hover:bg-amber-400">
                Accept PK
              </Button>
            </div>
          </div>
        )}

        {(live.pk_status === 'ACTIVE' || live.pk_status === 'ENDED') && live.pk_partner_name && (
          <div className="pointer-events-auto mx-auto max-w-md rounded-2xl border border-white/15 bg-black/80 p-2.5 shadow-xl space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-black">
              <span className="text-cyan-300 truncate">
                {live.host_name}: {pkHostScore} C
              </span>
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] text-black font-black tabular-nums">
                {live.pk_status === 'ACTIVE' && pkRemainingSec > 0
                  ? `⚔️ ${formatLiveClock(pkRemainingSec)}`
                  : pkHostScore === pkPartnerScore
                  ? '🤝 TIE!'
                  : pkHostScore > pkPartnerScore
                  ? `🏆 ${live.host_name} Wins!`
                  : `🏆 ${live.pk_partner_name} Wins!`}
              </span>
              <span className="text-rose-400 truncate">
                {pkPartnerScore} C :{live.pk_partner_name}
              </span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-rose-500/80">
              <div
                className="h-full bg-cyan-400 transition-all duration-500"
                style={{ width: `${pkHostPct}%` }}
              />
            </div>
            {isHost && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void onPkAction('end')}
                  className="text-[10px] font-bold text-white/60 hover:text-white underline"
                >
                  Close PK Overlay
                </button>
              </div>
            )}
          </div>
        )}

        {activeQa && (
          <div className="pointer-events-auto max-w-xs rounded-2xl border border-violet-400/40 bg-violet-950/90 p-2.5 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-violet-300">
                ❓ Q&amp;A Sticker
              </span>
              {isHost && onCloseQa && (
                <button
                  type="button"
                  onClick={() => void onCloseQa()}
                  className="text-[10px] text-white/60 hover:text-white"
                >
                  Close
                </button>
              )}
            </div>
            <p className="mt-1 text-xs font-bold text-white">{activeQa.prompt}</p>
          </div>
        )}

        {activePoll && (
          <div className="pointer-events-auto max-w-xs rounded-2xl border border-cyan-400/40 bg-black/85 p-3 shadow-xl space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-cyan-300">
                📊 Live Poll
              </span>
              {isHost && onClosePoll && (
                <button
                  type="button"
                  onClick={() => void onClosePoll()}
                  className="text-[10px] text-white/60 hover:text-white"
                >
                  End Poll
                </button>
              )}
            </div>
            <p className="text-xs font-bold">{activePoll.question}</p>
            <div className="space-y-1.5">
              {(activePoll.options || []).map((opt: any) => {
                const totalVotes = (activePoll.options || []).reduce(
                  (s: number, o: any) => s + Number(o.votes || 0),
                  0
                );
                const pct = totalVotes > 0 ? Math.round((Number(opt.votes || 0) / totalVotes) * 100) : 0;
                const voted = activePoll.voterIds?.[myUserId] === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void onVotePoll(opt.id)}
                    className={cn(
                      'relative w-full overflow-hidden rounded-xl border px-3 py-1.5 text-left text-xs font-bold transition-all',
                      voted ? 'border-cyan-400 bg-cyan-500/20' : 'border-white/15 bg-white/5 hover:bg-white/10'
                    )}
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-cyan-500/25 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                    <div className="relative z-10 flex items-center justify-between">
                      <span>{opt.label}</span>
                      <span className="tabular-nums text-cyan-300">{pct}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Golden Border Flash (Crown / Trophy / Rocket) */}
      {giftBurst && (giftBurst.isGoldenBorder ?? isGoldenBorderGift(giftBurst.giftName, giftBurst.giftEmoji)) && (
        <div
          className="pointer-events-none fixed inset-0 z-[60] border-[5px] border-amber-400/90 animate-vimore-golden-border"
          aria-hidden="true"
        />
      )}

      {/* Confetti Rain for Big Gifts */}
      {giftBurst && (giftBurst.isBig ?? isBigGift(giftBurst.creditCost, giftBurst.giftName, giftBurst.giftEmoji)) && (
        <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" aria-hidden="true">
          {CONFETTI_PIECES.map((piece) => (
            <span
              key={`${giftBurst.id}-${piece.id}`}
              style={{
                left: piece.left,
                backgroundColor: piece.color,
                animationDelay: piece.delay,
                ['--confetti-dur' as any]: piece.duration,
                ['--confetti-dx' as any]: piece.drift,
              }}
              className="vimore-confetti-fall absolute -top-4 h-3 w-2 rounded-sm shadow-sm"
            />
          ))}
        </div>
      )}

      {/* Animated Gift GIF Celebration Overlay (Video continues uninterrupted behind) */}
      {giftBurst && (
        <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center px-6">
          <div
            key={giftBurst.id}
            className="vimore-live-gift-float flex flex-col items-center text-center"
          >
            <div className="relative flex items-center justify-center">
              <div
                className={cn(
                  'absolute -inset-6 rounded-full blur-2xl opacity-75',
                  (giftBurst.isGoldenBorder ?? isGoldenBorderGift(giftBurst.giftName, giftBurst.giftEmoji))
                    ? 'bg-amber-400/55'
                    : 'bg-cyan-400/45'
                )}
              />
              <Sparkles className="absolute -top-4 -left-4 h-6 w-6 text-amber-300 animate-ping" />
              <Sparkles className="absolute -top-2 -right-5 h-5 w-5 text-cyan-300 animate-pulse" />
              <img
                src={
                  giftBurst.gifUrl ||
                  getGiftGifUrl({
                    giftId: giftBurst.giftId,
                    giftName: giftBurst.giftName,
                    giftEmoji: giftBurst.giftEmoji,
                  })
                }
                alt={giftBurst.giftName}
                className={cn(
                  'relative z-10 object-contain drop-shadow-[0_14px_34px_rgba(0,0,0,0.75)]',
                  (giftBurst.isBig ?? isBigGift(giftBurst.creditCost, giftBurst.giftName, giftBurst.giftEmoji))
                    ? 'h-52 w-52 sm:h-60 sm:w-60'
                    : 'h-44 w-44 sm:h-52 sm:w-52'
                )}
              />
            </div>
            <div className="mt-1 rounded-full border border-white/25 bg-black/75 px-4 py-1.5 backdrop-blur-md shadow-xl">
              <p className="text-xs sm:text-sm font-black uppercase tracking-wider text-white">
                {giftBurst.senderName} sent {giftBurst.giftName}!
              </p>
              {giftBurst.creditCost > 0 && (
                <p className="text-[11px] font-black text-amber-300">
                  +{giftBurst.creditCost} Credits
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Like GIFs (Hearts, Fire, Stars flying from bottom-right to TOP of screen) */}
      <div className="pointer-events-none fixed inset-y-0 right-1.5 z-30 w-24 overflow-hidden">
        {floatingHearts.map((h) => {
          const gifUrl = h.gifUrl || LIKE_PARTICLE_GIFS[h.id % LIKE_PARTICLE_GIFS.length];
          return (
            <img
              key={h.id}
              src={gifUrl}
              alt=""
              aria-hidden="true"
              style={{
                right: `${Math.max(4, 14 + h.leftOffset)}px`,
                ['--float-duration' as any]: `${h.speedMs ?? 2700}ms`,
                ['--drift-x' as any]: `${h.driftX ?? 0}px`,
                width: `${Math.round(38 * (h.scale ?? 1))}px`,
                height: `${Math.round(38 * (h.scale ?? 1))}px`,
              }}
              className="vimore-like-float-top absolute bottom-20 object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]"
            />
          );
        })}
      </div>

      {/* Bottom Chat + Action Bar */}
      <div className="absolute inset-x-0 bottom-0 z-30 px-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] space-y-2.5">
        {pinnedComment && (
          <div className="max-w-[78%] rounded-xl border border-amber-400/30 bg-amber-950/85 px-3 py-1.5 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Pin className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span className="font-black text-amber-200 shrink-0">{pinnedComment.name}:</span>
              <span className="truncate text-white">{pinnedComment.content}</span>
            </div>
            {isHost && (
              <button
                type="button"
                onClick={() => onModCommentClick(pinnedComment)}
                className="text-[10px] font-bold text-amber-200 underline shrink-0"
              >
                Edit
              </button>
            )}
          </div>
        )}

        <div
          className="max-h-40 w-[76%] sm:w-[420px] overflow-y-auto space-y-1.5 pr-2 scrollbar-none"
        >
          {comments.slice(-30).map((c) => {
            const isGift = c.type === 'GIFT';
            const isSystem = c.type === 'SYSTEM' || c.type === 'JOIN';
            const isQa = c.type === 'QA';
            return (
              <div
                key={c.$id}
                onClick={() => {
                  if (isHost && c.user_id && c.user_id !== 'system' && c.user_id !== myUserId) {
                    onModCommentClick(c);
                  }
                }}
                className={cn(
                  'w-fit max-w-full rounded-2xl px-3 py-1.5 text-xs transition-colors',
                  isGift
                    ? 'bg-gradient-to-r from-amber-600/80 to-pink-600/80 border border-amber-300/30'
                    : isQa
                    ? 'bg-violet-700/85 border border-violet-400/30'
                    : isSystem
                    ? 'bg-black/60 text-white/80'
                    : 'bg-black/65 text-white',
                  isHost && c.user_id !== 'system' && 'cursor-pointer hover:bg-black/80'
                )}
              >
                {isQa && (
                  <span className="mr-1.5 rounded bg-violet-400 px-1 py-0.2 text-[9px] font-black text-black">
                    Q&amp;A
                  </span>
                )}
                {c.name && c.type !== 'SYSTEM' && (
                  <span className={cn('mr-1.5 font-black', isGift ? 'text-amber-300' : 'text-cyan-300')}>
                    {c.name}:
                  </span>
                )}
                <span className="break-words">{c.content}</span>
              </div>
            );
          })}
          <div ref={commentsEndRef} />
        </div>

        <div className="flex items-center gap-2">
          <form
            onSubmit={onSendComment}
            className="flex flex-1 min-w-0 items-center gap-1.5 rounded-full bg-black/75 px-3 py-1 border border-white/15 min-h-[44px]"
          >
            {activeQa && (
              <button
                type="button"
                onClick={() => setIsQaComment((p) => !p)}
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-black uppercase shrink-0',
                  isQaComment ? 'bg-violet-500 text-white' : 'bg-white/10 text-white/60'
                )}
              >
                Q
              </button>
            )}
            <input
              type="text"
              autoCorrect="on"
              autoComplete="on"
              autoCapitalize="sentences"
              spellCheck={true}
              value={commentInput}
              onChange={(e) => setCommentInput(e.target.value)}
              placeholder={isQaComment ? 'Ask a Q&A question...' : 'Add comment...'}
              maxLength={250}
              className="w-full min-w-0 bg-transparent text-xs sm:text-sm text-white placeholder:text-white/50 focus:outline-none"
            />
            {commentInput.trim() && (
              <button
                type="submit"
                disabled={isSendingComment}
                aria-label="Send comment"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white"
              >
                {isSendingComment ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </form>

          {rightControls}
        </div>
      </div>
    </>
  );
}

export function LiveShareDialog({
  open,
  onOpenChange,
  hostName,
  shareUrl,
  onCopied,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  hostName: string;
  shareUrl: string;
  onCopied: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-sm rounded-3xl border-white/10 bg-[#0d1018] text-white">
        <DialogHeader>
          <DialogTitle className="font-black italic uppercase tracking-tight">
            Share LIVE Stream
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs break-all text-cyan-300 font-mono">
            {shareUrl}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Watch ${hostName} LIVE on ViMore! ${shareUrl}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col items-center gap-1 rounded-2xl bg-[#25D366]/20 border border-[#25D366]/40 p-3 text-xs font-bold text-[#25D366]"
            >
              <span>📱</span> WhatsApp
            </a>
            <a
              href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col items-center gap-1 rounded-2xl bg-[#1877F2]/20 border border-[#1877F2]/40 p-3 text-xs font-bold text-[#60a5fa]"
            >
              <span>📘</span> Facebook
            </a>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  onCopied();
                  onOpenChange(false);
                } catch {}
              }}
              className="flex flex-col items-center gap-1 rounded-2xl bg-white/10 border border-white/15 p-3 text-xs font-bold text-white"
            >
              <Copy className="h-4 w-4" /> Copy Link
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function LiveHostModals({
  live,
  guests,
  requests,
  videoGuests,
  audioGuests,
  showGuestsSheet,
  setShowGuestsSheet,
  showToolsSheet,
  setShowToolsSheet,
  showPkSheet,
  setShowPkSheet,
  pkCandidates,
  modTargetComment,
  setModTargetComment,
  beautyFilter,
  setBeautyFilter,
  faceSticker,
  setFaceSticker,
  lowBandwidth,
  setLowBandwidth,
  pollQuestion,
  setPollQuestion,
  pollOptA,
  setPollOptA,
  pollOptB,
  setPollOptB,
  qaPromptInput,
  setQaPromptInput,
  onRespondRequest,
  onGuestControl,
  onCreatePoll,
  onCreateQa,
  onUpdateRoomSetting,
  onLoadPkCandidates,
  onPkAction,
  onModComment,
  onInviteFromComment,
}: {
  live: LiveStreamDoc;
  guests: any[];
  requests: any[];
  videoGuests: any[];
  audioGuests: any[];
  showGuestsSheet: boolean;
  setShowGuestsSheet: (v: boolean) => void;
  showToolsSheet: boolean;
  setShowToolsSheet: (v: boolean) => void;
  showPkSheet: boolean;
  setShowPkSheet: (v: boolean) => void;
  pkCandidates: any[];
  modTargetComment: any | null;
  setModTargetComment: (v: any | null) => void;
  beautyFilter: string;
  setBeautyFilter: (id: string) => void;
  faceSticker: string;
  setFaceSticker: (id: string) => void;
  lowBandwidth: boolean;
  setLowBandwidth: (v: boolean) => void;
  pollQuestion: string;
  setPollQuestion: (v: string) => void;
  pollOptA: string;
  setPollOptA: (v: string) => void;
  pollOptB: string;
  setPollOptB: (v: string) => void;
  qaPromptInput: string;
  setQaPromptInput: (v: string) => void;
  onRespondRequest: (id: string, decision: 'ACCEPT' | 'DECLINE', slotType?: 'video' | 'audio') => Promise<void>;
  onGuestControl: (action: 'mute' | 'unmute' | 'kick' | 'promote' | 'demote' | 'leave', guestId?: string) => Promise<void>;
  onCreatePoll: () => Promise<void>;
  onCreateQa: () => Promise<void>;
  onUpdateRoomSetting: (patch: Record<string, any>) => Promise<void>;
  onLoadPkCandidates: () => Promise<void>;
  onPkAction: (action: 'invite' | 'accept' | 'decline' | 'end', targetLiveId?: string) => Promise<void>;
  onModComment: (action: 'pin' | 'unpin' | 'delete' | 'mute_user' | 'block_user') => Promise<void>;
  onInviteFromComment: (userId: string) => Promise<void>;
}) {
  const cleanRequests = requests.filter(
    (r) => r.direction === 'REQUEST' && r.user_id !== live.host_id
  );
  const cleanGuests = guests.filter((g) => g.user_id !== live.host_id);

  return (
    <>
      {/* Host Guest Queue / Stage Manager */}
      <Dialog open={showGuestsSheet} onOpenChange={setShowGuestsSheet}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md rounded-3xl border-white/10 bg-[#0d1018] text-white">
          <DialogHeader>
            <DialogTitle className="font-black italic uppercase tracking-tight">
              Guest Stage Manager (Max 5)
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 max-h-[65dvh] overflow-y-auto pr-1">
            <div className="space-y-2">
              <p className="text-[11px] font-black uppercase tracking-widest text-white/50">
                On Stage ({cleanGuests.length}/5 · {videoGuests.length}/2 Video · {audioGuests.length}/3 Audio)
              </p>
              {cleanGuests.length === 0 ? (
                <p className="text-xs text-white/40">No active guests on stage yet.</p>
              ) : (
                cleanGuests.map((g) => (
                  <div
                    key={g.$id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/5 p-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar className="h-9 w-9">
                        {isMediaUrl(g.avatar) && <AvatarImage src={g.avatar} />}
                        <AvatarFallback>{g.name?.[0] || 'G'}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{g.name}</p>
                        <p className="text-[10px] text-cyan-300 uppercase font-bold">
                          Slot #{g.slot_index} · {g.slot_type}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="icon"
                        variant="ghost"
                        title={g.is_muted ? 'Unmute' : 'Mute'}
                        onClick={() => void onGuestControl(g.is_muted ? 'unmute' : 'mute', g.$id)}
                        className="h-8 w-8 rounded-xl bg-white/5"
                      >
                        {g.is_muted ? (
                          <MicOff className="h-3.5 w-3.5 text-rose-400" />
                        ) : (
                          <Mic className="h-3.5 w-3.5 text-emerald-400" />
                        )}
                      </Button>
                      {g.slot_type === 'audio' ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Promote to Video"
                          onClick={() => void onGuestControl('promote', g.$id)}
                          className="h-8 w-8 rounded-xl bg-white/5 text-cyan-300"
                        >
                          <ArrowUpCircle className="h-3.5 w-3.5" />
                        </Button>
                      ) : (
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Demote to Audio"
                          onClick={() => void onGuestControl('demote', g.$id)}
                          className="h-8 w-8 rounded-xl bg-white/5 text-amber-300"
                        >
                          <ArrowDownCircle className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Remove Guest"
                        onClick={() => void onGuestControl('kick', g.$id)}
                        className="h-8 w-8 rounded-xl bg-rose-500/15 text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2 border-t border-white/10 pt-3">
              <p className="text-[11px] font-black uppercase tracking-widest text-white/50">
                Request Queue ({cleanRequests.length})
              </p>
              {cleanRequests.length === 0 ? (
                <p className="text-xs text-white/40">No pending requests.</p>
              ) : (
                cleanRequests.map((r) => (
                  <div
                    key={r.$id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/5 p-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar className="h-9 w-9">
                        {isMediaUrl(r.avatar) && <AvatarImage src={r.avatar} />}
                        <AvatarFallback>{r.name?.[0] || 'R'}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{r.name}</p>
                        <p className="text-[10px] text-white/50">
                          Requested {r.requested_type}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <Button
                        size="sm"
                        onClick={() => void onRespondRequest(r.$id, 'ACCEPT', 'video')}
                        className="h-8 rounded-xl bg-cyan-500 text-black font-black text-[10px] px-2.5"
                      >
                        Video
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void onRespondRequest(r.$id, 'ACCEPT', 'audio')}
                        className="h-8 rounded-xl bg-emerald-500 text-black font-black text-[10px] px-2.5"
                      >
                        Audio
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void onRespondRequest(r.$id, 'DECLINE')}
                        className="h-8 rounded-xl text-rose-400 text-[10px] px-2"
                      >
                        Decline
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Host Tools Sheet */}
      <Dialog open={showToolsSheet} onOpenChange={setShowToolsSheet}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-lg max-h-[85dvh] overflow-y-auto overflow-x-hidden flex flex-col rounded-3xl border-white/10 bg-[#0d1018] text-white space-y-4">
          <DialogHeader>
            <DialogTitle className="font-black italic uppercase tracking-tight">
              Host Studio Controls
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-2 min-w-0">
            <Label className="text-[11px] font-black uppercase tracking-widest text-white/60">
              <Sparkles className="inline mr-1 h-3.5 w-3.5 text-pink-400" /> Beauty Filters
            </Label>
            <div className="flex w-full gap-2 overflow-x-auto pb-1">
              {LIVE_BEAUTY_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBeautyFilter(f.id)}
                  className={cn(
                    'shrink-0 rounded-xl px-3 py-2 text-xs font-bold border whitespace-nowrap',
                    beautyFilter === f.id
                      ? 'bg-rose-600 border-rose-400 text-white'
                      : 'bg-white/5 border-white/10 text-white/75'
                  )}
                >
                  {f.badge} {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 min-w-0">
            <Label className="text-[11px] font-black uppercase tracking-widest text-white/60">
              Face Effects
            </Label>
            <div className="flex w-full gap-2 overflow-x-auto pb-1">
              {LIVE_FACE_STICKERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setFaceSticker(s.id)}
                  className={cn(
                    'shrink-0 rounded-xl px-3 py-2 text-xs font-bold border whitespace-nowrap',
                    faceSticker === s.id
                      ? 'bg-purple-600 border-purple-400 text-white'
                      : 'bg-white/5 border-white/10 text-white/75'
                  )}
                >
                  {s.emoji} {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                <Swords className="h-4 w-4 shrink-0" /> PK Gift Battle (5 mins)
              </p>
              <p className="text-[11px] text-white/60">Challenge another live host head-to-head.</p>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setShowToolsSheet(false);
                void onLoadPkCandidates();
              }}
              className="shrink-0 rounded-xl bg-amber-500 text-black font-black text-xs"
            >
              Invite Host
            </Button>
          </div>

          <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <p className="text-xs font-black flex items-center gap-1.5 text-cyan-300">
              <BarChart2 className="h-4 w-4" /> Launch Live Poll
            </p>
            <Input
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Poll question..."
              className="h-9 rounded-xl border-white/10 bg-white/5 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                value={pollOptA}
                onChange={(e) => setPollOptA(e.target.value)}
                placeholder="Option 1"
                className="h-9 rounded-xl border-white/10 bg-white/5 text-xs"
              />
              <Input
                value={pollOptB}
                onChange={(e) => setPollOptB(e.target.value)}
                placeholder="Option 2"
                className="h-9 rounded-xl border-white/10 bg-white/5 text-xs"
              />
            </div>
            <Button size="sm" onClick={() => void onCreatePoll()} className="w-full rounded-xl bg-cyan-500 text-black font-black text-xs">
              Start Poll
            </Button>
          </div>

          <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <p className="text-xs font-black flex items-center gap-1.5 text-violet-300">
              <HelpCircle className="h-4 w-4" /> Pin Q&amp;A Sticker
            </p>
            <div className="flex gap-2">
              <Input
                value={qaPromptInput}
                onChange={(e) => setQaPromptInput(e.target.value)}
                placeholder="Ask me anything..."
                className="h-9 rounded-xl border-white/10 bg-white/5 text-xs"
              />
              <Button size="sm" onClick={() => void onCreateQa()} className="rounded-xl bg-violet-500 text-white font-black text-xs">
                Pin
              </Button>
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold">Profanity Filter</p>
                <p className="text-[10px] text-white/50">Auto-mask abusive words in live chat</p>
              </div>
              <Switch
                checked={live.profanity_filter !== false}
                onCheckedChange={(v) => void onUpdateRoomSetting({ profanityFilter: v })}
              />
            </div>
            <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
              <div>
                <p className="text-xs font-bold">Slow Mode Cooldown</p>
                <p className="text-[10px] text-white/50">Limit rapid viewer messages</p>
              </div>
              <select
                value={Number(live.slow_mode_seconds || 0)}
                onChange={(e) => void onUpdateRoomSetting({ slowModeSeconds: Number(e.target.value) })}
                className="rounded-xl border border-white/10 bg-[#151926] px-2.5 py-1.5 text-xs text-white"
              >
                <option value={0}>Off</option>
                <option value={5}>5 sec</option>
                <option value={10}>10 sec</option>
                <option value={30}>30 sec</option>
              </select>
            </div>
            <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
              <div>
                <p className="text-xs font-bold flex items-center gap-1">
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" /> Low Bandwidth Mode
                </p>
                <p className="text-[10px] text-white/50">Lower video quality on slow connections</p>
              </div>
              <Switch
                checked={lowBandwidth}
                onCheckedChange={(v) => {
                  setLowBandwidth(v);
                  void onUpdateRoomSetting({ lowBandwidthMode: v });
                }}
              />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* PK Candidates Dialog */}
      <Dialog open={showPkSheet} onOpenChange={setShowPkSheet}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-sm rounded-3xl border-white/10 bg-[#0d1018] text-white">
          <DialogHeader>
            <DialogTitle className="font-black italic uppercase tracking-tight">
              Challenge Active Host to PK
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {pkCandidates.length === 0 ? (
              <p className="text-xs text-white/50 py-6 text-center">
                No other hosts are streaming right now.
              </p>
            ) : (
              pkCandidates.map((c) => (
                <div key={c.$id} className="flex items-center justify-between rounded-2xl bg-white/5 p-2.5 border border-white/10">
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar className="h-9 w-9">
                      {isMediaUrl(c.host_avatar) && <AvatarImage src={c.host_avatar} />}
                      <AvatarFallback>{c.host_name?.[0] || 'H'}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold">{c.host_name}</p>
                      <p className="truncate text-[10px] text-white/50">{c.viewer_count || 0} watching</p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => void onPkAction('invite', c.$id)}
                    className="h-8 rounded-xl bg-amber-500 text-black font-black text-xs"
                  >
                    Battle
                  </Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Comment Moderation Dialog */}
      <Dialog open={Boolean(modTargetComment)} onOpenChange={(o) => !o && setModTargetComment(null)}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-xs rounded-3xl border-white/10 bg-[#0d1018] text-white space-y-2">
          <DialogHeader>
            <DialogTitle className="text-sm font-black">
              Moderate @{modTargetComment?.username}
            </DialogTitle>
          </DialogHeader>
          <p className="rounded-xl bg-white/5 p-2.5 text-xs text-white/80">
            &ldquo;{modTargetComment?.content}&rdquo;
          </p>
          <div className="space-y-1.5 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => void onModComment(modTargetComment?.is_pinned ? 'unpin' : 'pin')}
              className="w-full justify-start gap-2 rounded-xl border-white/10 bg-white/5 text-white"
            >
              <Pin className="h-4 w-4 text-amber-400" />
              {modTargetComment?.is_pinned ? 'Unpin Comment' : 'Pin Comment'}
            </Button>
            {modTargetComment?.user_id && modTargetComment.user_id !== live.host_id && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void onInviteFromComment(modTargetComment.user_id)}
                className="w-full justify-start gap-2 rounded-xl border-white/10 bg-white/5 text-white"
              >
                <UserPlus className="h-4 w-4 text-cyan-400" /> Invite to Join Stage
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => void onModComment('mute_user')}
              className="w-full justify-start gap-2 rounded-xl border-white/10 bg-white/5 text-white"
            >
              <MessageCircleOff className="h-4 w-4 text-amber-400" /> Mute User in Chat
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void onModComment('delete')}
              className="w-full justify-start gap-2 rounded-xl border-white/10 bg-white/5 text-rose-400"
            >
              <Trash2 className="h-4 w-4" /> Delete Comment
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void onModComment('block_user')}
              className="w-full justify-start gap-2 rounded-xl"
            >
              <Ban className="h-4 w-4" /> Block User from LIVE
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function LiveViewerReportDialog({
  open,
  onOpenChange,
  reportReason,
  setReportReason,
  onSubmitReport,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  reportReason: string;
  setReportReason: (v: string) => void;
  onSubmitReport: () => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-sm rounded-3xl border-white/10 bg-[#0d1018] text-white space-y-3">
        <DialogHeader>
          <DialogTitle className="font-black italic uppercase tracking-tight flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-500" /> Report LIVE Stream
          </DialogTitle>
        </DialogHeader>
        <Input
          value={reportReason}
          onChange={(e) => setReportReason(e.target.value)}
          placeholder="Describe the issue..."
          className="h-11 rounded-xl border-white/10 bg-white/5 text-white"
        />
        <Button
          type="button"
          onClick={() => void onSubmitReport()}
          className="h-11 w-full rounded-xl bg-rose-600 font-black uppercase text-white"
        >
          Submit Report
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function LiveViewerHeader({
  live,
  hostFollowerCount,
  isFollowingHost,
  onToggleFollow,
  onShare,
  onLeave,
  topGifters,
}: {
  live: LiveStreamDoc;
  hostFollowerCount: number;
  isFollowingHost: boolean;
  onToggleFollow: () => Promise<void>;
  onShare: () => void;
  onLeave: () => void;
  topGifters: LiveTopGifter[];
}) {
  return (
    <header className="relative z-30 px-3 pt-[max(0.85rem,env(safe-area-inset-top))] space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 rounded-full bg-black/70 p-1 pr-2.5 border border-white/10 max-w-[62vw]">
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
          <Button
            type="button"
            size="sm"
            onClick={() => void onToggleFollow()}
            className={cn(
              'h-7 rounded-full px-3 text-[10px] font-black uppercase tracking-wider shrink-0',
              isFollowingHost
                ? 'bg-white/15 text-white hover:bg-white/25'
                : 'bg-rose-600 text-white hover:bg-rose-500'
            )}
          >
            {isFollowingHost ? 'Following' : '+ Follow'}
          </Button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1.5 text-xs font-black border border-white/10 tabular-nums">
            <Eye className="h-3.5 w-3.5 text-rose-400" />
            <span>{Number(live.viewer_count || 0)}</span>
          </div>
          <button
            type="button"
            onClick={onShare}
            aria-label="Share LIVE"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white border border-white/10 hover:bg-black/85"
          >
            <Share2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave LIVE"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-600/90 text-white shadow-lg hover:bg-rose-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex items-start justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-[10px] font-bold max-w-[65%]">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping shrink-0" />
          <span className="truncate">{live.title}</span>
          <span className="text-white/50 shrink-0">· {live.category}</span>
        </div>
        <LiveTopGiftersStrip topGifters={topGifters} />
      </div>
    </header>
  );
}
