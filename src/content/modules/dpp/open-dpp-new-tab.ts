import {
  OPEN_DPP_TAB_MESSAGE_TYPE,
  PW_OPEN_DPP_NEW_TAB_EVENT,
  PW_OPEN_DPP_NEW_TAB_REQUEST_EVENT,
  PW_OPEN_DPP_URL_EVENT,
  resolvePwDppQuizUrl,
} from '../../../shared/dpp';
import { state } from '../../state';
import { dispatchToBridge } from '../bridge-messenger';

let isListenersBound = false;

export function isOpenDppNewTabActive(): boolean {
  return Boolean(state.extensionEnabled && state.openDppInNewTab);
}

function dispatchOpenDppNewTabState(enabled: boolean): void {
  dispatchToBridge(PW_OPEN_DPP_NEW_TAB_EVENT, { enabled });
}

function fallbackWindowOpen(safeUrl: string): void {
  try {
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  } catch {
    // Ignored: browser blocked fallback tab open
  }
}

function openValidatedDppTab(rawUrl: unknown): void {
  if (!isOpenDppNewTabActive() || typeof rawUrl !== 'string') {
    return;
  }
  const safeUrl = resolvePwDppQuizUrl(rawUrl, window.location.origin);
  if (!safeUrl) {
    return;
  }

  try {
    if (
      typeof chrome !== 'undefined' &&
      chrome.runtime &&
      chrome.runtime.id &&
      typeof chrome.runtime.sendMessage === 'function'
    ) {
      chrome.runtime.sendMessage({ type: OPEN_DPP_TAB_MESSAGE_TYPE, url: safeUrl }, () => {
        if (chrome.runtime?.lastError) {
          fallbackWindowOpen(safeUrl);
        }
      });
      return;
    }
  } catch {
    // Fall back to window.open below if messaging fails
  }

  fallbackWindowOpen(safeUrl);
}

function ensureBridgeListeners(): void {
  if (isListenersBound || typeof window === 'undefined') {
    return;
  }
  isListenersBound = true;

  window.addEventListener(PW_OPEN_DPP_NEW_TAB_REQUEST_EVENT, () => {
    dispatchOpenDppNewTabState(isOpenDppNewTabActive());
  });

  window.addEventListener(PW_OPEN_DPP_URL_EVENT, (event: Event) => {
    const customEvt = event as CustomEvent<{ url?: unknown }>;
    openValidatedDppTab(customEvt?.detail?.url);
  });
}

/**
 * Syncs Open DPP in New Tab setting to the MAIN-world engine bridge and binds tab-open listeners.
 */
export function syncOpenDppNewTab(): void {
  const enabled = isOpenDppNewTabActive();
  ensureBridgeListeners();
  dispatchOpenDppNewTabState(enabled);
}
