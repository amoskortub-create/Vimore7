'use client';

import { BASIC_VOICE_AUDIO_CONSTRAINTS, VOICE_AUDIO_CONSTRAINTS } from '@/lib/voice-audio';

export type MediaPermissionFailureReason =
  | 'denied'
  | 'iframe-blocked'
  | 'not-found'
  | 'in-use'
  | 'unsupported'
  | 'error';

export type MediaPermissionResult =
  | { ok: true; stream: MediaStream }
  | { ok: false; reason: MediaPermissionFailureReason; message: string };

export type BrowserPermissionState = 'granted' | 'denied' | 'prompt' | 'unknown';

export async function queryMediaPermissionState(
  name: 'camera' | 'microphone'
): Promise<BrowserPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
  } catch {
    // Safari / Firefox / older WebViews throw on camera/microphone query
  }
  return 'unknown';
}

export async function requestNativeCameraIfApplicable(needVideo: boolean): Promise<void> {
  if (!needVideo || typeof window === 'undefined') return;
  try {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (!cap?.isNativePlatform?.()) return;
    const { Camera } = await import('@capacitor/camera');
    const current = await Camera.checkPermissions();
    if (current.camera !== 'granted') {
      await Camera.requestPermissions({ permissions: ['camera'] });
    }
  } catch {
    // Non-fatal: WebView ViMoreWebChromeClient.onPermissionRequest will still request CAMERA & RECORD_AUDIO
  }
}

function isFramedEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function requestMediaPermissionsAndStream(options: {
  video: boolean;
  audio: boolean;
  facingMode?: 'user' | 'environment';
  preferPortraitHd?: boolean;
}): Promise<MediaPermissionResult> {
  const { video, audio, facingMode = 'user', preferPortraitHd = true } = options;

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'Camera and microphone access requires HTTPS or a supported browser.',
    };
  }

  const preferredConstraints: MediaStreamConstraints = {
    video: video
      ? preferPortraitHd
        ? {
            facingMode,
            width: { ideal: 480 },
            height: { ideal: 360 },
            frameRate: { ideal: 15, max: 18 },
          }
        : {
            facingMode,
            width: { ideal: 480 },
            height: { ideal: 360 },
            frameRate: { ideal: 15, max: 18 },
          }
      : false,
    audio: audio ? VOICE_AUDIO_CONSTRAINTS : false,
  };

  const tryGetStream = async (constraints: MediaStreamConstraints): Promise<MediaStream> => {
    return await navigator.mediaDevices.getUserMedia(constraints);
  };

  try {
    // Trigger getUserMedia directly inside user gesture first so browser shows native prompt immediately
    let stream: MediaStream;
    try {
      stream = await tryGetStream(preferredConstraints);
    } catch (firstErr: unknown) {
      const name = (firstErr as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        // On Android APK Capacitor WebView, ensure native camera permission wasn't withheld before giving up
        await requestNativeCameraIfApplicable(video);
        stream = await tryGetStream({
          video: video ? { facingMode } : false,
          audio: audio ? BASIC_VOICE_AUDIO_CONSTRAINTS : false,
        });
      } else if (
        name === 'OverconstrainedError' ||
        name === 'ConstraintNotSatisfiedError' ||
        name === 'AbortError' ||
        name === 'NotFoundError'
      ) {
        try {
          stream = await tryGetStream({
            video: video ? { facingMode } : false,
            audio: audio ? BASIC_VOICE_AUDIO_CONSTRAINTS : false,
          });
        } catch {
          stream = await tryGetStream({ video: video ? { facingMode } : false, audio });
        }
      } else {
        throw firstErr;
      }
    }

    if (video) {
      const vTrack = stream.getVideoTracks()[0];
      if (!vTrack || vTrack.readyState !== 'live') {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
        return {
          ok: false,
          reason: 'not-found',
          message: 'Camera track did not start. Close any other app using the camera and tap Retry.',
        };
      }
      // Force natural 1.00x zoom (never digitally zoomed in) if device camera exposes zoom capabilities
      try {
        const caps = vTrack.getCapabilities?.() as { zoom?: { min?: number; max?: number } } | undefined;
        if (caps?.zoom && typeof caps.zoom.min === 'number') {
          const naturalZoom = Math.max(caps.zoom.min, Math.min(caps.zoom.max ?? 1, 1));
          try {
            await vTrack.applyConstraints({ zoom: naturalZoom } as MediaTrackConstraints);
          } catch {
            await vTrack.applyConstraints({ advanced: [{ zoom: naturalZoom } as MediaTrackConstraintSet] });
          }
        }
      } catch {
        // Ignore on browsers that don't expose zoom constraints
      }
    }

    return { ok: true, stream };
  } catch (err: unknown) {
    const errObj = err as { name?: string; message?: string };
    const name = errObj?.name || '';

    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      const [camState, micState] = await Promise.all([
        video ? queryMediaPermissionState('camera') : Promise.resolve<BrowserPermissionState>('granted'),
        audio ? queryMediaPermissionState('microphone') : Promise.resolve<BrowserPermissionState>('granted'),
      ]);

      const framed = isFramedEnvironment();
      if (framed && camState !== 'denied' && micState !== 'denied') {
        return {
          ok: false,
          reason: 'iframe-blocked',
          message:
            'Your preview window blocked the camera/microphone permission popup. Reload the preview or open ViMore directly in Chrome/Safari to allow Camera & Mic.',
        };
      }

      if (camState === 'denied' || micState === 'denied') {
        return {
          ok: false,
          reason: 'denied',
          message:
            'Camera or microphone permission is currently blocked in your browser/app settings. Tap the lock icon in the address bar (or App Settings on Android) to allow Camera & Mic, then tap Allow Permission.',
        };
      }

      return {
        ok: false,
        reason: 'denied',
        message: 'Tap "Allow Camera & Mic" below and accept the browser/device permission prompt.',
      };
    }

    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        ok: false,
        reason: 'not-found',
        message: 'No camera or microphone was detected on this device.',
      };
    }

    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        ok: false,
        reason: 'in-use',
        message: 'Your camera or microphone is currently in use by another app. Close it and tap Retry.',
      };
    }

    return {
      ok: false,
      reason: 'error',
      message: errObj?.message || 'Could not access camera or microphone. Tap Retry to request permission again.',
    };
  }
}
