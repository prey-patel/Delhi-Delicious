const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

const HTML_ESCAPE_RE = /[&<>"'`]/g;

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch] || ch);
}

export function escapeHtmlAttr(value: unknown): string {
  return escapeHtml(value);
}

export function escapeHtmlMultiline(value: unknown): string {
  if (value === null || value === undefined) return '';
  return escapeHtml(value).replace(/\r\n|\r|\n/g, '<br/>');
}

export function sanitizeHttpUrl(value: unknown): string {
  if (typeof value !== 'string') return '#';
  const trimmed = value.trim();
  if (!trimmed) return '#';

  if (trimmed.startsWith('/')) {
    // Allow safe root-relative paths, reject protocol-relative //evil.com
    return trimmed.startsWith('//') ? '#' : escapeHtmlAttr(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return escapeHtmlAttr(parsed.toString());
    }
  } catch {
    return '#';
  }
  return '#';
}

export function sanitizeEmailHeaderText(value: unknown, maxLen = 200): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\r\n\0-\x1F\x7F]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}
