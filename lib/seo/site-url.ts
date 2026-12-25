const DEFAULT_LIVE_APP_URL = 'https://delhi-delicious.vercel.app';

function normalizeHttpOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return url.origin.replace(/\/+$/, '');
    }
  } catch {
    // Skip malformed URL candidates
  }
  return null;
}

/**
 * Trusted server-side origin for transactional emails, QR links, SEO canonicals,
 * sitemaps, robots.txt, Open Graph tags, and structured data.
 *
 * Resolution order:
 * 1. Explicit APP_BASE_URL (when set in environment)
 * 2. Vercel's automatic VERCEL_PROJECT_PRODUCTION_URL (currently delhi-delicious.vercel.app;
 *    automatically switches to delhidelicious.pl once set as primary domain in Vercel)
 * 3. Explicit NEXT_PUBLIC_SITE_URL
 * 4. Safe live fallback (https://delhi-delicious.vercel.app) until delhidelicious.pl is cut over
 *
 * Never derives origins from untrusted HTTP Host headers.
 */
export function getCanonicalAppUrl(): string {
  const candidates = [
    process.env.APP_BASE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
    process.env.NEXT_PUBLIC_SITE_URL,
    DEFAULT_LIVE_APP_URL,
  ];

  for (const raw of candidates) {
    const normalized = normalizeHttpOrigin(raw);
    if (normalized) return normalized;
  }
  return DEFAULT_LIVE_APP_URL;
}

/**
 * Active public site URL used for canonicals, sitemap, robots.txt, Open Graph images, and JSON-LD.
 * Uses the active live deployment origin so links and images never 404 on Hostinger prior to DNS cutover.
 */
export function getSiteUrl(): string {
  return getCanonicalAppUrl();
}

const TRUSTED_QR_HOST_RE =
  /^(?:(?:[a-z0-9-]+\.)?delhidelicious\.pl|delhi-delicious(?:-[a-z0-9-]+)?\.vercel\.app|localhost|127\.0\.0\.1)$/i;

/**
 * Resolves the QR base URL for authenticated admin table QR generation,
 * preferring the active trusted browser origin when viewing preview/staging URLs
 * before custom domain DNS cutover.
 */
export function resolveTrustedQrBaseUrl(fallbackUrl: string, browserOrigin?: string | null): string {
  const cleanFallback = normalizeHttpOrigin(fallbackUrl) ?? DEFAULT_LIVE_APP_URL;
  if (browserOrigin) {
    const normalizedBrowser = normalizeHttpOrigin(browserOrigin);
    if (normalizedBrowser) {
      const browserHost = new URL(normalizedBrowser).hostname;
      const fallbackHost = new URL(cleanFallback).hostname;
      if (browserHost === fallbackHost || TRUSTED_QR_HOST_RE.test(browserHost)) {
        return normalizedBrowser;
      }
    }
  }
  return cleanFallback;
}

export function publicUrl(locale: string, path = '/') {
  return getSiteUrl() + '/' + locale + (path === '/' ? '' : path);
}

export function alternateUrls(path: string) {
  return { pl: publicUrl('pl', path), en: publicUrl('en', path), 'x-default': publicUrl('pl', path) };
}
