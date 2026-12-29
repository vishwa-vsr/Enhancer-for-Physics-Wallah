export type TimeDisplayMode =
  | 'none'
  | 'default'
  | 'default-simple'
  | 'default-detailed'
  | 'simple'
  | 'detailed';

export const DEFAULT_TIME_DISPLAY_MODE: TimeDisplayMode = 'default-simple';

export const TIME_DISPLAY_MODES: readonly TimeDisplayMode[] = [
  'none',
  'default',
  'default-simple',
  'default-detailed',
  'simple',
  'detailed',
];

export const TIME_DISPLAY_CYCLE_ORDER: readonly TimeDisplayMode[] = [
  'default',
  'default-simple',
  'default-detailed',
  'simple',
  'detailed',
];

export const LEGACY_TIME_DISPLAY_KEYS = [
  'hideTimeText',
  'lectureTimeEnabled',
  'showFinishTime',
  'finishTimeFormat',
  'showLiveCatchUp',
] as const;

export const TIME_DISPLAY_OPTIONS: Array<{ value: TimeDisplayMode; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'default', label: 'Default' },
  { value: 'default-simple', label: 'Default + Simple' },
  { value: 'default-detailed', label: 'Default + Detailed' },
  { value: 'simple', label: 'Simple' },
  { value: 'detailed', label: 'Detailed' },
];

const TIME_DISPLAY_MODE_SET = new Set<string>(TIME_DISPLAY_MODES);

export function isTimeDisplayMode(value: unknown): value is TimeDisplayMode {
  return typeof value === 'string' && TIME_DISPLAY_MODE_SET.has(value);
}

export function sanitizeTimeDisplayMode(
  value: unknown,
  fallback: TimeDisplayMode = DEFAULT_TIME_DISPLAY_MODE,
): TimeDisplayMode {
  return isTimeDisplayMode(value) ? value : fallback;
}

export function getNextTimeDisplayMode(current: TimeDisplayMode): TimeDisplayMode {
  const index = TIME_DISPLAY_CYCLE_ORDER.indexOf(current);
  if (index === -1) {
    return TIME_DISPLAY_CYCLE_ORDER[0];
  }
  return TIME_DISPLAY_CYCLE_ORDER[(index + 1) % TIME_DISPLAY_CYCLE_ORDER.length];
}

export function shouldHideNativeTime(mode: TimeDisplayMode): boolean {
  return mode === 'none' || mode === 'simple' || mode === 'detailed';
}

export function shouldShowFinishTime(mode: TimeDisplayMode): boolean {
  return (
    mode === 'default-simple' ||
    mode === 'default-detailed' ||
    mode === 'simple' ||
    mode === 'detailed'
  );
}

export function isDetailedFinishTime(mode: TimeDisplayMode): boolean {
  return mode === 'default-detailed' || mode === 'detailed';
}

export function migrateLegacyTimeDisplay(raw: Record<string, unknown>): TimeDisplayMode | undefined {
  if (isTimeDisplayMode(raw.timeDisplayMode)) {
    return raw.timeDisplayMode;
  }

  const hasLegacyKey = LEGACY_TIME_DISPLAY_KEYS.some(
    (key) => Object.prototype.hasOwnProperty.call(raw, key) && raw[key] !== undefined,
  );
  if (!hasLegacyKey) {
    return undefined;
  }

  const hideTime = raw.hideTimeText === true;
  const finishOn = raw.lectureTimeEnabled !== false && raw.showFinishTime !== false;
  const detailed = raw.finishTimeFormat === 'full';

  if (hideTime && !finishOn) return 'none';
  if (hideTime && finishOn) return detailed ? 'detailed' : 'simple';
  if (!hideTime && !finishOn) return 'default';
  return detailed ? 'default-detailed' : 'default-simple';
}
