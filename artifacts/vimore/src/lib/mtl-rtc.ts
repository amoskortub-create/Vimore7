import 'server-only';
import crypto from 'node:crypto';

export interface MtlTokenResult {
  token: string;
  serverUrl: string;
}

function signLiveKitJwt(params: {
  apiKey: string;
  apiSecret: string;
  roomName: string;
  identity: string;
  name?: string;
}): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      exp: now + 7200,
      nbf: now - 5,
      iss: params.apiKey,
      sub: params.identity,
      name: params.name || params.identity,
      video: {
        room: params.roomName,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', params.apiSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function getMtlConfig() {
  const gatewayUrl =
    process.env.MTL_GATEWAY_URL || 'https://cloud.mediatechliberia.online/api/livekit/token';
  let baseOrigin = 'https://cloud.mediatechliberia.online';
  try {
    baseOrigin = new URL(gatewayUrl).origin;
  } catch {}
  const accountId = process.env.MTL_ACCOUNT_ID || 'MTL_63276';
  const accountSecret =
    process.env.MTL_ACCOUNT_SERCET ||
    process.env.MTL_ACCOUNT_SECRET ||
    process.env.MTL_API_KEY ||
    '';

  return { gatewayUrl, baseOrigin, accountId, accountSecret };
}

export function getMtlRecordingWebhookUrl(): string {
  const explicit = process.env.MTL_RECORDING_WEBHOOK_URL?.trim();
  if (explicit) return explicit;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '');
  if (appUrl && /^https:\/\/(?!localhost|127\.0\.0\.1)/i.test(appUrl)) {
    return `${appUrl}/api/webhooks/recording`;
  }
  return 'https://www.vimore.cfd/api/webhooks/recording';
}

export async function mintMtlRtcToken(
  roomName: string,
  identity: string,
  name: string
): Promise<MtlTokenResult> {
  const { gatewayUrl, accountId, accountSecret: apiKey } = getMtlConfig();
  const lkKey = process.env.LIVEKIT_API_KEY || '';
  const lkSecret = process.env.LIVEKIT_API_SECRET || '';
  const lkUrl = process.env.LIVEKIT_URL || process.env.NEXT_PUBLIC_LIVEKIT_URL || '';

  if (lkKey && lkSecret && lkUrl) {
    return {
      token: signLiveKitJwt({
        apiKey: lkKey,
        apiSecret: lkSecret,
        roomName,
        identity,
        name,
      }),
      serverUrl: lkUrl,
    };
  }

  if (gatewayUrl && accountId) {
    const res = await fetch(gatewayUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey
          ? {
              Authorization: `Bearer ${apiKey}`,
              'X-MTL-API-Key': apiKey,
              'X-MTL-Account-Secret': apiKey,
            }
          : {}),
      },
      body: JSON.stringify({
        accountId,
        ...(apiKey ? { accountSecret: apiKey } : {}),
        roomName,
        participantIdentity: identity,
        participantName: name,
      }),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.token) {
      throw new Error(data?.error || `MTL RTC token error (${res.status})`);
    }
    return {
      token: String(data.token),
      serverUrl: String(data.serverUrl || data.url || lkUrl || 'wss://rtc.mediatechliberia.online'),
    };
  }

  throw new Error('MTL RTC service is not configured on this server.');
}

export interface MtlRecordingStartResult {
  ok: boolean;
  egressId?: string;
  roomName: string;
  layout?: string;
  pricePerMinute?: number;
  walletBalance?: number;
  error?: string;
}

export async function startMtlRecording(params: {
  roomName: string;
  layout?: 'speaker' | 'grid' | 'single-speaker';
  mode?: 'livestream';
  appWebhookUrl?: string;
}): Promise<MtlRecordingStartResult> {
  const { baseOrigin, accountId, accountSecret } = getMtlConfig();
  if (!accountSecret) {
    return {
      ok: false,
      roomName: params.roomName,
      error: 'MTL_ACCOUNT_SECRET is not configured on the server.',
    };
  }

  const webhookUrl = params.appWebhookUrl || getMtlRecordingWebhookUrl();
  const res = await fetch(`${baseOrigin}/api/livekit/recording/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-account-id': accountId,
      'x-account-secret': accountSecret,
    },
    body: JSON.stringify({
      roomName: params.roomName,
      mode: params.mode || 'livestream',
      layout: params.layout || 'speaker',
      appWebhookUrl: webhookUrl,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    return {
      ok: false,
      roomName: params.roomName,
      error: data?.error || data?.message || `MTL recording start failed (${res.status})`,
    };
  }

  return {
    ok: true,
    egressId: data.egressId ? String(data.egressId) : undefined,
    roomName: String(data.roomName || params.roomName),
    layout: data.layout ? String(data.layout) : 'speaker',
    pricePerMinute: typeof data.pricePerMinute === 'number' ? data.pricePerMinute : undefined,
    walletBalance: typeof data.walletBalance === 'number' ? data.walletBalance : undefined,
  };
}

export async function stopMtlRecording(params: {
  roomName: string;
  egressId?: string;
}): Promise<{ ok: boolean; error?: string; data?: any }> {
  const { baseOrigin, accountId, accountSecret } = getMtlConfig();
  if (!accountSecret) {
    return { ok: false, error: 'MTL_ACCOUNT_SECRET is not configured on the server.' };
  }

  const res = await fetch(`${baseOrigin}/api/livekit/recording/stop`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-account-id': accountId,
      'x-account-secret': accountSecret,
    },
    body: JSON.stringify({
      roomName: params.roomName,
      ...(params.egressId ? { egressId: params.egressId } : {}),
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      error: data?.error || data?.message || `MTL recording stop failed (${res.status})`,
      data,
    };
  }
  return { ok: true, data };
}
