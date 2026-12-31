import { PopupSettings, DEFAULT_SETTINGS } from './types';
import type { Subject, Chapter, Task, TagItem, StudyPlannerData } from '../dashboard/types';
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
import {
  LEGACY_TIME_DISPLAY_KEYS,
  TIME_DISPLAY_MODES,
  isTimeDisplayMode,
  migrateLegacyTimeDisplay,
  type TimeDisplayMode,
} from './time-display';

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

const STUDY_PLANNER_STORAGE_KEY = 'pw_study_planner_data';

export interface ExportOptions {
  includePopupSettings?: boolean;
  includeChapters?: boolean;
  includeTasks?: boolean;
  includeLabels?: boolean;
}

export interface ExportedSettingsPayload {
  app: string;
  version: string;
  exportedAt: string;
  settings?: Partial<PopupSettings>;
  subjects?: Subject[];
  chapters?: Chapter[];
  tasks?: Task[];
  tags?: TagItem[];
}

export interface BackupValidationResult {
  valid: boolean;
  settings?: Partial<PopupSettings>;
  subjects?: Subject[];
  chapters?: Chapter[];
  tasks?: Task[];
  tags?: TagItem[];
  error?: string;
  count?: number;
  summary?: {
    hasSettings: boolean;
    settingsCount: number;
    subjectsCount: number;
    chaptersCount: number;
    tasksCount: number;
    labelsCount: number;
  };
}

const LEGACY_KEYS = [...LEGACY_TIME_DISPLAY_KEYS];
const LEGACY_TIME_DISPLAY_KEY_SET = new Set<string>(LEGACY_TIME_DISPLAY_KEYS);

function stripLegacyTimeDisplayKeys(target: Record<string, unknown>): void {
  for (const key of LEGACY_TIME_DISPLAY_KEYS) {
    delete target[key];
  }
}

function normalizeLoadedTimeDisplay(raw: Record<string, unknown>): {
  clean: Record<string, unknown>;
  migrated?: { timeDisplayMode: TimeDisplayMode; timeDisplayEnabled?: true };
} {
  const clean: Record<string, unknown> = { ...raw };
  stripLegacyTimeDisplayKeys(clean);

  if (isTimeDisplayMode(raw.timeDisplayMode)) {
    return { clean };
  }

  const migratedMode = migrateLegacyTimeDisplay(raw);
  if (migratedMode === undefined) {
    delete clean.timeDisplayMode;
    return { clean };
  }

  const migrated: { timeDisplayMode: TimeDisplayMode; timeDisplayEnabled?: true } = {
    timeDisplayMode: migratedMode,
  };
  clean.timeDisplayMode = migratedMode;
  if (typeof raw.timeDisplayEnabled !== 'boolean') {
    clean.timeDisplayEnabled = true;
    migrated.timeDisplayEnabled = true;
  }
  return { clean, migrated };
}

export function loadSettings(): Promise<PopupSettings> {
  return new Promise((resolve) => {
    if (isChromeStorageAvailable) {
      const keysToRead = [...Object.keys(DEFAULT_SETTINGS), ...LEGACY_KEYS];
      chrome.storage.local.get(keysToRead, (result) => {
        const { clean, migrated } = normalizeLoadedTimeDisplay(
          (result || {}) as Record<string, unknown>,
        );
        if (migrated) {
          chrome.storage.local.set(migrated, () => {
            const err = chrome.runtime?.lastError;
            if (err) {
              console.warn('[PW Control] Failed to migrate timeDisplayMode:', err.message);
            }
          });
          if (typeof chrome.storage.local.remove === 'function') {
            chrome.storage.local.remove(LEGACY_KEYS, () => {
              // Best-effort cleanup of retired legacy keys
            });
          }
        }
        resolve({ ...DEFAULT_SETTINGS, ...clean } as PopupSettings);
      });
    } else {
      const { clean, migrated } = normalizeLoadedTimeDisplay(
        { ...memoryStorage } as Record<string, unknown>,
      );
      if (migrated) {
        const memRecord = memoryStorage as Record<string, unknown>;
        Object.assign(memRecord, migrated);
        stripLegacyTimeDisplayKeys(memRecord);
      }
      resolve({ ...DEFAULT_SETTINGS, ...clean } as PopupSettings);
    }
  });
}

export function saveSetting<K extends keyof PopupSettings>(key: K, value: PopupSettings[K]): void {
  if (isChromeStorageAvailable) {
    chrome.storage.local.set({ [key]: value }, () => {
      const err = chrome.runtime?.lastError;
      if (err) {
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

async function loadStudyPlannerDataRaw(): Promise<StudyPlannerData> {
  const empty: StudyPlannerData = { subjects: [], chapters: [], tasks: [], tags: [] };
  if (isChromeStorageAvailable) {
    return new Promise((resolve) => {
      chrome.storage.local.get(STUDY_PLANNER_STORAGE_KEY, (res) => {
        const data = res[STUDY_PLANNER_STORAGE_KEY] as StudyPlannerData | undefined;
        resolve(data ? { ...empty, ...data } : empty);
      });
    });
  }
  try {
    const raw = localStorage.getItem(STUDY_PLANNER_STORAGE_KEY);
    if (raw) {
      return { ...empty, ...(JSON.parse(raw) as StudyPlannerData) };
    }
  } catch {
    // ignore
  }
  return empty;
}

async function saveStudyPlannerDataRaw(data: StudyPlannerData): Promise<void> {
  if (isChromeStorageAvailable) {
    await new Promise<void>((resolve, reject) => {
      chrome.storage.local.set({ [STUDY_PLANNER_STORAGE_KEY]: data }, () => {
        const err = chrome.runtime?.lastError;
        if (err) {
          reject(new Error(err.message || 'Failed to save study planner data.'));
          return;
        }
        resolve();
      });
    });
  } else {
    localStorage.setItem(STUDY_PLANNER_STORAGE_KEY, JSON.stringify(data));
  }
}

/**
 * Creates a clean export payload of selected extension settings and/or study planner data.
 * Excludes local runtime metadata like install dates and review prompts.
 */
export async function exportSettings(options?: ExportOptions): Promise<ExportedSettingsPayload> {
  const opts: ExportOptions = options ?? { includePopupSettings: true };

  const manifestVersion =
    typeof chrome !== 'undefined' && typeof chrome.runtime?.getManifest === 'function'
      ? chrome.runtime.getManifest().version
      : undefined;

  const payload: ExportedSettingsPayload = {
    app: 'Enhancer for Physics Wallah',
    version: manifestVersion || '1.2.0.0',
    exportedAt: new Date().toISOString(),
  };

  if (opts.includePopupSettings) {
    const current = await loadSettings();
    const filtered: Partial<PopupSettings> = {};
    for (const [key, val] of Object.entries(current)) {
      if (!EXCLUDED_BACKUP_KEYS.has(key) && key in DEFAULT_SETTINGS) {
        (filtered as Record<string, unknown>)[key] = val;
      }
    }
    payload.settings = filtered;
  }

  if (opts.includeChapters || opts.includeTasks || opts.includeLabels) {
    const planner = await loadStudyPlannerDataRaw();
    if (opts.includeChapters) {
      payload.subjects = planner.subjects || [];
      payload.chapters = planner.chapters || [];
    }
    if (opts.includeTasks) {
      payload.tasks = planner.tasks || [];
    }
    if (opts.includeLabels) {
      payload.tags = planner.tags || [];
    }
  }

  return payload;
}

const VALID_QUALITIES = new Set(['auto', '720p', '480p', '360p', '240p']);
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
  let legacyTimeDisplaySeen = false;
  const legacyTimeDisplay: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(candidate)) {
    // Handle retired v1.1.1.2 hideSpeed key gracefully while keeping Video Speed ON
    if (key === 'hideSpeed') {
      if (typeof val !== 'boolean') {
        return { valid: false, error: 'Invalid value for "hideSpeed": expected true or false.' };
      }
      legacyHideSpeedSeen = true;
      continue;
    }

    // Handle retired time-display keys by validating them and migrating into timeDisplayMode
    if (LEGACY_TIME_DISPLAY_KEY_SET.has(key)) {
      if (key === 'finishTimeFormat') {
        if (val !== 'clock' && val !== 'full') {
          return {
            valid: false,
            error: 'Invalid value for "finishTimeFormat": expected "clock" or "full".',
          };
        }
      } else if (typeof val !== 'boolean') {
        return { valid: false, error: `Invalid value for "${key}": expected true or false.` };
      }
      legacyTimeDisplay[key] = val;
      legacyTimeDisplaySeen = true;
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

    if (key === 'timeDisplayMode') {
      if (!isTimeDisplayMode(val)) {
        return {
          valid: false,
          error: `Invalid value for "timeDisplayMode": expected one of ${TIME_DISPLAY_MODES.join(', ')}.`,
        };
      }
      sanitized.timeDisplayMode = val;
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

  if (sanitized.timeDisplayMode === undefined && legacyTimeDisplaySeen) {
    const migrated = migrateLegacyTimeDisplay(legacyTimeDisplay);
    if (migrated !== undefined) {
      sanitized.timeDisplayMode = migrated;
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
        chrome.storage.local.remove(['hideSpeed', ...LEGACY_KEYS], () => resolve());
      });
    }
  } else {
    memoryStorage = { ...merged };
    notifyMemoryListeners(merged);
  }
}

/**
 * Validates a full backup string that may contain Pop-up Settings, Subjects/Chapters, Tasks, and/or Study Labels.
 */
export function validateBackupString(raw: string): BackupValidationResult {
  if (!raw || !raw.trim()) {
    return { valid: false, error: 'Please paste your backup code or upload a file.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      valid: false,
      error: 'Invalid format. Please paste the exact backup code you exported.',
    };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { valid: false, error: 'Backup data must be a valid JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.app && obj.app !== 'Enhancer for Physics Wallah') {
    return {
      valid: false,
      error: 'This backup belongs to a different application and cannot be imported.',
    };
  }

  let sanitizedSettings: Partial<PopupSettings> | undefined;
  let settingsCount = 0;

  if (obj.settings !== undefined) {
    const settingsRes = validateSettingsString(JSON.stringify({ app: obj.app, settings: obj.settings }));
    if (!settingsRes.valid) {
      return { valid: false, error: settingsRes.error };
    }
    sanitizedSettings = settingsRes.settings;
    settingsCount = settingsRes.count ?? 0;
  }

  const subjects = Array.isArray(obj.subjects)
    ? (obj.subjects as Subject[]).filter((s) => s && typeof s === 'object' && typeof s.id === 'string' && typeof s.name === 'string')
    : undefined;
  const chapters = Array.isArray(obj.chapters)
    ? (obj.chapters as Chapter[]).filter((c) => c && typeof c === 'object' && typeof c.id === 'string' && typeof c.name === 'string')
    : undefined;
  const tasks = Array.isArray(obj.tasks)
    ? (obj.tasks as Task[]).filter((t) => t && typeof t === 'object' && typeof t.id === 'string' && typeof t.title === 'string')
    : undefined;
  const tags = Array.isArray(obj.tags)
    ? (obj.tags as TagItem[]).filter((tag) => tag && typeof tag === 'object' && typeof tag.name === 'string')
    : undefined;

  const hasPlannerData =
    subjects !== undefined || chapters !== undefined || tasks !== undefined || tags !== undefined;

  if (!sanitizedSettings && !hasPlannerData) {
    return {
      valid: false,
      error: 'No recognized settings, chapters, tasks, or study labels found in this backup.',
    };
  }

  const totalCount =
    settingsCount +
    (subjects?.length ?? 0) +
    (chapters?.length ?? 0) +
    (tasks?.length ?? 0) +
    (tags?.length ?? 0);

  return {
    valid: true,
    settings: sanitizedSettings,
    subjects,
    chapters,
    tasks,
    tags,
    count: totalCount,
    summary: {
      hasSettings: Boolean(sanitizedSettings),
      settingsCount,
      subjectsCount: subjects?.length ?? 0,
      chaptersCount: chapters?.length ?? 0,
      tasksCount: tasks?.length ?? 0,
      labelsCount: tags?.length ?? 0,
    },
  };
}

/**
 * Applies a validated backup, supporting either 'replace' or 'merge' (skipping duplicates) for study planner data.
 */
export async function importBackup(
  data: BackupValidationResult,
  mode: 'replace' | 'merge',
): Promise<void> {
  if (data.settings) {
    await importSettings(data.settings);
  }

  const hasPlannerData =
    data.subjects !== undefined ||
    data.chapters !== undefined ||
    data.tasks !== undefined ||
    data.tags !== undefined;

  if (!hasPlannerData) return;

  const current = await loadStudyPlannerDataRaw();
  const next: StudyPlannerData = { ...current };

  if (mode === 'replace') {
    if (data.subjects !== undefined) next.subjects = data.subjects;
    if (data.chapters !== undefined) next.chapters = data.chapters;
    if (data.tasks !== undefined) next.tasks = data.tasks;
    if (data.tags !== undefined) next.tags = data.tags;
  } else {
    const subjectIdMap = new Map<string, string>();
    const chapterIdMap = new Map<string, string>();

    if (data.subjects) {
      const existingById = new Map(current.subjects.map((s) => [s.id, s]));
      const existingByName = new Map(current.subjects.map((s) => [s.name.trim().toLowerCase(), s]));
      const added: Subject[] = [];
      for (const s of data.subjects) {
        const match = existingById.get(s.id) ?? existingByName.get(s.name.trim().toLowerCase());
        if (match) {
          subjectIdMap.set(s.id, match.id);
        } else {
          added.push(s);
        }
      }
      next.subjects = [...current.subjects, ...added];
    }

    if (data.chapters) {
      const existingById = new Map(current.chapters.map((c) => [c.id, c]));
      const existingByKey = new Map(
        current.chapters.map((c) => [`${c.subjectId}::${c.name.trim().toLowerCase()}`, c]),
      );
      const added: Chapter[] = [];
      for (const c of data.chapters) {
        const mappedSubjectId = subjectIdMap.get(c.subjectId) ?? c.subjectId;
        const match =
          existingById.get(c.id) ??
          existingByKey.get(`${mappedSubjectId}::${c.name.trim().toLowerCase()}`);
        if (match) {
          chapterIdMap.set(c.id, match.id);
        } else {
          added.push(
            mappedSubjectId === c.subjectId ? c : { ...c, subjectId: mappedSubjectId },
          );
        }
      }
      next.chapters = [...current.chapters, ...added];
    }

    if (data.tasks) {
      const existingIds = new Set(current.tasks.map((t) => t.id));
      const existingKeys = new Set(
        current.tasks.map((t) => `${t.chapterId}::${t.title.trim().toLowerCase()}`),
      );
      const added: Task[] = [];
      for (const t of data.tasks) {
        const mappedSubjectId = subjectIdMap.get(t.subjectId) ?? t.subjectId;
        const mappedChapterId = chapterIdMap.get(t.chapterId) ?? t.chapterId;
        const key = `${mappedChapterId}::${t.title.trim().toLowerCase()}`;
        if (!existingIds.has(t.id) && !existingKeys.has(key)) {
          added.push({ ...t, subjectId: mappedSubjectId, chapterId: mappedChapterId });
        }
      }
      next.tasks = [...current.tasks, ...added];
    }

    if (data.tags) {
      const existingTags = current.tags || [];
      const existingNames = new Set(existingTags.map((tag) => tag.name.trim().toLowerCase()));
      const added = data.tags.filter(
        (tag) => !existingNames.has(tag.name.trim().toLowerCase()),
      );
      next.tags = [...existingTags, ...added];
    }
  }

  await saveStudyPlannerDataRaw(next);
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
        chrome.storage.local.remove(['hideSpeed', ...LEGACY_KEYS], () => resolve());
      });
    }
  } else {
    memoryStorage = { ...reset };
    notifyMemoryListeners(reset);
  }
}
