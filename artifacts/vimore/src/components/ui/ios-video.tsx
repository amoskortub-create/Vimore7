"use client";

import { forwardRef, useMemo } from "react";
import { toSeekableVideoUrl } from "@/hooks/use-seekable-video";

interface IOSVideoProps extends React.VideoHTMLAttributes<HTMLVideoElement> {
  src: string;
  poster?: string;
  onFetchError?: (msg: string) => void;
}

/**
 * Direct Range-seekable video element wrapper.
 * - Never converts video streams to blob: URLs (preserves HTTP Range seeking)
 * - Keeps the underlying <video> element alive across errors/retries during seek
 */
export const IOSVideo = forwardRef<HTMLVideoElement, IOSVideoProps>(function IOSVideo(
  {
    src,
    poster,
    className,
    style,
    children,
    muted = false,
    controls,
    playsInline = true,
    preload = "metadata",
    onFetchError,
    onError,
    ...rest
  },
  ref
) {
  const seekableSrc = useMemo(() => toSeekableVideoUrl(src), [src]);

  const handleError: React.ReactEventHandler<HTMLVideoElement> = (e) => {
    onError?.(e);
    if (onFetchError) {
      const mediaErr = e.currentTarget?.error;
      onFetchError(mediaErr?.message || "media failed to render");
    }
  };

  return (
    <video
      ref={ref}
      src={seekableSrc}
      poster={poster}
      className={className}
      style={style}
      playsInline={playsInline}
      muted={muted}
      controls={controls}
      preload={preload}
      onError={handleError}
      {...rest}
    >
      {children}
    </video>
  );
});
