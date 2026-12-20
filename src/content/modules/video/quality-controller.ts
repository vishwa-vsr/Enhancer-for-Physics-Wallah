import { state } from '../../state';
import { VideoQuality } from '../../types';
import { dispatchToBridge, PWC_REQUEST_BRIDGE_STATE_EVENT } from '../bridge-messenger';

let isListening = false;

export function syncBridgeQualityState(): void {
  const active = Boolean(state.extensionEnabled && state.constantVideoQuality);
  syncConstantQuality(active);
  if (active) {
    applyQuality(state.preferredQuality);
  }
}

export function initQualityController(): void {
  if (isListening) return;
  isListening = true;

  // If the bridge boots asynchronously after content.js (e.g. fallback injection), replay settings
  window.addEventListener(PWC_REQUEST_BRIDGE_STATE_EVENT, () => {
    syncBridgeQualityState();
  });

  // Ensure bridge script is injected if not already running via manifest world: MAIN
  ensureBridgeInjected();
}

function injectBridgeScriptTag(): void {
  if (document.documentElement?.dataset?.pwcBridgeLoaded === '1') return;

  const SCRIPT_ID = 'pwc-engine-bridge-script';
  if (document.getElementById(SCRIPT_ID)) return;

  const parent = document.head || document.documentElement;
  if (!parent) return;

  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
      const script = document.createElement('script');
      script.id = SCRIPT_ID;
      script.src = chrome.runtime.getURL('engine-bridge.js');
      script.addEventListener(
        'load',
        () => {
          syncBridgeQualityState();
        },
        { once: true },
      );
      parent.appendChild(script);
    }
  } catch (_e) {
    // Suppress if runtime unavailable
  }
}

// Fallback dynamic injection in case browser doesn't support world: MAIN or blocked
export function ensureBridgeInjected(): void {
  if (document.documentElement?.dataset?.pwcBridgeLoaded === '1') return;

  // Defer fallback check while loading so manifest world: MAIN script finishes setting its marker
  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        setTimeout(injectBridgeScriptTag, 0);
      },
      { once: true },
    );
    return;
  }

  injectBridgeScriptTag();
}

// Sync constant quality state to localStorage and notify bridge
export function syncConstantQuality(enabled: boolean): void {
  try {
    localStorage.setItem('pwc_constant_quality', enabled ? 'true' : 'false');
  } catch {
    // Ignored: localStorage not writable
  }

  dispatchToBridge('PWC_SET_CONSTANT_QUALITY_ENABLED', { enabled });
}

// Apply quality to player via engine bridge
export function applyQuality(quality: VideoQuality): void {
  if (!state.extensionEnabled || !state.constantVideoQuality) return;
  const target = quality || state.preferredQuality || '720p';

  dispatchToBridge('PWC_SET_QUALITY', { quality: target });
}

// Automatically apply user preferred quality when video starts / loads
export function autoApplyPreferredQuality(): void {
  if (!state.extensionEnabled || !state.constantVideoQuality) return;
  const target = state.preferredQuality || '720p';
  applyQuality(target);
}
