import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin();

const cspHeader = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com 'unsafe-inline' 'unsafe-eval' https://maps.googleapis.com https://vercel.live https://translate.googleapis.com https://translate.google.com https://*.pa.googleapis.com https://unpkg.com",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://maps.googleapis.com https://api.websub.co https://vercel.live wss://vercel.live https://translate.googleapis.com https://unpkg.com",
  "img-src 'self' data: https://*.supabase.co https://maps.gstatic.com https://*.googleapis.com https://www.gstatic.com https://translate.google.com https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://www.gstatic.com https://translate.googleapis.com https://unpkg.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "frame-src 'self' https://challenges.cloudflare.com https://vercel.live https://translate.google.com",
  "worker-src 'self' blob:",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    optimizePackageImports: ['lucide-react', 'framer-motion'],
    serverActions: {
      bodySizeLimit: '4mb',
    },
  },
  async redirects() {
    // Keep links from the previous Polish website working after the domain moves.
    return [
      { source: '/menu', destination: '/pl/menu', permanent: true },
      { source: '/nasza-historia', destination: '/pl/our-story', permanent: true },
      { source: '/kontakt', destination: '/pl/contact', permanent: true },
      { source: '/opinie', destination: '/pl/contact#opinie', permanent: true },
    ];
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [400, 480, 640, 750, 828, 1024, 1080, 1200, 1440, 1920, 2048, 3840],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/**',
      },
    ],
  },
  devIndicators: false,
  distDir: process.env.DD_BUILD_CHECK === '1' ? '.next-check' : '.next',
  async headers() {
    return [
      {source:'/clock', headers:[{key:'X-Robots-Tag',value:'noindex, nofollow'}]},
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: cspHeader },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
