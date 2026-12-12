import type { NextConfig } from 'next';

const APPWRITE_ENDPOINT = (process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || 'https://appwrite.mediatechliberia.online/v1').replace(/\/$/, '');
const APPWRITE_HOST = new URL(APPWRITE_ENDPOINT).origin;
const IS_DEV = process.env.NODE_ENV !== 'production';

// Build a strict Content Security Policy.
// unsafe-eval is only permitted in dev (Next.js HMR needs it).
// unsafe-inline is required by Next.js for its own inline scripts/styles.
const csp = [
  `default-src 'self'`,
  // unsafe-eval removed in production; ad-network script host explicitly whitelisted
  `script-src 'self' 'unsafe-inline'${IS_DEV ? " 'unsafe-eval'" : ''} https://www.highperformanceformat.com https://www.gstatic.com`,
  `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
  `font-src 'self' data: https://fonts.gstatic.com`,
  // Appwrite + Agora signalling + push endpoint
  `connect-src 'self' ${APPWRITE_HOST} wss: ws: https:`,
  `img-src 'self' data: blob: ${APPWRITE_HOST} https:`,
  `media-src 'self' blob: ${APPWRITE_HOST} https:`,
  // Restrict frames to self + ad network only (not all of https:)
  `frame-src 'self' https://www.highperformanceformat.com`,
  `worker-src 'self' blob:`,
  // Harden against common injection vectors
  `object-src 'none'`,
  `base-uri 'self'`,
  `form-action 'self'`,
  `upgrade-insecure-requests`,
].join('; ');

const nextConfig: NextConfig = {
  distDir: IS_DEV ? '.next-dev' : '.next',
  images: {
    unoptimized: true,
    formats: ['image/webp', 'image/avif'],
  },
  async rewrites() {
    const freeHost = [{ type: 'host' as const, value: 'free\\..*' }];

    return {
      beforeFiles: [
        {
          source: '/',
          has: freeHost,
          destination: '/free-mode',
        },
        {
          source:
            '/:path((?!api|free-mode|_next|sw\\.js|offline\\.html|favicon|icon|manifest).+)',
          has: freeHost,
          destination: '/free-mode/:path',
        },
      ],
    };
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Only allow this site to frame itself (blocks clickjacking)
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          // Control referrer information sent to other origins
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Enforce HTTPS for 2 years, including subdomains
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          // Restrict camera/mic to same-origin only so embedded iframes cannot prompt for media devices
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), magnetometer=(), gyroscope=(), fullscreen=(self)' },
          // Allow cross-origin embedding of assets (needed for PWA/fonts)
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
          // Isolate browsing context from other origins
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.json',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
        ],
      },
      {
        source: '/.well-known/assetlinks.json',
        headers: [
          { key: 'Content-Type', value: 'application/json; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Access-Control-Allow-Origin', value: '*' },
        ],
      },
      {
        source: '/downloads/:file*.apk',
        headers: [
          { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
          { key: 'Content-Disposition', value: 'attachment; filename="vimore.apk"' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
    ];
  },
  allowedDevOrigins: ['127.0.0.1', 'localhost', '*.replit.dev', '*.replit.app', '*.spock.replit.dev', '*.worf.replit.dev', '*.janeway.replit.dev'],
  experimental: {
    optimizePackageImports: [
      'lucide-react',
      '@radix-ui/react-avatar',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-tabs',
      '@radix-ui/react-tooltip',
      '@radix-ui/react-popover',
      '@radix-ui/react-select',
      'date-fns',
      'recharts',
    ],
  },
  compress: true,
  poweredByHeader: false,
};

export default nextConfig;
