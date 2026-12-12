import { NextRequest, NextResponse } from 'next/server';
import { recordNetworkAdClick } from '@/lib/ads-network-server';
import { getClientIp, logSecurityEvent } from '@/lib/server-helpers';

const PUBLIC_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: PUBLIC_CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const adId = String(body.ad_id || '').trim();
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(adId)) {
      return NextResponse.json(
        { ok: false, error: 'Valid ad_id is required.' },
        { status: 400, headers: PUBLIC_CORS_HEADERS }
      );
    }

    const appName = String(body.app_name || 'ViMore').trim().slice(0, 64) || 'ViMore';
    const userId = String(body.user_id || '').trim().slice(0, 128);
    const deviceId = String(body.device_id || '').trim().slice(0, 128);
    const ip = getClientIp(req);

    const result = await recordNetworkAdClick({
      adId,
      appName,
      userId: userId || undefined,
      deviceId: deviceId || undefined,
      ip,
    });

    if (!result.ok) {
      if (result.status === 429) {
        await logSecurityEvent({
          event_type: 'AD_CLICK_BOT_BLOCKED',
          severity: 'WARN',
          user_id: userId || '',
          target_id: adId,
          result: 'blocked',
          endpoint: '/api/ads/click',
          method: 'POST',
          ip_address: ip,
          user_agent: req.headers.get('user-agent') || '',
          details: `Blocked excessive click burst on ad ${adId} from app ${appName} (device: ${deviceId || 'none'})`,
        });
      }
      return NextResponse.json(
        { ok: false, error: result.error, counted: false },
        { status: result.status || 400, headers: PUBLIC_CORS_HEADERS }
      );
    }

    return NextResponse.json(result, { headers: PUBLIC_CORS_HEADERS });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to track click' },
      { status: 500, headers: PUBLIC_CORS_HEADERS }
    );
  }
}
