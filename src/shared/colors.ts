import { clamp } from './utils';

/**
 * Palette of 24 vibrant, modern colors for Subjects and Study Labels.
 */
export const PRESET_COLORS = [
  '#6366f1', // Indigo
  '#3b82f6', // Blue
  '#0ea5e9', // Sky Blue
  '#06b6d4', // Cyan
  '#14b8a6', // Teal
  '#10b981', // Emerald
  '#22c55e', // Green
  '#84cc16', // Lime
  '#eab308', // Yellow
  '#f59e0b', // Amber
  '#f97316', // Orange
  '#ea580c', // Deep Orange
  '#ef4444', // Red
  '#f43f5e', // Rose
  '#ec4899', // Pink
  '#d946ef', // Fuchsia
  '#a855f7', // Purple
  '#8b5cf6', // Violet
  '#7c3aed', // Electric Violet
  '#2563eb', // Cobalt Blue
  '#be185d', // Berry Pink
  '#a16207', // Bronze
  '#64748b', // Slate Gray
  '#334155', // Deep Navy
];

export const THIN_BAR_DEFAULT_HEIGHT = 3;
export const THIN_BAR_MIN_HEIGHT = 1;
export const THIN_BAR_MAX_HEIGHT = 8;
export const THIN_BAR_DEFAULT_COLOR = '#3d22d9';

export const THIN_BAR_COLOR_PRESETS = [
  '#3d22d9', // PW Deep Purple (Default)
  '#6c63ff', // Extension Indigo
  '#ffffff', // Clean White
  '#ef4444', // Red
  '#3b82f6', // Blue
  '#10b981', // Emerald
  '#eab308', // Amber
  '#f97316', // Orange
];

/** Normalizes a 3- or 6-digit hex color string, returning `fallback` when invalid. */
export function sanitizeHexColor(raw: unknown, fallback = THIN_BAR_DEFAULT_COLOR): string {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const expanded = clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toLowerCase();
    return `#${expanded}`;
  }
  return fallback;
}

/** Clamps and rounds thin progress bar thickness to the supported pixel range. */
export function sanitizeThinBarHeight(raw: unknown, fallback = THIN_BAR_DEFAULT_HEIGHT): number {
  if (
    raw === null ||
    raw === undefined ||
    typeof raw === 'boolean' ||
    typeof raw === 'object' ||
    (typeof raw === 'string' && raw.trim() === '')
  ) {
    return fallback;
  }
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? clamp(n, THIN_BAR_MIN_HEIGHT, THIN_BAR_MAX_HEIGHT) : fallback;
}
