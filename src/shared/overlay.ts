import { clamp } from './utils';

export const DARK_OVERLAY_DEFAULT_OPACITY = 30;
export const DARK_OVERLAY_MIN_OPACITY = 0;
export const DARK_OVERLAY_MAX_OPACITY = 100;
export const DARK_OVERLAY_STEP = 10;

const DARK_OVERLAY_MAIN_BASE_ALPHA = 0.7;
const DARK_OVERLAY_VJS_BASE_ALPHA = 0.4;

/** Clamps and rounds dark overlay opacity to the supported 0-100% range. */
export function sanitizeDarkOverlayOpacity(raw: unknown): number {
  if (
    raw === null ||
    raw === undefined ||
    (typeof raw !== 'number' && typeof raw !== 'string') ||
    (typeof raw === 'string' && raw.trim() === '')
  ) {
    return DARK_OVERLAY_DEFAULT_OPACITY;
  }
  const n = Math.round(Number(raw));
  return Number.isFinite(n)
    ? clamp(n, DARK_OVERLAY_MIN_OPACITY, DARK_OVERLAY_MAX_OPACITY)
    : DARK_OVERLAY_DEFAULT_OPACITY;
}

/** Scales main player (0.7) and legacy Video.js (0.4) fade alphas by the sanitized opacity percent. */
export function computeDarkOverlayAlphas(opacityPercent: number): { main: number; vjs: number } {
  const ratio = sanitizeDarkOverlayOpacity(opacityPercent) / 100;
  return {
    main: Math.round(DARK_OVERLAY_MAIN_BASE_ALPHA * ratio * 1000) / 1000,
    vjs: Math.round(DARK_OVERLAY_VJS_BASE_ALPHA * ratio * 1000) / 1000,
  };
}
