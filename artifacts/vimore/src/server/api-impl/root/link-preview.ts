import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { NextRequest, NextResponse } from 'next/server';
import {
  consumeRateLimit,
  getAuthenticatedProfile,
  sanitizeSafeExternalUrl,
} from '@/lib/server-helpers';

const MAX_PREVIEW_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isDisallowedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrReservedIpv4(ip);
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 ::ffff:a.b.c.d or ::ffff:xxxx:xxxx
    const v4MappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4MappedDotted) return isPrivateOrReservedIpv4(v4MappedDotted[1]);
    const v4MappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (v4MappedHex) {
      const hi = parseInt(v4MappedHex[1], 16);
      const lo = parseInt(v4MappedHex[2], 16);
      return isPrivateOrReservedIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
    }
    const firstHextet = parseInt(ip.split(':')[0] || '0', 16);
    // ULA fc00::/7, link-local fe80::/10, multicast ff00::/8
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

async function resolvePublicTarget(url: URL): Promise<{ address: string; family: 4 | 6 }> {
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Disallowed protocol');
  }
  if (url.username || url.password) {
    throw new Error('URL credentials disallowed');
  }
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new Error('Disallowed port');
  }
  const host = url.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Disallowed hostname');
  }

  const literalVersion = net.isIP(host.replace(/^\[|\]$/g, ''));
  if (literalVersion) {
    const clean = host.replace(/^\[|\]$/g, '');
    if (isDisallowedIp(clean)) throw new Error('Disallowed IP');
    return { address: clean, family: literalVersion as 4 | 6 };
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('DNS resolution failed');
  }
  for (const rec of records) {
    if (isDisallowedIp(rec.address)) {
      throw new Error('Disallowed resolved IP');
    }
  }
  const first = records[0];
  return { address: first.address, family: first.family === 6 ? 6 : 4 };
}

function fetchPinnedHtml(
  url: URL,
  pinned: { address: string; family: 4 | 6 }
): Promise<{ status: number; location?: string; html: string; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(
      url,
      {
        method: 'GET',
        timeout: 4500,
        headers: {
          'User-Agent': 'ViMoreLinkPreview/1.0 (+https://vimore.cfd)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        },
        lookup: (_hostname, options: any, cb: any) => {
          const callback = typeof options === 'function' ? options : cb;
          if (options && typeof options === 'object' && options.all) {
            callback(null, [{ address: pinned.address, family: pinned.family }]);
          } else {
            callback(null, pinned.address, pinned.family);
          }
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = typeof res.headers.location === 'string' ? res.headers.location : undefined;
        if (status >= 300 && status < 400 && location) {
          res.resume();
          resolve({ status, location, html: '', finalUrl: url.toString() });
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total <= MAX_PREVIEW_BYTES) {
            chunks.push(chunk);
          } else {
            res.destroy();
          }
        });
        res.on('end', () => {
          resolve({
            status,
            html: Buffer.concat(chunks).toString('utf8'),
            finalUrl: url.toString(),
          });
        });
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Request timeout'));
    });
    req.on('error', reject);
    req.end();
  });
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .trim();
}

function extractMeta(html: string, keys: string[]): string {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const nameMatch = tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i);
    if (!nameMatch) continue;
    if (!keys.includes(nameMatch[1].toLowerCase())) continue;
    const contentMatch = tag.match(/content\s*=\s*["']([^"']*)["']/i);
    if (contentMatch && contentMatch[1].trim()) {
      return decodeHtmlEntities(contentMatch[1]);
    }
  }
  return '';
}

function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeHtmlEntities(match[1].replace(/\s+/g, ' ')) : '';
}

export async function GET(req: NextRequest) {
  const session = await getAuthenticatedProfile(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rl = consumeRateLimit(`link-preview:${session.authUser.$id}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many link preview requests' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const rawUrl = req.nextUrl.searchParams.get('url') || '';
  if (!rawUrl || rawUrl.length > 2048) {
    return NextResponse.json({ error: 'Invalid url parameter' }, { status: 400 });
  }

  let currentUrl: URL;
  try {
    currentUrl = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid URL' }, { status: 400 });
  }

  try {
    let html = '';
    let finalUrl = currentUrl.toString();

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      let pinned: { address: string; family: 4 | 6 };
      try {
        pinned = await resolvePublicTarget(currentUrl);
      } catch {
        return NextResponse.json({ error: 'Disallowed URL' }, { status: 400 });
      }

      const resp = await fetchPinnedHtml(currentUrl, pinned);
      if (resp.status >= 300 && resp.status < 400 && resp.location) {
        if (hop === MAX_REDIRECTS) {
          return NextResponse.json({ error: 'Too many redirects' }, { status: 400 });
        }
        try {
          currentUrl = new URL(resp.location, currentUrl);
          continue;
        } catch {
          return NextResponse.json({ error: 'Disallowed redirect' }, { status: 400 });
        }
      }

      html = resp.html;
      finalUrl = resp.finalUrl;
      break;
    }

    const title = (extractMeta(html, ['og:title', 'twitter:title']) || extractTitle(html) || currentUrl.hostname).slice(0, 200);
    const description = extractMeta(html, ['og:description', 'twitter:description', 'description']).slice(0, 400);
    const rawImage = extractMeta(html, ['og:image', 'twitter:image']);
    let safeImage = '';
    if (rawImage) {
      try {
        safeImage = sanitizeSafeExternalUrl(new URL(rawImage, currentUrl).toString());
      } catch {
        safeImage = '';
      }
    }
    const siteName = (extractMeta(html, ['og:site_name']) || currentUrl.hostname).slice(0, 100);

    return NextResponse.json({
      url: sanitizeSafeExternalUrl(finalUrl) || currentUrl.toString(),
      title,
      description,
      images: safeImage ? [safeImage] : [],
      siteName,
    });
  } catch {
    return NextResponse.json({
      url: currentUrl.toString(),
      title: currentUrl.hostname,
      description: '',
      images: [],
      siteName: currentUrl.hostname,
    });
  }
}
