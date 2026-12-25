/**
 * Escapes user search input before interpolating into a PostgREST `.or()` filter expression.
 * Neutralizes filter separator syntax (`,`, `(`, `)`, quotes) and LIKE wildcards (`\`, `%`, `_`).
 */
export function sanitizePostgrestSearchTerm(raw: string, maxLength = 100): string {
  return raw
    .trim()
    .slice(0, maxLength)
    .replace(/\\/g, '\\\\')
    .replace(/[%_]/g, (ch) => `\\${ch}`)
    .replace(/[,()*'"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
