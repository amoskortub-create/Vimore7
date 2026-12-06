'use client';

export const VOICE_AUDIO_BITRATE = 64_000;

export const VOICE_AUDIO_CONSTRAINTS: MediaTrackConstraints & {
  voiceIsolation?: ConstrainBoolean;
  googEchoCancellation?: boolean;
  googAutoGainControl?: boolean;
  googNoiseSuppression?: boolean;
  googNoiseSuppression2?: boolean;
  googHighpassFilter?: boolean;
  googTypingNoiseDetection?: boolean;
} = {
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
  sampleSize: { ideal: 16 },
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  voiceIsolation: true,
  advanced: [
    { googEchoCancellation: true } as MediaTrackConstraintSet,
    { googAutoGainControl: true } as MediaTrackConstraintSet,
    { googNoiseSuppression: true } as MediaTrackConstraintSet,
    { googNoiseSuppression2: true } as MediaTrackConstraintSet,
    { googHighpassFilter: true } as MediaTrackConstraintSet,
    { googTypingNoiseDetection: true } as MediaTrackConstraintSet,
  ],
};

export const BASIC_VOICE_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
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
 * Applies lightweight studio speech conditioning to a raw microphone MediaStream:
 *  - High-pass filter (95 Hz) to eliminate wind, handling thumps & AC/fan rumble
 *  - Gentle low-mid cut (250 Hz) + speech presence boost (2.6 kHz)
 *  - Low-pass filter (7.6 kHz) to strip electronic white noise & hiss
 *  - Soft dynamics compressor for balanced phone-like voice levels
 *  - Smooth RMS noise-gate expander that attenuates room noise between words without clipping speech
 */
export function createCleanVoiceStream(rawStream: MediaStream): {
  stream: MediaStream;
  cleanup: () => void;
} {
  if (typeof window === 'undefined' || !rawStream.getAudioTracks().length) {
    return { stream: rawStream, cleanup: () => {} };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    return { stream: rawStream, cleanup: () => {} };
  }

  let ctx: AudioContext | null = null;
  let gateTimer: number | null = null;

  try {
    ctx = new AudioCtx({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const source = ctx.createMediaStreamSource(rawStream);

    const highPass = ctx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 95;
    highPass.Q.value = 0.707;

    const mudCut = ctx.createBiquadFilter();
    mudCut.type = 'peaking';
    mudCut.frequency.value = 250;
    mudCut.Q.value = 1.0;
    mudCut.gain.value = -2.0;

    const presenceBoost = ctx.createBiquadFilter();
    presenceBoost.type = 'peaking';
    presenceBoost.frequency.value = 2600;
    presenceBoost.Q.value = 0.9;
    presenceBoost.gain.value = 2.5;

    const lowPass = ctx.createBiquadFilter();
    lowPass.type = 'lowpass';
    lowPass.frequency.value = 7600;
    lowPass.Q.value = 0.707;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.16;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;

    const gateGain = ctx.createGain();
    gateGain.gain.value = 1.0;

    const destination = ctx.createMediaStreamDestination();

    source.connect(highPass);
    highPass.connect(mudCut);
    mudCut.connect(presenceBoost);
    presenceBoost.connect(lowPass);
    lowPass.connect(analyser);
    lowPass.connect(compressor);
    compressor.connect(gateGain);
    gateGain.connect(destination);

    const sampleBuffer = new Float32Array(analyser.fftSize);
    let lastSpeechAt = Date.now();
    let adaptiveFloor = 0.008;

    gateTimer = window.setInterval(() => {
      if (!ctx || ctx.state === 'closed') return;
      try {
        analyser.getFloatTimeDomainData(sampleBuffer);
        let sumSq = 0;
        for (let i = 0; i < sampleBuffer.length; i += 1) {
          const s = sampleBuffer[i];
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / sampleBuffer.length);
        const now = Date.now();

        if (rms < adaptiveFloor * 1.4) {
          adaptiveFloor = Math.min(0.02, Math.max(0.005, adaptiveFloor * 0.94 + rms * 0.06));
        }

        const openThreshold = Math.max(0.01, adaptiveFloor * 2.1);
        if (rms >= openThreshold) {
          lastSpeechAt = now;
          gateGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.015);
        } else if (now - lastSpeechAt > 280) {
          // Attenuate steady ambient noise during pauses without chopping word tails
          gateGain.gain.setTargetAtTime(0.08, ctx.currentTime, 0.065);
        }
      } catch {
        // Ignore transient analyser failures
      }
    }, 35);

    const outTrack = destination.stream.getAudioTracks()[0];
    if (!outTrack) {
      throw new Error('No processed audio track');
    }

    const cleanup = () => {
      if (gateTimer !== null) {
        window.clearInterval(gateTimer);
        gateTimer = null;
      }
      try {
        destination.stream.getTracks().forEach((t) => t.stop());
      } catch {}
      try {
        source.disconnect();
      } catch {}
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
      ctx = null;
    };

    return { stream: destination.stream, cleanup };
  } catch {
    if (gateTimer !== null) {
      window.clearInterval(gateTimer);
    }
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
    return { stream: rawStream, cleanup: () => {} };
  }
}
