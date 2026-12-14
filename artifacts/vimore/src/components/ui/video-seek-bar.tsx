"use client";

import React, { useRef } from "react";
import { Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMediaTime, type SeekableVideoController } from "@/hooks/use-seekable-video";

interface VideoSeekBarProps {
  seek: SeekableVideoController;
  className?: string;
  showPlayButton?: boolean;
  rightSlot?: React.ReactNode;
}

export function VideoSeekBar({
  seek,
  className,
  showPlayButton = true,
  rightSlot,
}: VideoSeekBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const getRatioFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    seek.startDrag(getRatioFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !seek.isDragging) return;
    e.stopPropagation();
    seek.updateDrag(getRatioFromClientX(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
    seek.endDrag(getRatioFromClientX(e.clientX));
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    activePointerIdRef.current = null;
    seek.cancelDrag();
  };

  return (
    <div
      className={cn("flex items-center gap-2 select-none", className)}
      onClick={(e) => e.stopPropagation()}
    >
      {showPlayButton && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            seek.togglePlay();
          }}
          className="w-7 h-7 rounded-xl bg-black/50 backdrop-blur-sm border border-white/10 flex items-center justify-center flex-shrink-0 active:scale-90 transition-transform"
          aria-label={seek.isPlaying ? "Pause video" : "Play video"}
        >
          {seek.isPlaying ? (
            <svg className="w-3.5 h-3.5 text-white" fill="currentColor" viewBox="0 0 24 24">
              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
            </svg>
          ) : (
            <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
          )}
        </button>
      )}

      <div
        ref={trackRef}
        className="flex-1 py-2.5 -my-2.5 cursor-pointer touch-none relative flex items-center"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <div className="w-full h-1 bg-white/20 rounded-full relative">
          <div
            className="h-full bg-gradient-to-r from-primary to-purple-500 rounded-full transition-none"
            style={{ width: `${seek.progressPercent}%` }}
          />
          <div
            className={cn(
              "absolute top-1/2 -translate-y-1/2 bg-white rounded-full shadow-md -translate-x-1/2 border-2 border-primary transition-transform",
              seek.isDragging ? "w-4 h-4 scale-110" : "w-3.5 h-3.5"
            )}
            style={{ left: `${seek.progressPercent}%` }}
          />
          {seek.isDragging && seek.previewTime !== null && (
            <div
              className="absolute -top-7 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/85 border border-white/15 text-white text-[10px] font-bold tabular-nums pointer-events-none whitespace-nowrap shadow-md"
              style={{ left: `${seek.progressPercent}%` }}
            >
              {formatMediaTime(seek.previewTime)}
            </div>
          )}
        </div>
      </div>

      <span className="text-white/70 text-[9px] font-bold tabular-nums flex-shrink-0 whitespace-nowrap">
        {seek.isSeekingLoading
          ? "Loading..."
          : `${formatMediaTime(seek.displayTime)} / ${formatMediaTime(seek.duration)}`}
      </span>

      {rightSlot}
    </div>
  );
}
