'use client';

export const MAX_VIDEO_DURATION_SEC = 7200; // 2 hours (120 minutes)
export const COMPRESS_THRESHOLD_BYTES = 400 * 1024 * 1024; // 400 MB
export const MAX_APPWRITE_FILE_BYTES = 500 * 1024 * 1024; // 500 MB
const TARGET_COMPRESSED_BYTES = 380 * 1024 * 1024; // Target ~380 MB (< 500 MB ceiling)

export interface VideoCompressionOptions {
  maxDurationSec?: number;
  knownDuration?: number;
  compressThresholdBytes?: number;
  maxFileBytes?: number;
  targetVideoBitrate?: number;
  targetAudioBitrate?: number;
  maxWidth?: number;
  maxHeight?: number;
  signal?: AbortSignal;
  onProgress?: (pct: number, label: string) => void;
}

export interface VideoCompressionResult {
  file: File;
  duration: number;
  compressed: boolean;
  originalSize: number;
  compressedSize: number;
}

function formatSizeMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function readVideoMetadata(
  file: File
): Promise<{ duration: number; width: number; height: number }> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { duration: 0, width: 0, height: 0 };
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    let settled = false;
    const finish = (res: { duration: number; width: number; height: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      try {
        video.removeAttribute('src');
        video.load();
      } catch {}
      try { URL.revokeObjectURL(url); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => finish({ duration: 0, width: 0, height: 0 }), 3500);
    video.onloadedmetadata = () => {
      finish({
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      });
    };
    video.onerror = () => finish({ duration: 0, width: 0, height: 0 });
    video.src = url;
    try { video.load(); } catch {}
  });
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {}
  }
  return '';
}

async function transcodeVideoInBrowser(
  file: File,
  duration: number,
  srcWidth: number,
  srcHeight: number,
  opts: VideoCompressionOptions
): Promise<File> {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Browser media compression is unavailable.');
  }
  const mimeType = pickSupportedRecorderMime();
  if (!mimeType) {
    throw new Error('No supported browser video encoder found.');
  }

  const maxW = opts.maxWidth ?? 1280;
  const maxH = opts.maxHeight ?? 720;
  const inW = srcWidth > 0 ? srcWidth : 1280;
  const inH = srcHeight > 0 ? srcHeight : 720;
  const scale = Math.min(1, maxW / inW, maxH / inH);
  // Keep even dimensions for hardware/software video encoders
  const outW = Math.max(2, Math.floor((inW * scale) / 2) * 2);
  const outH = Math.max(2, Math.floor((inH * scale) / 2) * 2);

  const effectiveDur = Math.max(duration || 60, 10);
  const totalBps = Math.floor((TARGET_COMPRESSED_BYTES * 8) / effectiveDur);
  const audioBps = Math.min(opts.targetAudioBitrate ?? 96_000, totalBps < 260_000 ? 48_000 : 96_000);
  const videoBps = Math.max(
    180_000,
    Math.min(opts.targetVideoBitrate ?? 1_600_000, totalBps - audioBps)
  );

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.muted = false;
  video.volume = 1;

  let audioCtx: AudioContext | null = null;
  let rafId = 0;
  let recorder: MediaRecorder | null = null;

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    try { video.pause(); } catch {}
    video.removeAttribute('src');
    try { video.load(); } catch {}
    try { URL.revokeObjectURL(objectUrl); } catch {}
    if (audioCtx) {
      try { audioCtx.close(); } catch {}
      audioCtx = null;
    }
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const onAborted = () => reject(new Error('Compression cancelled'));
      if (opts.signal?.aborted) return onAborted();
      opts.signal?.addEventListener('abort', onAborted, { once: true });

      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('Could not decode video for compression.'));
    });

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    const canvasStream = canvas.captureStream(24);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Preserve audio cleanly without playing aloud to device speakers
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const source = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => tracks.push(t));
      }
    } catch {
      // Fallback: extract audio tracks directly if browser supports captureStream
      try {
        const vidStream = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
        vidStream?.getAudioTracks().forEach((t) => tracks.push(t));
      } catch {}
    }

    const combinedStream = new MediaStream(tracks);
    const chunks: BlobPart[] = [];

    recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: videoBps,
      audioBitsPerSecond: audioBps,
    });

    const recordedBlob = await new Promise<Blob>((resolve, reject) => {
      if (!recorder) return reject(new Error('Recorder not initialized'));

      const onAbort = () => {
        try {
          if (recorder && recorder.state !== 'inactive') recorder.stop();
        } catch {}
        reject(new Error('Compression cancelled'));
      };
      opts.signal?.addEventListener('abort', onAbort, { once: true });

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = () => reject(new Error('Video compression failed during encoding.'));
      recorder.onstop = () => {
        opts.signal?.removeEventListener('abort', onAbort);
        if (opts.signal?.aborted) {
          reject(new Error('Compression cancelled'));
          return;
        }
        resolve(new Blob(chunks, { type: mimeType }));
      };

      const renderFrame = () => {
        if (video.paused || video.ended || opts.signal?.aborted) return;
        ctx.drawImage(video, 0, 0, outW, outH);
        const dur = duration || video.duration || 1;
        const pct = Math.min(0.99, Math.max(0.05, video.currentTime / dur));
        opts.onProgress?.(
          pct,
          `Compressing (${formatSizeMB(file.size)})… ${Math.round(pct * 100)}%`
        );
        rafId = requestAnimationFrame(renderFrame);
      };

      video.onended = () => {
        if (rafId) cancelAnimationFrame(rafId);
        opts.onProgress?.(1, 'Compression complete');
        if (recorder && recorder.state !== 'inactive') recorder.stop();
      };

      recorder.start(1000);
      video.currentTime = 0;
      video
        .play()
        .then(() => {
          rafId = requestAnimationFrame(renderFrame);
        })
        .catch(() => {
          // If unmuted autoplay is rejected by browser policy, mute video and continue video-track compression
          video.muted = true;
          video
            .play()
            .then(() => {
              rafId = requestAnimationFrame(renderFrame);
            })
            .catch((playErr) => reject(playErr));
        });
    });

    const outExt = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const baseName = (file.name || 'video').replace(/\.[^.]+$/, '') || 'video';
    return new File([recordedBlob], `${baseName}_compressed.${outExt}`, {
      type: mimeType.split(';')[0] || `video/${outExt}`,
      lastModified: Date.now(),
    });
  } finally {
    cleanup();
  }
}

export async function validateAndCompressVideo(
  file: File,
  opts: VideoCompressionOptions = {}
): Promise<VideoCompressionResult> {
  const maxDurationSec = opts.maxDurationSec ?? MAX_VIDEO_DURATION_SEC;
  const thresholdBytes = opts.compressThresholdBytes ?? COMPRESS_THRESHOLD_BYTES;
  const maxFileBytes = opts.maxFileBytes ?? MAX_APPWRITE_FILE_BYTES;

  const hasKnownDuration = typeof opts.knownDuration === 'number' && Number.isFinite(opts.knownDuration) && opts.knownDuration > 0;
  let duration = hasKnownDuration ? opts.knownDuration! : 0;
  let width = 0;
  let height = 0;

  // Skip slow video element metadata loading if duration is already known and no compression is needed
  if (!hasKnownDuration || file.size > thresholdBytes) {
    opts.onProgress?.(0.05, 'Checking video…');
    const meta = await readVideoMetadata(file);
    if (!hasKnownDuration) duration = meta.duration;
    width = meta.width;
    height = meta.height;
  }

  if (maxDurationSec && duration > maxDurationSec) {
    const hours = maxDurationSec >= 3600 ? `${(maxDurationSec / 3600).toFixed(0)} hours` : `${Math.round(maxDurationSec / 60)} minutes`;
    throw new Error(`Video exceeds the maximum allowed duration of ${hours}.`);
  }

  if (file.size <= thresholdBytes) {
    opts.onProgress?.(1, 'Ready to upload');
    return {
      file,
      duration,
      compressed: false,
      originalSize: file.size,
      compressedSize: file.size,
    };
  }

  opts.onProgress?.(
    0.08,
    `File is ${formatSizeMB(file.size)} (> 400 MB) — compressing for upload…`
  );

  try {
    const compressedFile = await transcodeVideoInBrowser(file, duration, width, height, opts);
    const chosenFile =
      compressedFile.size > 0 && compressedFile.size < file.size ? compressedFile : file;

    if (chosenFile.size > maxFileBytes) {
      throw new Error(
        `Video is ${formatSizeMB(chosenFile.size)}, which exceeds the ${formatSizeMB(maxFileBytes)} storage limit. Please trim or lower its resolution.`
      );
    }

    opts.onProgress?.(
      1,
      chosenFile === compressedFile
        ? `Compressed from ${formatSizeMB(file.size)} to ${formatSizeMB(chosenFile.size)}`
        : 'Ready to upload'
    );

    return {
      file: chosenFile,
      duration,
      compressed: chosenFile === compressedFile,
      originalSize: file.size,
      compressedSize: chosenFile.size,
    };
  } catch (err: any) {
    if (err?.message === 'Compression cancelled' || opts.signal?.aborted) {
      if (file.size <= maxFileBytes) {
        return {
          file,
          duration,
          compressed: false,
          originalSize: file.size,
          compressedSize: file.size,
        };
      }
      throw new Error('Compression cancelled. Files over 500 MB must be compressed before uploading.');
    }

    // If original is between 400 MB and 500 MB and browser encoder failed, allow direct 500 MB upload
    if (file.size <= maxFileBytes) {
      opts.onProgress?.(1, `Using original (${formatSizeMB(file.size)})`);
      return {
        file,
        duration,
        compressed: false,
        originalSize: file.size,
        compressedSize: file.size,
      };
    }

    throw new Error(
      err?.message ||
        `File is ${formatSizeMB(file.size)} (over the 500 MB limit) and could not be compressed in this browser.`
    );
  }
}
