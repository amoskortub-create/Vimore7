"use client";

import { useState, useEffect, useRef, useCallback } from "react";

/**
 * Converts any Appwrite or ViMore video URL into a constant, Range-seekable /view URL.
 * - Never uses /download links (forces full download & blocks Range seeks)
 * - Strips #t=... media fragments so src never mutates on play/pause
 */
export function toSeekableVideoUrl(rawUrl?: string | null): string {
  if (!rawUrl) return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  const withoutHash = trimmed.split("#")[0];

  // Rewrite Appwrite storage /download links to /view links that support HTTP Range requests
  let normalized = withoutHash.replace(
    /(\/storage\/buckets\/[^/]+\/files\/[^/?#]+)\/download(?=[?#]|$)/i,
    "$1/view"
  );

  // Strip accidental ?download= query params on same-origin or Appwrite URLs
  if (normalized.includes("?")) {
    const [base, query] = normalized.split("?");
    const sp = new URLSearchParams(query);
    sp.delete("download");
    const nextQs = sp.toString();
    normalized = nextQs ? `${base}?${nextQs}` : base;
  }

  return normalized;
}

export function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export interface UseSeekableVideoOptions {
  videoElement: HTMLVideoElement | null;
  src?: string | null;
  /** Optional external callback fired only for genuine fatal load errors (not seek retries). */
  onFatalError?: () => void;
}

export interface SeekableVideoController {
  isPlaying: boolean;
  duration: number;
  currentTime: number;
  displayTime: number;
  isDragging: boolean;
  previewTime: number | null;
  isSeekingLoading: boolean;
  progressPercent: number;
  seekTo: (targetTime: number, options?: { resumePlay?: boolean }) => void;
  togglePlay: () => void;
  startDrag: (ratio: number) => void;
  updateDrag: (ratio: number) => void;
  endDrag: (finalRatio?: number) => void;
  cancelDrag: () => void;
  resetPosition: () => void;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function useSeekableVideo({
  videoElement,
  src,
  onFatalError,
}: UseSeekableVideoOptions): SeekableVideoController {
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [previewTime, setPreviewTime] = useState<number | null>(null);
  const [isSeekingLoading, setIsSeekingLoading] = useState(false);

  const isDraggingRef = useRef(false);
  const savedTimeRef = useRef(0);
  const previewTimeRef = useRef<number | null>(null);
  const pendingSeekTargetRef = useRef<number | null>(null);
  const pendingResumePlayRef = useRef(false);
  const seekRetryAttemptedRef = useRef(false);
  const durationRef = useRef(0);
  const currentTimeRef = useRef(0);

  const seekTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadingDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onFatalErrorRef = useRef(onFatalError);
  onFatalErrorRef.current = onFatalError;

  const clearSeekTimers = useCallback(() => {
    if (seekTimeoutRef.current) {
      clearTimeout(seekTimeoutRef.current);
      seekTimeoutRef.current = null;
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (loadingDelayRef.current) {
      clearTimeout(loadingDelayRef.current);
      loadingDelayRef.current = null;
    }
  }, []);

  // Reset controller state only when the actual media source changes
  useEffect(() => {
    clearSeekTimers();
    isDraggingRef.current = false;
    savedTimeRef.current = 0;
    previewTimeRef.current = null;
    pendingSeekTargetRef.current = null;
    pendingResumePlayRef.current = false;
    seekRetryAttemptedRef.current = false;
    durationRef.current = 0;
    currentTimeRef.current = 0;
    setIsPlaying(false);
    setDuration(0);
    setCurrentTime(0);
    setIsDragging(false);
    setPreviewTime(null);
    setIsSeekingLoading(false);
  }, [src, clearSeekTimers]);

  useEffect(() => {
    return () => clearSeekTimers();
  }, [clearSeekTimers]);

  const applyNativeSeek = useCallback(
    (video: HTMLVideoElement, target: number) => {
      if (video.readyState >= 1) {
        try {
          video.currentTime = target;
        } catch {
          // Will be retried by seek failure handler
        }
      }
    },
    []
  );

  const handleSeekFailure = useCallback(
    (video: HTMLVideoElement | null) => {
      const target = pendingSeekTargetRef.current;
      if (target === null || !video) return;

      clearSeekTimers();
      // Keep displayed position at target; never snap back to savedTimeRef
      currentTimeRef.current = target;
      setCurrentTime(target);
      setIsSeekingLoading(true);

      if (!seekRetryAttemptedRef.current) {
        seekRetryAttemptedRef.current = true;
        retryTimerRef.current = setTimeout(() => {
          if (pendingSeekTargetRef.current === null) return;
          applyNativeSeek(video, target);
          seekTimeoutRef.current = setTimeout(() => {
            handleSeekFailure(video);
          }, 4500);
        }, 250);
      } else {
        // Retry also timed out / failed: keep target time, stop loading spinner
        pendingSeekTargetRef.current = null;
        pendingResumePlayRef.current = false;
        setIsSeekingLoading(false);
      }
    },
    [applyNativeSeek, clearSeekTimers]
  );

  const seekTo = useCallback(
    (targetTime: number, options?: { resumePlay?: boolean }) => {
      const video = videoElement;
      if (!video) return;

      const knownDuration =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : durationRef.current;
      const clampedTarget =
        knownDuration > 0
          ? clamp(targetTime, 0, Math.max(0, knownDuration - 0.05))
          : Math.max(0, targetTime);

      clearSeekTimers();
      pendingSeekTargetRef.current = clampedTarget;
      pendingResumePlayRef.current = options?.resumePlay ?? true;
      seekRetryAttemptedRef.current = false;

      // Immediately reflect target position in UI so it never jumps back
      currentTimeRef.current = clampedTarget;
      setCurrentTime(clampedTarget);

      // Show "Loading..." if seek takes more than a brief moment (or immediately on retry)
      loadingDelayRef.current = setTimeout(() => {
        if (pendingSeekTargetRef.current !== null) {
          setIsSeekingLoading(true);
        }
      }, 160);

      // Expose seekTo helper directly on the element as well
      try {
        (video as HTMLVideoElement & { seekTo?: (t: number) => void }).seekTo = (t: number) =>
          seekTo(t, { resumePlay: true });
      } catch {
        /* ignore */
      }

      applyNativeSeek(video, clampedTarget);

      seekTimeoutRef.current = setTimeout(() => {
        handleSeekFailure(video);
      }, 4000);
    },
    [videoElement, clearSeekTimers, applyNativeSeek, handleSeekFailure]
  );

  // Wire HTMLVideoElement listeners without destroying/recreating element
  useEffect(() => {
    const video = videoElement;
    if (!video) return;

    try {
      (video as HTMLVideoElement & { seekTo?: (t: number) => void }).seekTo = (t: number) =>
        seekTo(t, { resumePlay: true });
    } catch {
      /* ignore */
    }

    const syncDuration = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        durationRef.current = video.duration;
        setDuration(video.duration);
      }
    };

    const handleLoadedMetadata = () => {
      syncDuration();
      if (pendingSeekTargetRef.current !== null && video.readyState >= 1) {
        applyNativeSeek(video, pendingSeekTargetRef.current);
      }
    };

    const handleTimeUpdate = () => {
      if (isDraggingRef.current || pendingSeekTargetRef.current !== null) {
        return;
      }
      const nextTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      currentTimeRef.current = nextTime;
      setCurrentTime(nextTime);
    };

    const handleSeeked = () => {
      if (pendingSeekTargetRef.current === null) {
        if (!isDraggingRef.current && Number.isFinite(video.currentTime)) {
          currentTimeRef.current = video.currentTime;
          setCurrentTime(video.currentTime);
        }
        return;
      }

      const target = pendingSeekTargetRef.current;
      clearSeekTimers();
      pendingSeekTargetRef.current = null;
      seekRetryAttemptedRef.current = false;
      setIsSeekingLoading(false);

      const resolvedTime = Number.isFinite(video.currentTime) ? video.currentTime : target;
      currentTimeRef.current = resolvedTime;
      setCurrentTime(resolvedTime);

      if (pendingResumePlayRef.current) {
        pendingResumePlayRef.current = false;
        video.play().catch(() => {});
      }
    };

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => setIsPlaying(false);

    const handleWaiting = () => {
      if (pendingSeekTargetRef.current !== null) {
        setIsSeekingLoading(true);
      }
    };

    const handleStalled = () => {
      if (pendingSeekTargetRef.current !== null) {
        setIsSeekingLoading(true);
      }
    };

    const handleError = () => {
      if (pendingSeekTargetRef.current !== null) {
        // Do NOT reset to old time; show Loading... and retry seek once
        handleSeekFailure(video);
        return;
      }
      setIsPlaying(false);
      onFatalErrorRef.current?.();
    };

    if (video.readyState >= 1) {
      syncDuration();
    }
    setIsPlaying(!video.paused && !video.ended);

    video.addEventListener("loadedmetadata", handleLoadedMetadata);
    video.addEventListener("durationchange", syncDuration);
    video.addEventListener("timeupdate", handleTimeUpdate);
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("ended", handleEnded);
    video.addEventListener("waiting", handleWaiting);
    video.addEventListener("stalled", handleStalled);
    video.addEventListener("error", handleError);

    return () => {
      video.removeEventListener("loadedmetadata", handleLoadedMetadata);
      video.removeEventListener("durationchange", syncDuration);
      video.removeEventListener("timeupdate", handleTimeUpdate);
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("waiting", handleWaiting);
      video.removeEventListener("stalled", handleStalled);
      video.removeEventListener("error", handleError);
    };
  }, [videoElement, seekTo, applyNativeSeek, clearSeekTimers, handleSeekFailure]);

  const togglePlay = useCallback(() => {
    const video = videoElement;
    if (!video) return;
    if (video.paused || video.ended) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [videoElement]);

  const startDrag = useCallback(
    (ratio: number) => {
      const video = videoElement;
      const total = durationRef.current || (video?.duration ?? 0);
      savedTimeRef.current = video ? video.currentTime : currentTimeRef.current;

      // Pause playback while user drags without reloading video
      if (video && !video.paused) {
        video.pause();
      }

      isDraggingRef.current = true;
      setIsDragging(true);

      const safeRatio = clamp(ratio, 0, 1);
      const preview = total > 0 ? safeRatio * total : 0;
      previewTimeRef.current = preview;
      setPreviewTime(preview);
    },
    [videoElement]
  );

  const updateDrag = useCallback((ratio: number) => {
    if (!isDraggingRef.current) return;
    const total = durationRef.current;
    const safeRatio = clamp(ratio, 0, 1);
    const preview = total > 0 ? safeRatio * total : 0;
    previewTimeRef.current = preview;
    setPreviewTime(preview);
  }, []);

  const endDrag = useCallback(
    (finalRatio?: number) => {
      if (!isDraggingRef.current) return;
      const total = durationRef.current || (videoElement?.duration ?? 0);
      const targetTime =
        finalRatio !== undefined && total > 0
          ? clamp(finalRatio, 0, 1) * total
          : previewTimeRef.current ?? savedTimeRef.current;

      isDraggingRef.current = false;
      setIsDragging(false);
      previewTimeRef.current = null;
      setPreviewTime(null);

      // Call seekTo ONCE on release and resume playback from newTime
      seekTo(targetTime, { resumePlay: true });
    },
    [seekTo, videoElement]
  );

  const cancelDrag = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    previewTimeRef.current = null;
    setPreviewTime(null);
  }, []);

  const resetPosition = useCallback(() => {
    clearSeekTimers();
    isDraggingRef.current = false;
    pendingSeekTargetRef.current = null;
    pendingResumePlayRef.current = false;
    seekRetryAttemptedRef.current = false;
    currentTimeRef.current = 0;
    setIsDragging(false);
    setPreviewTime(null);
    setIsSeekingLoading(false);
    setCurrentTime(0);
    setIsPlaying(false);
  }, [clearSeekTimers]);

  const displayTime = isDragging && previewTime !== null ? previewTime : currentTime;
  const progressPercent = duration > 0 ? clamp((displayTime / duration) * 100, 0, 100) : 0;

  return {
    isPlaying,
    duration,
    currentTime,
    displayTime,
    isDragging,
    previewTime,
    isSeekingLoading,
    progressPercent,
    seekTo,
    togglePlay,
    startDrag,
    updateDrag,
    endDrag,
    cancelDrag,
    resetPosition,
  };
}
