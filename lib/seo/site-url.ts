// Search and social links always point to the public domain, including on previews.
export function getSiteUrl() {
  return 'https://delhidelicious.pl';
}

/**
 * Trusted server-side origin for transactional emails and QR links.
 * Never derives origins from untrusted HTTP Host headers.
 */
export function getCanonicalAppUrl(): string {
  const candidates = [
    process.env.APP_BASE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
    process.env.NEXT_PUBLIC_SITE_URL,
    getSiteUrl(),
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        return url.toString().replace(/\/+$/, '');
      }
    } catch {
      // Skip malformed URL candidates
    }
  }
  return getSiteUrl();
}

const TRUSTED_QR_HOST_RE =
  /^(?:(?:[a-z0-9-]+\.)?delhidelicious\.pl|delhi-delicious(?:-[a-z0-9-]+)?\.vercel\.app|localhost|127\.0\.0\.1)$/i;

/**
 * Resolves the QR base URL for authenticated admin table QR generation,
 * preferring the active trusted browser origin when viewing preview/staging URLs
 * before custom domain DNS cutover.
 */
export function resolveTrustedQrBaseUrl(fallbackUrl: string, browserOrigin?: string | null): string {
  if (browserOrigin) {
    try {
      const parsed = new URL(browserOrigin);
      const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
      if (isHttp && TRUSTED_QR_HOST_RE.test(parsed.hostname)) {
        return parsed.origin.replace(/\/+$/, '');
      }
    } catch {
      // Ignore invalid origin
    }
  }
  return fallbackUrl.replace(/\/+$/, '');
}

export function publicUrl(locale: string, path = '/') {
  return getSiteUrl() + '/' + locale + (path === '/' ? '' : path);
}

export function alternateUrls(path: string) {
  return { pl: publicUrl('pl', path), en: publicUrl('en', path), 'x-default': publicUrl('pl', path) };
}
