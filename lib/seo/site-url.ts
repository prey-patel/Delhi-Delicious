// Search and social links always point to the public domain, including on previews.
export function getSiteUrl() {
  return 'https://delhidelicious.pl';
}

export function publicUrl(locale: string, path = '/') {
  return getSiteUrl() + '/' + locale + (path === '/' ? '' : path);
}

export function alternateUrls(path: string) {
  return { pl: publicUrl('pl', path), en: publicUrl('en', path), 'x-default': publicUrl('pl', path) };
}
