import {
  CONTENT_STORAGE_KEYS,
  DEFAULT_HIDE_SETTINGS,
  DEFAULT_SETTINGS,
  HIDE_SETTING_KEYS,
} from '../shared/types';
import { ContentState, HideSettings, StateChangeListener, ThemeMode, VideoQuality } from './types';
import {
  resolveSafeHoldSpeedKey,
  resolveSafeSpeedShortcuts,
  sanitizeHoldSpeedKey,
  sanitizeSpeedShortcut,
} from '../shared/shortcuts';
import { clamp, sanitizeSnapPoints } from '../shared/utils';
import { sanitizeHexColor, sanitizeThinBarHeight } from '../shared/colors';
import { sanitizeDarkOverlayOpacity } from '../shared/overlay';
import { VOLUME_BOOSTER_DEFAULT, sanitizeVolumeBoosterLevel } from '../shared/audio';
import {
  DEFAULT_TIME_DISPLAY_MODE,
  LEGACY_TIME_DISPLAY_KEYS,
  isTimeDisplayMode,
  migrateLegacyTimeDisplay,
  sanitizeTimeDisplayMode,
} from '../shared/time-display';

export { sanitizeSnapPoints };

const HIDE_KEY_SET = new Set<string>(HIDE_SETTING_KEYS);

function buildDefaultContentState(): ContentState {
  const base: Record<string, unknown> = {};
  for (const key of CONTENT_STORAGE_KEYS) {
    if (key === 'preferredSpeed' || HIDE_KEY_SET.has(key)) continue;
    const val = DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS];
    base[key] = Array.isArray(val) ? [...val] : val;
  }
  return {
    ...(base as Omit<ContentState, 'currentSpeed' | 'hideSettings'>),
    currentSpeed: DEFAULT_SETTINGS.preferredSpeed,
    hideSettings: { ...DEFAULT_HIDE_SETTINGS },
  };
}

export const DEFAULT_CONTENT_STATE: ContentState = buildDefaultContentState();

export const state: ContentState = buildDefaultContentState();

const listeners: Set<StateChangeListener> = new Set();

export function subscribeState(listener: StateChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(changedKeys: string[]): void {
  listeners.forEach((fn) => {
    try {
      fn(state, changedKeys);
    } catch (err) {
      console.error('PW Control state listener error:', err);
    }
  });
}

function hasChromeStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    !!chrome.runtime &&
    !!chrome.runtime.id &&
    !!chrome.storage &&
    !!chrome.storage.local
  );
}

export function safeGetSettings(callback: (result: Record<string, unknown>) => void): void {
  if (!hasChromeStorage()) return;
  try {
    chrome.storage.local.get(
      [...CONTENT_STORAGE_KEYS, ...LEGACY_TIME_DISPLAY_KEYS],
      function (result) {
        try {
          if (chrome.runtime && chrome.runtime.id) {
            callback(result);
          }
        } catch (_e) {
          // Ignored: extension context invalidated
        }
      },
    );
  } catch (_err) {
    // Ignored: chrome runtime unavailable
  }
}

function safeRemoveSettings(keys: readonly string[]): void {
  if (!hasChromeStorage() || typeof chrome.storage.local.remove !== 'function') return;
  try {
    chrome.storage.local.remove([...keys], function () {
      const _lastError = chrome.runtime.lastError;
      void _lastError;
    });
  } catch (_err) {
    // Ignored: chrome runtime unavailable
  }
}

// Track values written by this content script so chrome.storage.onChanged echoes never revert newer local state
const recentLocalWrites = new Map<string, Array<{ value: unknown; expiresAt: number }>>();
const LOCAL_WRITE_ECHO_TTL_MS = 2000;

function recordLocalWrite(key: string, value: unknown): void {
  const now = Date.now();
  const list = (recentLocalWrites.get(key) || []).filter((entry) => entry.expiresAt > now);
  list.push({ value, expiresAt: now + LOCAL_WRITE_ECHO_TTL_MS });
  recentLocalWrites.set(key, list);
}

function consumeMatchingLocalWrite(key: string, newValue: unknown): boolean {
  const now = Date.now();
  const list = recentLocalWrites.get(key);
  if (!list || list.length === 0) return false;

  const active = list.filter((entry) => entry.expiresAt > now);
  const idx = active.findIndex((entry) => entry.value === newValue);
  if (idx !== -1) {
    active.splice(idx, 1);
    if (active.length > 0) {
      recentLocalWrites.set(key, active);
    } else {
      recentLocalWrites.delete(key);
    }
    return true;
  }

  if (active.length > 0) {
    recentLocalWrites.set(key, active);
  } else {
    recentLocalWrites.delete(key);
  }
  return false;
}

export function safeSetSettings(data: Record<string, unknown>): void {
  if (!hasChromeStorage()) return;
  for (const key of Object.keys(data)) {
    recordLocalWrite(key, data[key]);
  }
  try {
    chrome.storage.local.set(data, function () {
      // Read lastError to suppress orphaned context developer warnings in console
      const _lastError = chrome.runtime.lastError;
      void _lastError;
    });
  } catch (_err) {
    // Ignored: chrome runtime unavailable
  }
}

const DEFAULT_SPEED_SHORTCUTS: Record<'keySpeedUp' | 'keySlowDown' | 'keyReset', string> = {
  keySpeedUp: 'h',
  keySlowDown: 'j',
  keyReset: 'l',
};

function parseFloatWithFallback(raw: unknown, fallback: number, allowZero = false): number {
  if (raw === undefined) return fallback;
  const n = parseFloat(String(raw));
  if (isNaN(n)) return fallback;
  return !allowZero && n === 0 ? fallback : n;
}

// Declarative normalizers for non-boolean content state keys (shared by initState and onChanged)
const CUSTOM_KEY_APPLIERS: Record<string, (raw: unknown) => void> = {
  preferredSpeed: (raw) => {
    state.currentSpeed = parseFloat(String(raw)) || 1.0;
  },
  preferredQuality: (raw) => {
    state.preferredQuality = (raw as VideoQuality) || '720p';
  },
  snapPoints: (raw) => {
    state.snapPoints = sanitizeSnapPoints(raw);
  },
  volumeScrollMouseStep: (raw) => {
    state.volumeScrollMouseStep =
      raw !== undefined ? clamp(Math.round(Number(raw) || 5), 1, 30) : 5;
  },
  volumeScrollTrackpadStep: (raw) => {
    state.volumeScrollTrackpadStep =
      raw !== undefined ? clamp(Math.round(Number(raw) || 2), 1, 10) : 2;
  },
  volumeBubbleDelay: (raw) => {
    state.volumeBubbleDelay = parseFloatWithFallback(raw, 0.4, true);
  },
  holdSpaceSpeed: (raw) => {
    state.holdSpaceSpeed = parseFloatWithFallback(raw, 2.0, true);
  },
  holdSpeedKey: (raw) => {
    state.holdSpeedKey = sanitizeHoldSpeedKey(raw);
  },
  autoHideDelay: (raw) => {
    state.autoHideDelay = parseFloatWithFallback(raw, 0.8);
  },
  timeDisplayMode: (raw) => {
    state.timeDisplayMode = sanitizeTimeDisplayMode(raw, DEFAULT_TIME_DISPLAY_MODE);
  },
  thinProgressBarHeight: (raw) => {
    state.thinProgressBarHeight = sanitizeThinBarHeight(raw);
  },
  thinProgressBarColor: (raw) => {
    state.thinProgressBarColor = sanitizeHexColor(raw);
  },
  darkOverlayOpacity: (raw) => {
    state.darkOverlayOpacity = sanitizeDarkOverlayOpacity(raw);
  },
  skipSilenceSilenceSpeed: (raw) => {
    state.skipSilenceSilenceSpeed = parseFloatWithFallback(raw, 6.0);
  },
  skipSilenceThreshold: (raw) => {
    const n = raw !== undefined ? parseInt(String(raw), 10) : NaN;
    state.skipSilenceThreshold = isNaN(n) || n === 0 ? -40 : n;
  },
  skipSilenceTimeSaved: (raw) => {
    state.skipSilenceTimeSaved = Number(raw) || 0;
  },
  skipSilenceMinDuration: (raw) => {
    state.skipSilenceMinDuration = parseFloatWithFallback(raw, 0.5);
  },
  volumeBoosterLevel: (raw) => {
    state.volumeBoosterLevel = sanitizeVolumeBoosterLevel(raw, VOLUME_BOOSTER_DEFAULT);
  },
  themeMode: (raw) => {
    state.themeMode = (raw as ThemeMode) || 'dark';
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.classList.toggle('pwc-light-theme', state.themeMode === 'light');
    }
  },
};

function applySingleSetting(key: string, raw: unknown): boolean {
  if (HIDE_KEY_SET.has(key)) {
    state.hideSettings[key as keyof HideSettings] = !!raw;
    return true;
  }

  const custom = CUSTOM_KEY_APPLIERS[key];
  if (custom) {
    custom(raw);
    return true;
  }

  if (key in DEFAULT_SPEED_SHORTCUTS) {
    const k = key as keyof typeof DEFAULT_SPEED_SHORTCUTS;
    state[k] = sanitizeSpeedShortcut(raw, DEFAULT_SPEED_SHORTCUTS[k]);
    return true;
  }

  if (key in DEFAULT_CONTENT_STATE) {
    const defVal = DEFAULT_CONTENT_STATE[key as keyof ContentState];
    if (typeof defVal === 'boolean') {
      (state as unknown as Record<string, unknown>)[key] = defVal ? raw !== false : !!raw;
      return true;
    }
    if (typeof defVal === 'string') {
      (state as unknown as Record<string, unknown>)[key] = raw !== undefined ? String(raw) : defVal;
      return true;
    }
  }

  return false;
}

let isInitialized = false;

// Initialize state from storage and listen to onChanged
export function initState(onLoaded?: () => void): void {
  if (isInitialized) return;
  isInitialized = true;

  safeGetSettings(function (result) {
    for (const key of CONTENT_STORAGE_KEYS) {
      if (key in DEFAULT_SPEED_SHORTCUTS) continue;
      if (HIDE_KEY_SET.has(key)) {
        if (Object.prototype.hasOwnProperty.call(result, key)) {
          state.hideSettings[key as keyof HideSettings] = !!result[key];
        }
        continue;
      }
      if (key === 'preferredSpeed') {
        const rawSpeed = result.preferredSpeed;
        if (typeof rawSpeed === 'number' || typeof rawSpeed === 'string') {
          const parsed = typeof rawSpeed === 'number' ? rawSpeed : parseFloat(rawSpeed);
          if (Number.isFinite(parsed) && parsed > 0) {
            state.currentSpeed = parsed;
          }
        }
        continue;
      }
      if (key === 'snapPoints') {
        if (
          result.snapPoints &&
          Array.isArray(result.snapPoints) &&
          result.snapPoints.length === 4
        ) {
          state.snapPoints = sanitizeSnapPoints(result.snapPoints);
        }
        continue;
      }
      applySingleSetting(key, result[key]);
    }

    if (result.timeDisplayMode === undefined || !isTimeDisplayMode(result.timeDisplayMode)) {
      const migrated = migrateLegacyTimeDisplay(result);
      if (migrated !== undefined) {
        state.timeDisplayMode = migrated;
        const updates: Record<string, unknown> = { timeDisplayMode: migrated };
        if (result.timeDisplayEnabled === undefined) {
          state.timeDisplayEnabled = true;
          updates.timeDisplayEnabled = true;
        }
        safeSetSettings(updates);
        safeRemoveSettings(LEGACY_TIME_DISPLAY_KEYS);
      } else {
        state.timeDisplayMode = DEFAULT_TIME_DISPLAY_MODE;
      }
    }

    const resolvedSpeedKeys = resolveSafeSpeedShortcuts(result, [
      state.keyChat,
      state.keyTimeline,
      state.keyNotes,
      state.keyDoubt,
      state.keyFullscreen,
      state.keyExit,
    ]);
    const shortcutFixes: Record<string, string> = {};
    for (const k of ['keySpeedUp', 'keySlowDown', 'keyReset'] as const) {
      state[k] = resolvedSpeedKeys[k];
      if (result[k] !== undefined && result[k] !== state[k]) {
        shortcutFixes[k] = state[k];
      }
    }
    if (Object.keys(shortcutFixes).length > 0) {
      safeSetSettings(shortcutFixes);
    }

    const resolvedHoldKey = resolveSafeHoldSpeedKey(state.holdSpeedKey, [
      resolvedSpeedKeys.keySpeedUp,
      resolvedSpeedKeys.keySlowDown,
      resolvedSpeedKeys.keyReset,
      state.keyChat,
      state.keyTimeline,
      state.keyNotes,
      state.keyDoubt,
      state.keyFullscreen,
      state.keyExit,
    ]);
    if (resolvedHoldKey !== state.holdSpeedKey) {
      state.holdSpeedKey = resolvedHoldKey;
      safeSetSettings({ holdSpeedKey: resolvedHoldKey });
    } else if (result.holdSpeedKey !== undefined && result.holdSpeedKey !== state.holdSpeedKey) {
      safeSetSettings({ holdSpeedKey: state.holdSpeedKey });
    }

    // Always ensure initial theme class matches stored/default themeMode
    CUSTOM_KEY_APPLIERS.themeMode(state.themeMode);

    if (onLoaded) {
      onLoaded();
    }
    notifyListeners(['*']);
  });

  // Listen for storage changes from the settings popup
  if (hasChromeStorage() && chrome.storage.onChanged) {
    try {
      chrome.storage.onChanged.addListener(function (changes, area) {
        try {
          if (!chrome.runtime || !chrome.runtime.id) return;
          if (area !== 'local') return;

          const changedKeys: string[] = [];
          for (const key of Object.keys(changes)) {
            const nextVal = changes[key].newValue;
            if (consumeMatchingLocalWrite(key, nextVal)) {
              continue;
            }
            if (applySingleSetting(key, nextVal)) {
              changedKeys.push(key);
            }
          }
          if (changedKeys.length > 0) {
            notifyListeners(changedKeys);
          }
        } catch (_e) {
          // Ignored: extension context invalidated
        }
      });
    } catch (_err) {
      // Ignored: chrome runtime unavailable
    }
  }
}
