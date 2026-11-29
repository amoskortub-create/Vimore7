'use client';

let pendingEntry: { liveId: string; stream: MediaStream; createdAt: number } | null = null;

export function setPendingHostMediaStream(liveId: string, stream: MediaStream) {
  if (pendingEntry && pendingEntry.stream !== stream) {
    try {
      pendingEntry.stream.getTracks().forEach((t) => t.stop());
    } catch {}
  }
  pendingEntry = { liveId, stream, createdAt: Date.now() };
}

export function consumePendingHostMediaStream(liveId: string): MediaStream | null {
  if (!pendingEntry || pendingEntry.liveId !== liveId) return null;
  const { stream } = pendingEntry;
  const hasLiveVideo = stream.getVideoTracks().some((t) => t.readyState === 'live');
  if (!hasLiveVideo) {
    try {
      stream.getTracks().forEach((t) => t.stop());
    } catch {}
    pendingEntry = null;
    return null;
  }
  pendingEntry = null;
  return stream;
}

export function clearPendingHostMediaStream() {
  if (!pendingEntry) return;
  try {
    pendingEntry.stream.getTracks().forEach((t) => t.stop());
  } catch {}
  pendingEntry = null;
}
