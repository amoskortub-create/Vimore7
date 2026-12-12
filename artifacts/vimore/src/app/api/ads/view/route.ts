import { NextRequest, NextResponse } from 'next/server';
import { recordNetworkAdView } from '@/lib/ads-network-server';
import { getClientIp } from '@/lib/server-helpers';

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
    const shownForSec = Number(body.shown_for_sec ?? 0);

    const result = await recordNetworkAdView({
      adId,
      appName,
      userId: userId || undefined,
      deviceId: deviceId || undefined,
      shownForSec,
      ip: getClientIp(req),
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status || 400, headers: PUBLIC_CORS_HEADERS }
      );
    }

    return NextResponse.json(result, { headers: PUBLIC_CORS_HEADERS });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to track view' },
      { status: 500, headers: PUBLIC_CORS_HEADERS }
    );
  }
}
