"use client";

import { useEffect } from "react";
import { AppErrorScreen } from "@/components/layout/app-error-screen";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[ViMore] Unhandled route error:", error);
  }, [error]);

  const handleRetry = () => {
    const msg = String(error?.message || "");
    const name = String(error?.name || "");
    if (
      name === "ChunkLoadError" ||
      msg.includes("ChunkLoadError") ||
      msg.includes("Loading chunk") ||
      msg.includes("Failed to fetch dynamically imported module")
    ) {
      window.location.reload();
      return;
    }
    reset();
  };

  return <AppErrorScreen onRetry={handleRetry} />;
}