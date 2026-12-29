import { computeDarkOverlayAlphas } from '../../../shared/overlay';
import { state } from '../../state';

export const REMOVE_DARK_OVERLAY_CLASS = 'pwc-remove-dark-overlay';
export const DARK_OVERLAY_MAIN_ALPHA_VAR = '--pwc-overlay-alpha-main';
export const DARK_OVERLAY_VJS_ALPHA_VAR = '--pwc-overlay-alpha-vjs';

/**
 * Syncs the dark-overlay class and alpha CSS variables on document.documentElement.
 */
export function syncDarkOverlay(): boolean {
  const enabled = Boolean(state.extensionEnabled) && Boolean(state.removeDarkOverlay);
  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    root.classList.toggle(REMOVE_DARK_OVERLAY_CLASS, enabled);
    if (enabled) {
      const { main, vjs } = computeDarkOverlayAlphas(state.darkOverlayOpacity);
      root.style.setProperty(DARK_OVERLAY_MAIN_ALPHA_VAR, String(main));
      root.style.setProperty(DARK_OVERLAY_VJS_ALPHA_VAR, String(vjs));
    } else {
      root.style.removeProperty(DARK_OVERLAY_MAIN_ALPHA_VAR);
      root.style.removeProperty(DARK_OVERLAY_VJS_ALPHA_VAR);
    }
  }
  return enabled;
}
