import { state, safeSetSettings } from '../../state';
import { VideoQuality } from '../../types';
import { dispatchToBridge, PWC_REQUEST_BRIDGE_STATE_EVENT } from '../bridge-messenger';

let currentQuality: VideoQuality = '720p';
let availableQualities: number[] = [720, 480, 360, 240];
let isListening = false;

export function getCurrentQuality(): VideoQuality {
  return currentQuality;
}

export function getAvailableQualities(): number[] {
  return availableQualities;
}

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

  // Listen for state broadcasts from engine-bridge running in MAIN world
  window.addEventListener('PWC_QUALITY_STATE', ((e: CustomEvent) => {
    try {
      if (e.detail) {
        if (e.detail.currentQuality) {
          currentQuality = String(e.detail.currentQuality) as VideoQuality;
        }
        const rawQualities = e.detail.availableQualities;
        if (rawQualities && typeof rawQualities.length === 'number' && rawQualities.length > 0) {
          availableQualities = Array.from(rawQualities as ArrayLike<number>).filter(
            (n) => typeof n === 'number' && !isNaN(n),
          );
        }
      }
    } catch {
      // Ignore cross-world property read errors
    }
  }) as EventListener);

  // If the bridge boots asynchronously after content.js (e.g. fallback injection), replay settings
  window.addEventListener(PWC_REQUEST_BRIDGE_STATE_EVENT, () => {
    syncBridgeQualityState();
  });

  // Request current state from bridge
  dispatchToBridge('PWC_REQUEST_QUALITY');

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
          dispatchToBridge('PWC_REQUEST_QUALITY');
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

  if (document.head || document.documentElement) {
    injectBridgeScriptTag();
    return;
  }

  document.addEventListener('DOMContentLoaded', injectBridgeScriptTag, { once: true });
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
  currentQuality = target;

  dispatchToBridge('PWC_SET_QUALITY', { quality: target });
}

// Save user preferred quality setting and apply it immediately
export function saveQuality(quality: VideoQuality): void {
  state.preferredQuality = quality;
  safeSetSettings({ preferredQuality: quality });
  if (state.constantVideoQuality) {
    applyQuality(quality);
  }
}

// Automatically apply user preferred quality when video starts / loads
export function autoApplyPreferredQuality(): void {
  if (!state.extensionEnabled || !state.constantVideoQuality) return;
  const target = state.preferredQuality || '720p';
  applyQuality(target);
}
