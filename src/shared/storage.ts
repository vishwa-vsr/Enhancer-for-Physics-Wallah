import { PopupSettings, DEFAULT_SETTINGS } from './types';
import { VOLUME_BOOSTER_MIN, VOLUME_BOOSTER_MAX } from './audio';
import {
  THIN_BAR_MIN_HEIGHT,
  THIN_BAR_MAX_HEIGHT,
  sanitizeHexColor,
} from './colors';
import {
  HOLD_SPEED_SPACE_KEY,
  formatHoldSpeedKey,
  isReservedPlayerKey,
} from './shortcuts';

const isChromeStorageAvailable =
  typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

let memoryStorage: Partial<PopupSettings> = {};
const memoryListeners: Array<(changes: Partial<PopupSettings>) => void> = [];

export const EXCLUDED_BACKUP_KEYS = new Set([
  'installDate',
  'reviewPromptStatus',
  'reviewPromptNextShowTime',
  'hasSeenRefreshPrompt',
]);

export interface ExportedSettingsPayload {
  app: string;
  version: string;
  exportedAt: string;
  settings: Partial<PopupSettings>;
}

export function loadSettings(): Promise<PopupSettings> {
  return new Promise((resolve) => {
    if (isChromeStorageAvailable) {
      chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS), (result) => {
        resolve({ ...DEFAULT_SETTINGS, ...result } as PopupSettings);
      });
    } else {
      resolve({ ...DEFAULT_SETTINGS, ...memoryStorage } as PopupSettings);
    }
  });
}

export function saveSetting<K extends keyof PopupSettings>(key: K, value: PopupSettings[K]): void {
  if (isChromeStorageAvailable) {
    chrome.storage.local.set({ [key]: value }, () => {
      const err = chrome.runtime?.lastError;
      if (err) {
        // eslint-disable-next-line no-console
        console.warn('[PW Control] Failed to save setting:', err.message);
      }
    });
  } else {
    memoryStorage[key] = value;
    notifyMemoryListeners({ [key]: value });
  }
}

export function saveSettings(partial: Partial<PopupSettings>): void {
  if (isChromeStorageAvailable) {
    chrome.storage.local.set(partial, () => {
      const err = chrome.runtime?.lastError;
      if (err) {
        // eslint-disable-next-line no-console
        console.warn('[PW Control] Failed to save settings:', err.message);
      }
    });
  } else {
    memoryStorage = { ...memoryStorage, ...partial };
    notifyMemoryListeners(partial);
  }
}

function notifyMemoryListeners(changes: Partial<PopupSettings>): void {
  for (const listener of memoryListeners) {
    try {
      listener(changes);
    } catch {
      // Ignore listener error
    }
  }
}

export function onSettingsChanged(callback: (changes: Partial<PopupSettings>) => void): void {
  memoryListeners.push(callback);
  if (isChromeStorageAvailable) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local') {
        const parsedChanges: Partial<PopupSettings> = {};
        for (const [key, { newValue }] of Object.entries(changes)) {
          (parsedChanges as Record<string, unknown>)[key] = newValue;
        }
        callback(parsedChanges);
      }
    });
  }
}

/**
 * Creates a clean export payload of all extension settings.
 * Excludes local runtime metadata like install dates and review prompts.
 */
export async function exportSettings(): Promise<ExportedSettingsPayload> {
  const current = await loadSettings();
  const filtered: Partial<PopupSettings> = {};

  for (const [key, val] of Object.entries(current)) {
    if (!EXCLUDED_BACKUP_KEYS.has(key) && key in DEFAULT_SETTINGS) {
      (filtered as Record<string, unknown>)[key] = val;
    }
  }

  const manifestVersion =
    typeof chrome !== 'undefined' && typeof chrome.runtime?.getManifest === 'function'
      ? chrome.runtime.getManifest().version
      : undefined;

  return {
    app: 'Enhancer for Physics Wallah',
    version: manifestVersion || '1.1.1.2',
    exportedAt: new Date().toISOString(),
    settings: filtered,
  };
}

const VALID_QUALITIES = new Set(['auto', '720p', '480p', '360p', '240p']);
const VALID_FINISH_FORMATS = new Set(['clock', 'full']);
const VALID_THEMES = new Set(['light', 'dark']);

const NUMBER_RANGES: Partial<
  Record<keyof PopupSettings, { min: number; max: number; integer?: boolean }>
> = {
  preferredSpeed: { min: 0.5, max: 4.0 },
  holdSpaceSpeed: { min: 1.1, max: 4.0 },
  volumeScrollMouseStep: { min: 1, max: 30, integer: true },
  volumeScrollTrackpadStep: { min: 1, max: 10, integer: true },
  volumeBubbleDelay: { min: 0.2, max: 2.0 },
  thinProgressBarHeight: { min: THIN_BAR_MIN_HEIGHT, max: THIN_BAR_MAX_HEIGHT, integer: true },
  autoHideDelay: { min: 0.5, max: 5.0 },
  skipSilenceSilenceSpeed: { min: 1.5, max: 16.0 },
  skipSilenceThreshold: { min: -60, max: -20, integer: true },
  skipSilenceTimeSaved: { min: 0, max: Number.MAX_SAFE_INTEGER },
  skipSilenceMinDuration: { min: 0.3, max: 3.0 },
  volumeBoosterLevel: { min: VOLUME_BOOSTER_MIN, max: VOLUME_BOOSTER_MAX, integer: true },
};

const SHORTCUT_LABELS: Array<[keyof PopupSettings, string]> = [
  ['holdSpeedKey', 'Hold to Speed Up'],
  ['keySpeedUp', 'Speed Up'],
  ['keySlowDown', 'Slow Down'],
  ['keyReset', 'Reset Speed'],
  ['keyChat', 'Live Chat'],
  ['keyTimeline', 'Note Timeline'],
  ['keyNotes', 'Study Notes'],
  ['keyDoubt', 'Doubt Q&A'],
  ['keyFullscreen', 'Full Screen'],
  ['keyExit', 'Quick Exit Class'],
];

function validateSingleShortcutKey(
  key: string,
  val: unknown,
  allowSpace: boolean,
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof val !== 'string') {
    return { ok: false, error: `Invalid value for "${key}": expected a shortcut key string.` };
  }
  if (allowSpace) {
    if (val === HOLD_SPEED_SPACE_KEY) {
      return { ok: true, value: HOLD_SPEED_SPACE_KEY };
    }
    const lower = val.trim().toLowerCase();
    if (lower === 'space' || lower === 'spacebar') {
      return { ok: true, value: HOLD_SPEED_SPACE_KEY };
    }
  } else if (val === '') {
    return { ok: true, value: '' };
  }

  const trimmed = val.trim();
  if (trimmed.length !== 1 || isReservedPlayerKey(trimmed)) {
    return {
      ok: false,
      error: `Invalid value for "${key}": must be ${allowSpace ? 'Spacebar or ' : ''}a single non-reserved letter or number.`,
    };
  }
  return { ok: true, value: trimmed.toLowerCase() };
}

/**
 * Validates a raw backup text string strictly.
 * Supports both wrapped envelopes ({ app: '...', settings: { ... } }) and flat objects.
 */
export function validateSettingsString(input: string): {
  valid: boolean;
  settings?: Partial<PopupSettings>;
  error?: string;
  count?: number;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter or paste your settings code.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      valid: false,
      error: 'The provided code is not valid JSON. Please check that you copied the complete code.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, error: 'The backup data must be a settings object.' };
  }

  const candidate =
    (parsed as Record<string, unknown>).settings &&
    typeof (parsed as Record<string, unknown>).settings === 'object' &&
    !Array.isArray((parsed as Record<string, unknown>).settings)
      ? ((parsed as Record<string, unknown>).settings as Record<string, unknown>)
      : (parsed as Record<string, unknown>);

  const sanitized: Partial<PopupSettings> = {};
  let count = 0;
  let legacyHideSpeedSeen = false;

  for (const [key, val] of Object.entries(candidate)) {
    // Handle retired v1.1.1.2 hideSpeed key gracefully while keeping Video Speed ON
    if (key === 'hideSpeed') {
      if (typeof val !== 'boolean') {
        return { valid: false, error: 'Invalid value for "hideSpeed": expected true or false.' };
      }
      legacyHideSpeedSeen = true;
      continue;
    }

    if (!(key in DEFAULT_SETTINGS) || EXCLUDED_BACKUP_KEYS.has(key)) {
      continue;
    }

    const typedKey = key as keyof PopupSettings;
    const defaultVal = DEFAULT_SETTINGS[typedKey];

    if (typeof defaultVal === 'boolean') {
      if (typeof val !== 'boolean') {
        return { valid: false, error: `Invalid value for "${key}": expected true or false.` };
      }
      (sanitized as Record<string, unknown>)[key] = val;
      count++;
      continue;
    }

    if (key === 'snapPoints') {
      if (!Array.isArray(val) || val.length !== 4) {
        return {
          valid: false,
          error: 'Invalid value for "snapPoints": expected an array of 4 numbers.',
        };
      }
      const normalized: number[] = [];
      for (let i = 0; i < val.length; i++) {
        const pt = val[i];
        if (typeof pt !== 'number' || !Number.isFinite(pt) || pt < 0.5 || pt > 4.0) {
          return {
            valid: false,
            error: 'Invalid value in "snapPoints": each point must be a number between 0.5 and 4.0.',
          };
        }
        const rounded = Math.round(pt * 10) / 10;
        if (i > 0 && rounded <= normalized[i - 1]) {
          return {
            valid: false,
            error: 'Invalid value in "snapPoints": snap points must be in strictly increasing order.',
          };
        }
        normalized.push(rounded);
      }
      sanitized.snapPoints = normalized;
      count++;
      continue;
    }

    const numRule = NUMBER_RANGES[typedKey];
    if (numRule) {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return {
          valid: false,
          error: `Invalid value for "${key}": expected a number between ${numRule.min} and ${numRule.max}.`,
        };
      }
      if (numRule.integer && !Number.isInteger(val)) {
        return {
          valid: false,
          error: `Invalid value for "${key}": expected a whole number between ${numRule.min} and ${numRule.max}.`,
        };
      }
      if (val < numRule.min || val > numRule.max) {
        return {
          valid: false,
          error: `Value out of range for "${key}": must be between ${numRule.min} and ${numRule.max}.`,
        };
      }
      (sanitized as Record<string, unknown>)[key] = val;
      count++;
      continue;
    }

    if (key === 'preferredQuality') {
      if (typeof val !== 'string' || !VALID_QUALITIES.has(val)) {
        return {
          valid: false,
          error: 'Invalid value for "preferredQuality": expected auto, 720p, 480p, 360p, or 240p.',
        };
      }
      sanitized.preferredQuality = val as PopupSettings['preferredQuality'];
      count++;
      continue;
    }

    if (key === 'finishTimeFormat') {
      if (typeof val !== 'string' || !VALID_FINISH_FORMATS.has(val)) {
        return {
          valid: false,
          error: 'Invalid value for "finishTimeFormat": expected "clock" or "full".',
        };
      }
      sanitized.finishTimeFormat = val as PopupSettings['finishTimeFormat'];
      count++;
      continue;
    }

    if (key === 'themeMode') {
      if (typeof val !== 'string' || !VALID_THEMES.has(val)) {
        return { valid: false, error: 'Invalid value for "themeMode": expected "light" or "dark".' };
      }
      sanitized.themeMode = val as PopupSettings['themeMode'];
      count++;
      continue;
    }

    if (key === 'thinProgressBarColor') {
      if (typeof val !== 'string' || !/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(val.trim())) {
        return {
          valid: false,
          error: 'Invalid value for "thinProgressBarColor": expected a hex color like #3d22d9.',
        };
      }
      sanitized.thinProgressBarColor = sanitizeHexColor(val);
      count++;
      continue;
    }

    if (key === 'holdSpeedKey') {
      const check = validateSingleShortcutKey(key, val, true);
      if (!check.ok) {
        return { valid: false, error: check.error };
      }
      sanitized.holdSpeedKey = check.value;
      count++;
      continue;
    }

    if (
      key === 'keySlideViewer' ||
      key === 'keySpeedUp' ||
      key === 'keySlowDown' ||
      key === 'keyReset' ||
      key === 'keyChat' ||
      key === 'keyTimeline' ||
      key === 'keyNotes' ||
      key === 'keyDoubt' ||
      key === 'keyFullscreen' ||
      key === 'keyExit'
    ) {
      const check = validateSingleShortcutKey(key, val, false);
      if (!check.ok) {
        return { valid: false, error: check.error };
      }
      (sanitized as Record<string, unknown>)[key] = check.value;
      count++;
    }
  }

  if (count === 0) {
    if (legacyHideSpeedSeen) {
      return {
        valid: false,
        error:
          'This backup only contains the retired "hideSpeed" option from v1.1.1.2. No active settings were found to import.',
      };
    }
    return {
      valid: false,
      error: 'No recognized extension settings found in this code.',
    };
  }

  // Reject conflicting shortcuts when applied over defaults
  const effectiveSettings = { ...DEFAULT_SETTINGS, ...sanitized };
  const usedShortcuts = new Map<string, string>();
  for (const [shortcutKey, label] of SHORTCUT_LABELS) {
    const rawKey = effectiveSettings[shortcutKey];
    const normalized = typeof rawKey === 'string' ? rawKey.toLowerCase() : '';
    if (!normalized) continue;
    const existingLabel = usedShortcuts.get(normalized);
    if (existingLabel) {
      const displayKey =
        normalized === HOLD_SPEED_SPACE_KEY ? formatHoldSpeedKey(normalized) : normalized.toUpperCase();
      return {
        valid: false,
        error: `Shortcut conflict: "${displayKey}" is assigned to both ${existingLabel} and ${label}.`,
      };
    }
    usedShortcuts.set(normalized, label);
  }

  return {
    valid: true,
    settings: sanitized,
    count,
  };
}

/**
 * Applies imported settings safely, preserving user install metadata and filling in defaults for any missing keys.
 */
export async function importSettings(sanitizedSettings: Partial<PopupSettings>): Promise<void> {
  const current = await loadSettings();
  const merged: PopupSettings = {
    ...DEFAULT_SETTINGS,
    ...sanitizedSettings,
    installDate: current.installDate,
    reviewPromptStatus: current.reviewPromptStatus,
    reviewPromptNextShowTime: current.reviewPromptNextShowTime,
    hasSeenRefreshPrompt: current.hasSeenRefreshPrompt,
  };

  if (isChromeStorageAvailable) {
    await new Promise<void>((resolve, reject) => {
      chrome.storage.local.set(merged, () => {
        const err = chrome.runtime?.lastError;
        if (err) {
          reject(new Error(err.message || 'Failed to save imported settings to browser storage.'));
          return;
        }
        resolve();
      });
    });
    if (typeof chrome.storage.local.remove === 'function') {
      await new Promise<void>((resolve) => {
        chrome.storage.local.remove('hideSpeed', () => resolve());
      });
    }
  } else {
    memoryStorage = { ...merged };
    notifyMemoryListeners(merged);
  }
}

/**
 * Resets all settings back to factory defaults while preserving install date and review state.
 */
export async function resetSettingsToDefault(): Promise<void> {
  const current = await loadSettings();
  const reset: PopupSettings = {
    ...DEFAULT_SETTINGS,
    installDate: current.installDate,
    reviewPromptStatus: current.reviewPromptStatus,
    reviewPromptNextShowTime: current.reviewPromptNextShowTime,
    hasSeenRefreshPrompt: current.hasSeenRefreshPrompt,
  };

  if (isChromeStorageAvailable) {
    await new Promise<void>((resolve, reject) => {
      chrome.storage.local.set(reset, () => {
        const err = chrome.runtime?.lastError;
        if (err) {
          reject(new Error(err.message || 'Failed to reset settings in browser storage.'));
          return;
        }
        resolve();
      });
    });
    if (typeof chrome.storage.local.remove === 'function') {
      await new Promise<void>((resolve) => {
        chrome.storage.local.remove('hideSpeed', () => resolve());
      });
    }
  } else {
    memoryStorage = { ...reset };
    notifyMemoryListeners(reset);
  }
}
