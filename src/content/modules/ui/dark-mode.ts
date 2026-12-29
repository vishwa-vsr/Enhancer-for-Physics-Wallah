// PW Dark Mode base invert filter inspired by Rudransh Joshi's PWUtils.
// Source: https://github.com/FireHead90544/PWUtils
import { isPwDarkModeExcludedPath } from '../../../shared/darkMode';
import { state } from '../../state';

export const PW_DARK_MODE_CLASS = 'pwc-pw-dark-mode';
export const PW_DARK_MODE_WATCH_CLASS = 'pwc-pw-watch-page';

const WATCH_PATH_RE = /^\/watch(?:\/|$)/i;

/**
 * Returns whether the PW dark-mode class should currently be applied to the page.
 */
export function shouldEnablePwDarkMode(
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '/',
): boolean {
  if (!state.extensionEnabled || !state.pwDarkMode) {
    return false;
  }
  if (typeof window !== 'undefined' && window.top !== window.self) {
    return false;
  }
  return !isPwDarkModeExcludedPath(pathname);
}

/**
 * Syncs the PW dark-mode classes on document.documentElement with current settings and URL.
 */
export function syncPwDarkMode(): boolean {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const enabled = shouldEnablePwDarkMode(pathname);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.classList.toggle(PW_DARK_MODE_CLASS, enabled);
    document.documentElement.classList.toggle(
      PW_DARK_MODE_WATCH_CLASS,
      enabled && WATCH_PATH_RE.test(pathname),
    );
  }
  return enabled;
}
