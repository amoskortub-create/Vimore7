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

export async function mintMtlRtcToken(
  roomName: string,
  identity: string,
  name: string
): Promise<MtlTokenResult> {
  const gatewayUrl =
    process.env.MTL_GATEWAY_URL || 'https://mrtc.mediatechliberia.online/api/livekit/token';
  const accountId = process.env.MTL_ACCOUNT_ID || 'MTL_63276';
  const apiKey =
    process.env.MTL_ACCOUNT_SERCET ||
    process.env.MTL_ACCOUNT_SECRET ||
    process.env.MTL_API_KEY ||
    '';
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
