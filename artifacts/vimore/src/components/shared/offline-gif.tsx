"use client";

import { useEffect, useState } from "react";
import { cacheGifOffline, getCachedGifBlobUrl } from "@/lib/offline-cache";
import { resolveGifFallbackUrl, resolveGifRenderUrl } from "@/lib/vimore-gifs";

interface OfflineGifImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
}

export function OfflineGifImage({ src, alt, ...props }: OfflineGifImageProps) {
  const primarySrc = resolveGifRenderUrl(src);
  const fallbackSrc = resolveGifFallbackUrl(src);
  const [resolvedSrc, setResolvedSrc] = useState<string>(primarySrc);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setResolvedSrc(primarySrc);

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      Promise.resolve()
        .then(async () => {
          return (
            (await getCachedGifBlobUrl(primarySrc)) ||
            (fallbackSrc ? await getCachedGifBlobUrl(fallbackSrc) : null) ||
            (await getCachedGifBlobUrl(src))
          );
        })
        .then((cached) => {
          if (active && cached) {
            objectUrl = cached;
            setResolvedSrc(cached);
          }
        });
    } else {
      void cacheGifOffline(primarySrc);
    }

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, primarySrc, fallbackSrc]);

  const handleError = async (e: React.SyntheticEvent<HTMLImageElement>) => {
    if (fallbackSrc && resolvedSrc !== fallbackSrc && !resolvedSrc.startsWith("blob:")) {
      setResolvedSrc(fallbackSrc);
      void cacheGifOffline(fallbackSrc);
      return;
    }
    if (resolvedSrc.startsWith("blob:")) {
      props.onError?.(e);
      return;
    }
    const cached =
      (await getCachedGifBlobUrl(primarySrc)) ||
      (fallbackSrc ? await getCachedGifBlobUrl(fallbackSrc) : null) ||
      (await getCachedGifBlobUrl(src));
    if (cached) {
      setResolvedSrc(cached);
      return;
    }
    props.onError?.(e);
  };

  return (
    <img
      {...props}
      src={resolvedSrc}
      alt={alt}
      referrerPolicy={props.referrerPolicy || "no-referrer"}
      onError={handleError}
    />
  );
}
