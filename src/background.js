// Background Service Worker for PW Control (Manifest V3)

const UNINSTALL_URL = 'https://docs.google.com/forms/d/e/1FAIpQLScW98YLIwoVbtv27qBN9e9ECJSoDfJfPEHHZ6EdEL_WLHqCfQ/viewform';
const OPEN_DPP_TAB_MESSAGE_TYPE = 'PWC_OPEN_DPP_TAB';
const OFFICIAL_PW_HOST_SUFFIXES = ['pw.live', 'penpencil.co', 'penpencil.xyz', 'pwnet.in'];
const DPP_QUIZ_PATH_RE = /^\/practice(?:-v2)?\/dpp\/[^/]+(?:\/.*)?$/i;

function resolveAllowedDppUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const isAllowedHost = OFFICIAL_PW_HOST_SUFFIXES.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
    if (!isAllowedHost) return null;
    if (!DPP_QUIZ_PATH_RE.test(parsed.pathname)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

async function setupExtensionOnInstall() {
  try {
    // Configure uninstall survey URL
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.setUninstallURL === 'function') {
      try {
        await chrome.runtime.setUninstallURL(UNINSTALL_URL);
      } catch (err) {
        console.warn('[PW Control] Warning setting uninstall URL:', err);
      }
    }

    // Initialize install date if not already recorded and clean up retired v1.1.1.2 keys
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        const result = await chrome.storage.local.get('installDate');
        if (!result || !result.installDate) {
          await chrome.storage.local.set({ installDate: Date.now() });
        }
        if (typeof chrome.storage.local.remove === 'function') {
          await chrome.storage.local.remove('hideSpeed');
        }
      } catch (err) {
        console.warn('[PW Control] Warning updating storage on install/update:', err);
      }
    }
  } catch (e) {
    console.warn('[PW Control] Error during install setup:', e);
  }
}

// Event-driven listener: strictly executed on install or extension update
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    setupExtensionOnInstall();
  });
}

// Open validated PW interactive DPP quiz URLs in a focused tab next to the sender tab
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== OPEN_DPP_TAB_MESSAGE_TYPE) {
      return undefined;
    }
    const senderTab = sender && sender.tab;
    if (!senderTab) {
      sendResponse({ ok: false });
      return undefined;
    }
    const safeUrl = resolveAllowedDppUrl(message.url);
    if (!safeUrl || !chrome.tabs || typeof chrome.tabs.create !== 'function') {
      sendResponse({ ok: false });
      return undefined;
    }

    const createProps = { url: safeUrl, active: true };
    if (typeof senderTab.index === 'number') {
      createProps.index = senderTab.index + 1;
    }
    if (typeof senderTab.id === 'number') {
      createProps.openerTabId = senderTab.id;
    }

    try {
      chrome.tabs.create(createProps, () => {
        const err = chrome.runtime && chrome.runtime.lastError;
        sendResponse({ ok: !err });
      });
      return true;
    } catch {
      sendResponse({ ok: false });
      return undefined;
    }
  });
}
