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
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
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

export function publicUrl(locale: string, path = '/') {
  return getSiteUrl() + '/' + locale + (path === '/' ? '' : path);
}

export function alternateUrls(path: string) {
  return { pl: publicUrl('pl', path), en: publicUrl('en', path), 'x-default': publicUrl('pl', path) };
}
