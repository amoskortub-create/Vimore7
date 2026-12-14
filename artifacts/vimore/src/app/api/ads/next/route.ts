import { NextRequest, NextResponse } from 'next/server';
import { getPublicRequestOrigin, selectNextNetworkAd } from '@/lib/ads-network-server';
import { normalizeAppToken } from '@/lib/ads-network-shared';

const PUBLIC_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: PUBLIC_CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  try {
    const rawType = String(req.nextUrl.searchParams.get('type') || 'push').trim().toLowerCase();
    if (rawType !== 'popup' && rawType !== 'push') {
      return NextResponse.json(
        { error: 'Invalid type parameter. Expected "popup" or "push".', ad: null },
        { status: 400, headers: PUBLIC_CORS_HEADERS }
      );
    }

    const app = String(req.nextUrl.searchParams.get('app') || 'ViMore').trim().slice(0, 64) || 'ViMore';
    const userId = String(req.nextUrl.searchParams.get('user_id') || '').trim().slice(0, 128);

    // Core rule: Fullscreen Pop-up Ads must NEVER show inside ViMore itself
    if (rawType === 'popup' && normalizeAppToken(app) === 'vimore') {
      return NextResponse.json({ ad: null }, { headers: PUBLIC_CORS_HEADERS });
    }

    const ad = await selectNextNetworkAd({
      type: rawType,
      app,
      userId: userId || undefined,
      origin: getPublicRequestOrigin(req.headers, req.nextUrl.origin),
    });

    if (!ad) {
      return NextResponse.json({ ad: null }, { headers: PUBLIC_CORS_HEADERS });
    }

    return NextResponse.json(
      {
        ...ad,
        ad,
      },
      { headers: PUBLIC_CORS_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ad: null, error: err?.message || 'Failed to load next ad' },
      { status: 500, headers: PUBLIC_CORS_HEADERS }
    );
  }
}
