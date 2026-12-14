import { NextRequest, NextResponse } from 'next/server';

const VALID_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,128}$/;

export async function GET(req: NextRequest) {
  const id = String(req.nextUrl.searchParams.get('id') || '').trim();
  if (!VALID_DRIVE_ID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid GIF id' }, { status: 400 });
  }

  const candidateUrls = [
    `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}`,
    `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`,
  ];

  for (const upstreamUrl of candidateUrls) {
    try {
      const upstream = await fetch(upstreamUrl, {
        redirect: 'follow',
        cache: 'force-cache',
        headers: {
          Accept: 'image/gif,image/webp,image/*,*/*;q=0.8',
        },
      });
      if (!upstream.ok || !upstream.body) continue;

      const rawType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!rawType.startsWith('image/') && !rawType.includes('octet-stream')) {
        continue;
      }

      const headers = new Headers();
      headers.set('Content-Type', rawType.startsWith('image/') ? rawType : 'image/gif');
      headers.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
      headers.set('X-Content-Type-Options', 'nosniff');
      const len = upstream.headers.get('content-length');
      if (len) headers.set('Content-Length', len);

      return new NextResponse(upstream.body, { status: 200, headers });
    } catch {
      // Try next upstream URL
    }
  }

  return NextResponse.json({ error: 'GIF unavailable' }, { status: 502 });
}
