import { isPwNotesViewerPath } from './pdf';

const EXCLUDED_DARK_MODE_PREFIXES = ['/study-v2/pi', '/study/pi'];

/**
 * Returns true when a PW pathname should skip the base dark-mode invert filter.
 * Callers should pass `location.pathname` (query strings and hashes are ignored).
 */
export function isPwDarkModeExcludedPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  if (isPwNotesViewerPath(normalized) || normalized.endsWith('.pdf')) {
    return true;
  }
  return EXCLUDED_DARK_MODE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}
