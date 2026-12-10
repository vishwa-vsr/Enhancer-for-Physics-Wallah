/**
 * Detects whether the current window is a phone in normal mobile mode.
 * Returns false on desktops, laptops, tablets, and phones with "Desktop site" enabled.
 */
export function isMobilePhoneViewport(win: Window = window): boolean {
  const ua = win.navigator?.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isMobileUa = /Mobi/i.test(ua);
  const isAppleHandheld = /iPhone|iPod/i.test(ua);

  // Desktop browsers and mobile browsers with "Desktop site" enabled omit mobile/Android UA markers
  if (!isAndroid && !isMobileUa && !isAppleHandheld) {
    return false;
  }

  // Tablets (Android Tablet / iPad) keep full desktop/tablet features
  if (/Tablet|iPad/i.test(ua)) {
    return false;
  }

  if (isMobileUa || isAppleHandheld) {
    return true;
  }

  // Fallback for Android UAs that omit "Mobile"/"Tablet": phones have shorter side < 600px
  const minDim = Math.min(win.innerWidth || 0, win.innerHeight || 0);
  return minDim > 0 && minDim < 600;
}

/**
 * Resolves phone mode for the extension popup, checking the active PW tab so
 * Firefox Android's per-tab "Desktop site" toggle also unlocks popup features.
 */
export async function detectPopupPhoneMode(win: Window = window): Promise<boolean> {
  if (!isMobilePhoneViewport(win)) {
    return false;
  }

  if (typeof chrome === 'undefined' || !chrome.tabs?.query || !chrome.tabs?.sendMessage) {
    return true;
  }

  try {
    const tabs = await new Promise<chrome.tabs.Tab[]>((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (result) => {
        void chrome.runtime?.lastError;
        resolve(Array.isArray(result) ? result : []);
      });
    });

    const activeTabId = tabs[0]?.id;
    if (typeof activeTabId !== 'number') {
      return true;
    }

    const response = await new Promise<{ isPhone?: boolean } | null>((resolve) => {
      chrome.tabs.sendMessage(activeTabId, { type: 'PWC_GET_DEVICE_MODE' }, (res) => {
        void chrome.runtime?.lastError;
        resolve(res && typeof res === 'object' ? (res as { isPhone?: boolean }) : null);
      });
    });

    if (response && typeof response.isPhone === 'boolean') {
      return response.isPhone;
    }
  } catch {
    // Ignore tab messaging errors on non-PW tabs
  }

  return true;
}
