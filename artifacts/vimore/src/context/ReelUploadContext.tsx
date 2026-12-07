'use client';
import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { BUCKET, ID } from '@/lib/appwrite';
import { uploadLargeViaClient, uploadViaClient } from '@/lib/upload';
import { authFetch } from '@/lib/auth-fetch';
import {
  validateAndCompressVideo,
  COMPRESS_THRESHOLD_BYTES,
  MAX_APPWRITE_FILE_BYTES,
  MAX_VIDEO_DURATION_SEC,
} from '@/lib/video-compress';
import { safeJson } from '@/lib/utils';

export type UploadStatus = 'compressing' | 'uploading' | 'done' | 'error';

export type ReelUploadJob = {
  id: string;
  progress: number;
  label: string;
  status: UploadStatus;
  error?: string;
  retryable?: boolean;
};

type SelectedSound = {
  id: string;
  title: string;
  artist: string;
  startTime: number;
  fileId: string;
};

export type ReelUploadPayload = {
  clips: Blob[];
  totalDuration: number;
  effect: string;
  caption: string;
  visibility: 'public' | 'friends' | 'private';
  allowComments: boolean;
  allowDuet: boolean;
  allowDownloads: boolean;
  selectedSound: SelectedSound | null;
  userId: string;
  username: string;
  coverBlob: Blob | null;
  skipCompression?: boolean; // set true for camera-recorded clips (already compressed)
};

type CtxValue = {
  job: ReelUploadJob | null;
  startUpload: (payload: ReelUploadPayload) => Promise<void>;
  retryUpload: () => void;
  dismissJob: () => void;
};

const Ctx = createContext<CtxValue>({
  job: null,
  startUpload: async () => {},
  retryUpload: () => {},
  dismissJob: () => {},
});

export function ReelUploadProvider({ children }: { children: React.ReactNode }) {
  const [job, setJob] = useState<ReelUploadJob | null>(null);

  // Keep last payload so retry can replay it
  const lastPayloadRef = useRef<ReelUploadPayload | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runUpload = useCallback(async (payload: ReelUploadPayload) => {
    const id = `reel-${Date.now()}`;
    abortRef.current = new AbortController();
    const { signal } = abortRef.current;

    setJob({ id, progress: 0, label: 'Preparing…', status: 'compressing' });

    try {
      // ── STEP 1: Combine clips (avoid wrapping a single File in another Blob) ──
      const firstClip = payload.clips[0];
      const actualType = firstClip?.type || 'video/mp4';
      const ext = actualType.includes('mp4') ? 'mp4' : actualType.includes('quicktime') ? 'mov' : 'webm';
      const rawFile =
        payload.clips.length === 1 && firstClip instanceof File
          ? firstClip
          : new File(
              payload.clips.length === 1 ? [firstClip] : [new Blob(payload.clips, { type: actualType })],
              `reel_${Date.now()}.${ext}`,
              { type: actualType }
            );

      let videoFile = rawFile;
      let videoDuration = payload.totalDuration;

      // ── STEP 2: Validate (max 2h) & Compress (> 400 MB) ────────────────
      if (!payload.skipCompression || rawFile.size > COMPRESS_THRESHOLD_BYTES) {
        setJob(j => j ? {
          ...j,
          status: 'compressing',
          progress: 2,
          label: rawFile.size > COMPRESS_THRESHOLD_BYTES
            ? 'Large file (> 400 MB) — compressing…'
            : 'Checking video…',
        } : j);
        const result = await validateAndCompressVideo(rawFile, {
          maxDurationSec: MAX_VIDEO_DURATION_SEC,
          compressThresholdBytes: COMPRESS_THRESHOLD_BYTES,
          maxFileBytes: MAX_APPWRITE_FILE_BYTES,
          targetVideoBitrate: 1_800_000,
          targetAudioBitrate: 96_000,
          maxWidth: 1280,
          maxHeight: 720,
          signal,
          onProgress: (pct, label) => {
            setJob(j => j ? { ...j, progress: Math.round(2 + pct * 18), label } : j);
          },
        });
        videoFile = result.file;
        videoDuration = result.duration || payload.totalDuration;
      } else if (videoFile.size > MAX_APPWRITE_FILE_BYTES) {
        throw new Error('Video exceeds the 500 MB storage limit.');
      }

      if (signal.aborted) throw new Error('Upload cancelled');

      // ── STEP 3: Client-side Appwrite video upload (7 MB chunks) ─────────
      setJob(j => j ? { ...j, status: 'uploading', progress: 20, label: 'Uploading video…' } : j);

      if (signal.aborted) throw new Error('Upload cancelled');

      const videoFileId = ID.unique();
      await uploadLargeViaClient(videoFile, BUCKET.REEL_MEDIA, videoFileId, {
        signal,
        onProgress: (pct) => {
          const display = Math.round(20 + pct * 58);
          setJob(j => j ? { ...j, progress: display, label: `Uploading… ${display}%` } : j);
        },
      });

      if (signal.aborted) throw new Error('Upload cancelled');

      // ── STEP 4: Cover image (non-critical, tiny file) ─────────────────
      let coverFileId: string | null = null;
      if (payload.coverBlob) {
        try {
          const coverFile = new File([payload.coverBlob], `cover_${Date.now()}.jpg`, { type: 'image/jpeg' });
          const coverId = ID.unique();
          await uploadViaClient(coverFile, BUCKET.REEL_MEDIA, coverId);
          coverFileId = coverId;
        } catch { /* non-critical */ }
      }

      setJob(j => j ? { ...j, progress: 82, label: 'Saving post…' } : j);

      // ── STEP 5: Create DB record (tiny JSON call, not binary) ─────────
      const res = await authFetch('/api/upload/reel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoFileId,
          coverFileId,
          userId: payload.userId,
          username: payload.username,
          caption: payload.caption,
          totalDuration: videoDuration,
          effect: payload.effect,
          visibility: payload.visibility,
          allowComments: payload.allowComments,
          allowDuet: payload.allowDuet,
          allowDownloads: payload.allowDownloads,
          selectedSound: payload.selectedSound,
        }),
        signal,
      });

      const data = await safeJson<any>(res, {});
      if (!res.ok || !data.ok) throw new Error(data.error || `Server error ${res.status}`);

      setJob(j => j ? { ...j, progress: 95, label: 'Publishing…' } : j);
      await new Promise(r => setTimeout(r, 400));
      setJob(j => j ? { ...j, progress: 100, label: 'Posted!', status: 'done' } : j);
      setTimeout(() => setJob(null), 4000);

    } catch (e: unknown) {
      if (e instanceof Error && e.message === 'Upload cancelled') {
        setJob(null);
        return;
      }
      const msg = e instanceof Error ? e.message : 'Upload failed.';
      setJob(j => j ? { ...j, status: 'error', error: msg, label: 'Upload failed', retryable: true } : j);
      throw e;
    }
  }, []);

  const startUpload = useCallback((payload: ReelUploadPayload) => {
    lastPayloadRef.current = payload;
    return runUpload(payload);
  }, [runUpload]);

  const retryUpload = useCallback(() => {
    const payload = lastPayloadRef.current;
    if (!payload) return;
    void runUpload(payload).catch(() => {});
  }, [runUpload]);

  const dismissJob = useCallback(() => {
    abortRef.current?.abort();
    setJob(null);
  }, []);

  return (
    <Ctx.Provider value={{ job, startUpload, retryUpload, dismissJob }}>
      {children}
    </Ctx.Provider>
  );
}

export const useReelUpload = () => useContext(Ctx);
