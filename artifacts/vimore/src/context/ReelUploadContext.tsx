'use client';
import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { BUCKET, ID } from '@/lib/appwrite';
import { uploadLargeViaClient, uploadViaClient } from '@/lib/upload';
import { VIDEO_UPLOAD_CHUNK_SIZE, warmDirectUploadAuth } from '@/lib/chunked-upload';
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

export type PreUploadState = {
  progress: number;
  done: boolean;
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
  skipCompression?: boolean; // set true for camera-recorded or pre-validated clips
};

type ResumeUploadState = {
  payload: ReelUploadPayload;
  videoFile: File;
  videoDuration: number;
  videoFileId: string;
  uploadedOffset: number;
  uploadedDone: boolean;
};

type PreUploadEntry = {
  file: File;
  fileId: string;
  abortController: AbortController;
  uploadedOffset: number;
  pct: number;
  done: boolean;
  resolvedId?: string;
  error?: unknown;
  promise: Promise<string>;
  onLiveProgress?: (pct: number) => void;
};

type CtxValue = {
  job: ReelUploadJob | null;
  preuploadState: PreUploadState | null;
  startUpload: (payload: ReelUploadPayload) => Promise<void>;
  preuploadVideo: (file: File) => void;
  cancelPreupload: () => void;
  retryUpload: () => void;
  dismissJob: () => void;
};

const Ctx = createContext<CtxValue>({
  job: null,
  preuploadState: null,
  startUpload: async () => {},
  preuploadVideo: () => {},
  cancelPreupload: () => {},
  retryUpload: () => {},
  dismissJob: () => {},
});

export function ReelUploadProvider({ children }: { children: React.ReactNode }) {
  const [job, setJob] = useState<ReelUploadJob | null>(null);
  const [preuploadState, setPreuploadState] = useState<PreUploadState | null>(null);

  // Keep last payload + resumable upload checkpoint so Retry picks up from the last chunk
  const lastPayloadRef = useRef<ReelUploadPayload | null>(null);
  const resumeRef = useRef<ResumeUploadState | null>(null);
  const preUploadRef = useRef<PreUploadEntry | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const cancelPreupload = useCallback(() => {
    const entry = preUploadRef.current;
    if (entry) {
      preUploadRef.current = null;
      entry.abortController.abort();
    }
    setPreuploadState(null);
  }, []);

  const preuploadVideo = useCallback((file: File) => {
    // Cancel any stale pre-upload first
    if (preUploadRef.current) {
      preUploadRef.current.abortController.abort();
      preUploadRef.current = null;
    }

    warmDirectUploadAuth();

    if (!file || file.size <= 0 || file.size > COMPRESS_THRESHOLD_BYTES) {
      setPreuploadState(null);
      return;
    }

    const abortController = new AbortController();
    const initialFileId = ID.unique();
    const entry: PreUploadEntry = {
      file,
      fileId: initialFileId,
      abortController,
      uploadedOffset: 0,
      pct: 0,
      done: false,
      promise: Promise.resolve(initialFileId),
    };

    setPreuploadState({ progress: 1, done: false });

    entry.promise = uploadLargeViaClient(file, BUCKET.REEL_MEDIA, initialFileId, {
      chunkSize: VIDEO_UPLOAD_CHUNK_SIZE,
      signal: abortController.signal,
      onChunkUploaded: (nextOffset, resolvedId) => {
        entry.uploadedOffset = nextOffset;
        entry.fileId = resolvedId;
      },
      onProgress: (pct) => {
        entry.pct = pct;
        if (entry.onLiveProgress) {
          entry.onLiveProgress(pct);
        } else if (preUploadRef.current === entry) {
          setPreuploadState({
            progress: Math.min(99, Math.max(1, Math.round(pct * 100))),
            done: false,
          });
        }
      },
    })
      .then((uploadedId) => {
        entry.done = true;
        entry.pct = 1;
        entry.resolvedId = uploadedId;
        if (preUploadRef.current === entry) {
          setPreuploadState({ progress: 100, done: true });
        }
        return uploadedId;
      })
      .catch((err) => {
        entry.error = err;
        if (preUploadRef.current === entry) {
          setPreuploadState(null);
        }
        throw err;
      });

    // Prevent unhandled rejection warnings while user is still editing caption
    entry.promise.catch(() => {});
    preUploadRef.current = entry;
  }, []);

  const runUpload = useCallback(async (payload: ReelUploadPayload, isRetry = false) => {
    const id = `reel-${Date.now()}`;
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    // Synchronously adopt matching pre-upload before any await so modal resetForm() never aborts it
    const firstClip = payload.clips[0];
    let adoptedPreUpload: PreUploadEntry | null = null;
    if (!isRetry && payload.clips.length === 1 && preUploadRef.current && preUploadRef.current.file === firstClip) {
      adoptedPreUpload = preUploadRef.current;
      preUploadRef.current = null;
      setPreuploadState(null);
      signal.addEventListener('abort', () => adoptedPreUpload?.abortController.abort(), { once: true });
    } else if (!isRetry && preUploadRef.current) {
      preUploadRef.current.abortController.abort();
      preUploadRef.current = null;
      setPreuploadState(null);
    }

    const existingResume =
      isRetry && resumeRef.current && resumeRef.current.payload === payload
        ? resumeRef.current
        : null;

    if (!existingResume) {
      resumeRef.current = null;
    }

    const initialDisplayPct = adoptedPreUpload
      ? (adoptedPreUpload.done ? 82 : Math.max(20, Math.round(20 + adoptedPreUpload.pct * 58)))
      : existingResume && existingResume.videoFile.size > 0
        ? Math.round(20 + (existingResume.uploadedOffset / existingResume.videoFile.size) * 58)
        : 0;

    setJob({
      id,
      progress: initialDisplayPct,
      label: adoptedPreUpload?.done
        ? 'Saving post…'
        : adoptedPreUpload
          ? `Uploading… ${initialDisplayPct}%`
          : existingResume
            ? `Resuming upload… ${initialDisplayPct}%`
            : 'Preparing…',
      status: adoptedPreUpload || existingResume ? 'uploading' : 'compressing',
    });

    // Kick off cover image upload in parallel with video upload instead of waiting until the end
    const coverUploadPromise: Promise<string | null> = payload.coverBlob
      ? (() => {
          const coverFile = new File([payload.coverBlob], `cover_${Date.now()}.jpg`, { type: 'image/jpeg' });
          const coverId = ID.unique();
          return uploadViaClient(coverFile, BUCKET.REEL_MEDIA, coverId)
            .then(() => coverId)
            .catch(() => null);
        })()
      : Promise.resolve(null);

    try {
      let videoFile: File;
      let videoDuration: number;
      let videoFileId: string;
      let initialOffset = 0;

      if (existingResume) {
        videoFile = existingResume.videoFile;
        videoDuration = existingResume.videoDuration;
        videoFileId = existingResume.videoFileId;
        initialOffset = existingResume.uploadedOffset;
      } else if (adoptedPreUpload) {
        videoFile = adoptedPreUpload.file;
        videoDuration = payload.totalDuration;
        videoFileId = adoptedPreUpload.fileId;
        initialOffset = adoptedPreUpload.uploadedOffset;

        resumeRef.current = {
          payload,
          videoFile,
          videoDuration,
          videoFileId,
          uploadedOffset: initialOffset,
          uploadedDone: adoptedPreUpload.done,
        };
      } else {
        warmDirectUploadAuth();

        // ── STEP 1: Combine clips (avoid wrapping a single File in another Blob) ──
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

        videoFile = rawFile;
        videoDuration = payload.totalDuration;

        // ── STEP 2: Validate (max 2h) & Compress (> 400 MB) ────────────────
        const canSkipValidation =
          rawFile.size <= COMPRESS_THRESHOLD_BYTES &&
          (payload.skipCompression || payload.totalDuration > 0);

        if (!canSkipValidation && (!payload.skipCompression || rawFile.size > COMPRESS_THRESHOLD_BYTES)) {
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
            knownDuration: payload.totalDuration,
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

        videoFileId = ID.unique();
        resumeRef.current = {
          payload,
          videoFile,
          videoDuration,
          videoFileId,
          uploadedOffset: 0,
          uploadedDone: false,
        };
      }

      if (signal.aborted) throw new Error('Upload cancelled');

      // ── STEP 3: Upload video in fast chunks with live XHR progress & resume ──
      if (adoptedPreUpload?.done && adoptedPreUpload.resolvedId) {
        videoFileId = adoptedPreUpload.resolvedId;
        if (resumeRef.current && resumeRef.current.payload === payload) {
          resumeRef.current.videoFileId = videoFileId;
          resumeRef.current.uploadedDone = true;
        }
      } else if (!existingResume?.uploadedDone) {
        let completedViaPreUpload = false;

        if (adoptedPreUpload && !adoptedPreUpload.error) {
          try {
            adoptedPreUpload.onLiveProgress = (pct) => {
              const display = Math.round(20 + pct * 58);
              setJob(j => j ? { ...j, status: 'uploading', progress: display, label: `Uploading… ${display}%` } : j);
            };
            const uploadedId = await adoptedPreUpload.promise;
            videoFileId = uploadedId;
            completedViaPreUpload = true;
            if (resumeRef.current && resumeRef.current.payload === payload) {
              resumeRef.current.videoFileId = uploadedId;
              resumeRef.current.uploadedDone = true;
            }
          } catch (preErr) {
            if (signal.aborted || (preErr instanceof Error && preErr.message === 'Upload cancelled')) {
              throw new Error('Upload cancelled');
            }
            // Fall through to resumable upload from the last committed chunk offset
            initialOffset = adoptedPreUpload.uploadedOffset;
            videoFileId = adoptedPreUpload.fileId;
          }
        } else if (adoptedPreUpload?.error) {
          initialOffset = adoptedPreUpload.uploadedOffset;
          videoFileId = adoptedPreUpload.fileId;
        }

        if (!completedViaPreUpload) {
          const resumePct = videoFile.size > 0 ? Math.round(20 + (initialOffset / videoFile.size) * 58) : 20;
          setJob(j => j ? {
            ...j,
            status: 'uploading',
            progress: Math.max(20, resumePct),
            label: initialOffset > 0 ? `Resuming upload… ${resumePct}%` : 'Uploading video…',
          } : j);

          const uploadedId = await uploadLargeViaClient(videoFile, BUCKET.REEL_MEDIA, videoFileId, {
            chunkSize: VIDEO_UPLOAD_CHUNK_SIZE,
            signal,
            initialOffset,
            onChunkUploaded: (nextOffset, resolvedId) => {
              if (resumeRef.current && resumeRef.current.payload === payload) {
                resumeRef.current.uploadedOffset = nextOffset;
                resumeRef.current.videoFileId = resolvedId;
              }
            },
            onProgress: (pct) => {
              const display = Math.round(20 + pct * 58);
              setJob(j => j ? { ...j, progress: display, label: `Uploading… ${display}%` } : j);
            },
          });

          videoFileId = uploadedId;
          if (resumeRef.current && resumeRef.current.payload === payload) {
            resumeRef.current.videoFileId = uploadedId;
            resumeRef.current.uploadedDone = true;
          }
        }
      }

      if (signal.aborted) throw new Error('Upload cancelled');

      setJob(j => j ? { ...j, progress: 82, label: 'Saving post…' } : j);

      // Await parallel cover upload (already running since step 0)
      const coverFileId = await coverUploadPromise;

      // ── STEP 4: Create DB record (tiny JSON call, not binary) ─────────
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

      resumeRef.current = null;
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
    return runUpload(payload, false);
  }, [runUpload]);

  const retryUpload = useCallback(() => {
    const payload = lastPayloadRef.current;
    if (!payload) return;
    void runUpload(payload, true).catch(() => {});
  }, [runUpload]);

  const dismissJob = useCallback(() => {
    abortRef.current?.abort();
    resumeRef.current = null;
    setJob(null);
  }, []);

  return (
    <Ctx.Provider
      value={{
        job,
        preuploadState,
        startUpload,
        preuploadVideo,
        cancelPreupload,
        retryUpload,
        dismissJob,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useReelUpload = () => useContext(Ctx);

