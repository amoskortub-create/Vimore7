'use client';

export const VOICE_AUDIO_BITRATE = 128_000;

/**
 * Clean 48 kHz mono constraints for 1-way Voice Messages.
 * Keeping echoCancellation=false prevents mobile browsers & Android WebViews
 * from dropping into narrowband 16 kHz telephony/voice-call capture.
 */
export const VOICE_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
  echoCancellation: false,
  noiseSuppression: true,
  autoGainControl: true,
};

export const BASIC_VOICE_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: false,
  noiseSuppression: true,
  autoGainControl: true,
};

/**
 * Clean 48 kHz full-band constraints for two-way LIVE broadcasts & calls
 * where hardware echo cancellation is needed without experimental voiceIsolation
 * or legacy googNoiseSuppression2 distortions.
 */
export const LIVE_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export const BASIC_LIVE_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export function setNativeVoiceCaptureMode(active: boolean, useSpeaker = false): void {
  if (typeof window === 'undefined') return;
  try {
    const bridge = (
      window as unknown as {
        ViMoreNativeAudio?: {
          setVoiceMode?: (active: boolean, useSpeaker: boolean) => void;
        };
      }
    ).ViMoreNativeAudio;
    bridge?.setVoiceMode?.(Boolean(active), Boolean(useSpeaker));
  } catch {
    // Ignore when running outside the Android APK WebView
  }
}

export async function getCleanVoiceStream(): Promise<MediaStream> {
  if (typeof navigator === 'undefined') {
    throw new Error('Microphone recording is unavailable in this environment.');
  }

  const legacyGetUserMedia =
    (navigator as unknown as { getUserMedia?: unknown }).getUserMedia ||
    (navigator as unknown as { webkitGetUserMedia?: unknown }).webkitGetUserMedia ||
    (navigator as unknown as { mozGetUserMedia?: unknown }).mozGetUserMedia;

  const requestStream =
    navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices) ||
    (typeof legacyGetUserMedia === 'function'
      ? (constraints: MediaStreamConstraints) =>
          new Promise<MediaStream>((resolve, reject) =>
            (
              legacyGetUserMedia as (
                c: MediaStreamConstraints,
                ok: (s: MediaStream) => void,
                err: (e: unknown) => void
              ) => void
            ).call(navigator, constraints, resolve, reject)
          )
      : null);

  if (!requestStream) {
    throw new Error('Your browser does not support voice recording.');
  }

  try {
    return await requestStream({ audio: VOICE_AUDIO_CONSTRAINTS });
  } catch (firstErr: unknown) {
    const name = (firstErr as { name?: string })?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      throw firstErr;
    }
    try {
      return await requestStream({ audio: BASIC_VOICE_AUDIO_CONSTRAINTS });
    } catch {
      return await requestStream({ audio: true });
    }
  }
}

export function pickVoiceRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
  ];
  return candidates.find((candidate) => {
    try {
      return MediaRecorder.isTypeSupported(candidate);
    } catch {
      return false;
    }
  }) || '';
}

export function getVoiceFileExtension(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('mp4') || lower.includes('aac') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  return 'webm';
}

/**
 * Returns the hardware-captured 48 kHz microphone stream directly without
 * software gate pumping, aggressive compression, or WebAudio resampling drift.
 */
export function createCleanVoiceStream(rawStream: MediaStream): {
  stream: MediaStream;
  cleanup: () => void;
} {
  return { stream: rawStream, cleanup: () => {} };
}
