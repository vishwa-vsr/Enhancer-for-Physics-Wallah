import { isOfficialPwHostname } from './pdf';

export const PW_OPEN_DPP_NEW_TAB_EVENT = 'PWC_SET_OPEN_DPP_NEW_TAB';
export const PW_OPEN_DPP_NEW_TAB_REQUEST_EVENT = 'PWC_REQUEST_OPEN_DPP_NEW_TAB';
export const PW_OPEN_DPP_URL_EVENT = 'PWC_OPEN_DPP_URL';
export const OPEN_DPP_TAB_MESSAGE_TYPE = 'PWC_OPEN_DPP_TAB';

// Matches interactive PW DPP quiz routes (Start, Resume, Result, Solution, Reattempt, etc.)
const DPP_QUIZ_PATH_RE = /^\/practice(?:-v2)?\/dpp\/[^/]+(?:\/.*)?$/i;

/**
 * Returns the canonical HTTPS URL if `rawUrl` points to an official PW interactive DPP quiz page
 * (Start, Resume, Result, Solution, Reattempt, etc.). Excludes DPP index pages, PDFs, and videos.
 */
export function resolvePwDppQuizUrl(
  rawUrl: string | URL | null | undefined,
  baseOrigin?: string,
): string | null {
  if (rawUrl === null || rawUrl === undefined) return null;
  try {
    const parsed =
      rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl), baseOrigin || 'https://www.pw.live');
    if (parsed.protocol !== 'https:') {
      return null;
    }
    if (!isOfficialPwHostname(parsed.hostname)) {
      return null;
    }
    if (!DPP_QUIZ_PATH_RE.test(parsed.pathname)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Returns the target DPP quiz URL to open in a new tab when navigating from a non-DPP PW page.
 * Skips interception when already inside a DPP quiz tab so quiz->result->solution transitions stay in place.
 */
export function shouldInterceptDppNavigation(
  targetUrl: string | URL | null | undefined,
  currentUrl: string,
): string | null {
  if (resolvePwDppQuizUrl(currentUrl)) {
    return null;
  }
  return resolvePwDppQuizUrl(targetUrl, currentUrl);
}
