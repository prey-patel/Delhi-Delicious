/** Staff-facing menu labels always follow the admin locale. */
export function menuName(locale: string, en?: string | null, pl?: string | null) {
  const preferred = locale === 'pl' ? pl : en;
  const fallback = locale === 'pl' ? en : pl;
  return preferred?.trim() || fallback?.trim() || (locale === 'pl' ? 'Bez nazwy' : 'Unnamed');
}
