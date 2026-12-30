// Background Service Worker for PW Control (Manifest V3)

const UNINSTALL_URL = 'https://docs.google.com/forms/d/e/1FAIpQLScW98YLIwoVbtv27qBN9e9ECJSoDfJfPEHHZ6EdEL_WLHqCfQ/viewform';
const OPEN_DPP_TAB_MESSAGE_TYPE = 'PWC_OPEN_DPP_TAB';
const OFFICIAL_PW_HOST_SUFFIXES = ['pw.live', 'penpencil.co', 'penpencil.xyz', 'pwnet.in'];
const DPP_QUIZ_PATH_RE = /^\/practice(?:-v2)?\/dpp\/[^/]+(?:\/.*)?$/i;
const DEFAULTS_MIGRATION_FLAG = 'hasMigratedDefaultOnToggles';
const LEGACY_FALSE_DEFAULT_KEYS = [
  'constantVideoQuality',
  'enableInstantHide',
  'nativePdfViewer',
  'openDppInNewTab',
  'volumeScrollEnabled',
  'holdSpaceSpeedUp',
];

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

async function setupExtensionOnInstall(details) {
  try {
    // Configure uninstall survey URL
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.setUninstallURL === 'function') {
      try {
        await chrome.runtime.setUninstallURL(UNINSTALL_URL);
      } catch (err) {
        console.warn('[PW Control] Warning setting uninstall URL:', err);
      }
    }

    // Initialize install date, preserve untouched legacy-false defaults for existing users on update, and clean up retired keys
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        const keysToRead = ['installDate', DEFAULTS_MIGRATION_FLAG, ...LEGACY_FALSE_DEFAULT_KEYS];
        const result = (await chrome.storage.local.get(keysToRead)) || {};
        const updates = {};

        if (!result.installDate) {
          updates.installDate = Date.now();
        }

        const reason = details && details.reason;
        if (!result[DEFAULTS_MIGRATION_FLAG]) {
          if (reason === 'update') {
            for (const key of LEGACY_FALSE_DEFAULT_KEYS) {
              if (result[key] === undefined) {
                updates[key] = false;
              }
            }
            updates[DEFAULTS_MIGRATION_FLAG] = true;
          } else if (reason === 'install') {
            updates[DEFAULTS_MIGRATION_FLAG] = true;
          }
        }

        if (Object.keys(updates).length > 0) {
          await chrome.storage.local.set(updates);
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
  chrome.runtime.onInstalled.addListener((details) => {
    setupExtensionOnInstall(details);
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
