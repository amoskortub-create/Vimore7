"use client";

import { useState, useEffect, useRef } from "react";
import { isIOSDevice, fetchMediaAsBlob } from "@/lib/ios-media";
import { isLocalDeviceUri } from "@/lib/ads-network-shared";
import { ImageOff } from "lucide-react";

interface IOSImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  fallback?: string;
}

function deriveRetryUrl(src: string, fallback?: string): string | null {
  if (fallback && fallback !== src && !isLocalDeviceUri(fallback)) {
    return fallback;
  }
  const qIdx = src.indexOf("?");
  if (qIdx !== -1 && /\/api\/file\//.test(src)) {
    const stripped = src.slice(0, qIdx);
    if (stripped && stripped !== src) return stripped;
  }
  return null;
}

export function IOSImage({
  src,
  alt,
  fallback,
  className,
  style,
  onClick,
  loading = "lazy",
  decoding = "async",
  ...rest
}: IOSImageProps) {
  const [activeSrc, setActiveSrc] = useState<string>(src);
  const [displaySrc, setDisplaySrc] = useState<string>(src);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFetchingError, setIsFetchingError] = useState(false);
  const isIOS = useRef(false);
  const blobUrlRef = useRef<string | null>(null);
  const hasHandledError = useRef(false);
  const retriedFallbackRef = useRef(false);

  useEffect(() => {
    isIOS.current = isIOSDevice();
  }, []);

  useEffect(() => {
    retriedFallbackRef.current = false;
    hasHandledError.current = false;
    setErrorMessage(null);
    setActiveSrc(src);
  }, [src, fallback]);

  useEffect(() => {
    if (!activeSrc || isLocalDeviceUri(activeSrc)) {
      console.error("Image failed to load", {
        src: activeSrc,
        reason: !activeSrc ? "empty URL" : "blocked local device URI",
      });
      setErrorMessage("Image failed to load");
      return;
    }

    setErrorMessage(null);
    hasHandledError.current = false;

    if (!isIOS.current) {
      setDisplaySrc(activeSrc);
      return;
    }

    let cancelled = false;
    fetchMediaAsBlob(activeSrc)
      .then((blobUrl) => {
        if (cancelled) return;
        blobUrlRef.current = blobUrl;
        setDisplaySrc(blobUrl);
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        console.error("Image failed to load", { src: activeSrc, error: msg });
        const retryUrl = !retriedFallbackRef.current ? deriveRetryUrl(activeSrc, fallback) : null;
        if (retryUrl) {
          retriedFallbackRef.current = true;
          setActiveSrc(retryUrl);
          return;
        }
        setErrorMessage(msg);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSrc, fallback]);

  const handleError = async () => {
    if (hasHandledError.current) return;
    hasHandledError.current = true;

    const retryUrl = !retriedFallbackRef.current ? deriveRetryUrl(activeSrc, fallback) : null;
    if (retryUrl) {
      console.error("Image failed to load, retrying original URL", {
        failedSrc: activeSrc,
        retryUrl,
      });
      retriedFallbackRef.current = true;
      setActiveSrc(retryUrl);
      return;
    }

    setIsFetchingError(true);
    try {
      const res = await fetch(activeSrc, { method: "HEAD", credentials: "omit" });
      if (!res.ok) {
        console.error("Image failed to load", {
          src: activeSrc,
          status: res.status,
          statusText: res.statusText,
        });
        setErrorMessage(`HTTP ${res.status}${res.statusText ? " " + res.statusText : ""}`);
      } else {
        console.error("Image failed to load", {
          src: activeSrc,
          reason: "media failed to render",
        });
        setErrorMessage("Image failed to load");
      }
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : "network or CORS request failed";
      console.error("Image failed to load", { src: activeSrc, error: msg });
      setErrorMessage(msg);
    } finally {
      setIsFetchingError(false);
    }
  };

  if (isFetchingError) {
    return (
      <div
        className={`flex items-center justify-center bg-secondary/20 ${className ?? ""}`}
        style={style}
        onClick={onClick}
      >
        <div className="w-5 h-5 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-secondary/20 text-center p-4 gap-2 ${className ?? ""}`}
        style={style}
        onClick={onClick}
      >
        <ImageOff className="h-8 w-8 text-muted-foreground/40 shrink-0" />
        <p className="text-[10px] font-bold text-muted-foreground leading-relaxed max-w-[240px]">
          Image failed to load:{" "}
          <span className="text-destructive">{errorMessage}</span>
        </p>
      </div>
    );
  }

  return (
    <img
      src={displaySrc}
      alt={alt}
      loading={loading}
      decoding={decoding}
      className={className}
      style={style}
      onClick={onClick}
      onError={handleError}
      {...rest}
    />
  );
}
