import { state } from '../../state';
import { getActiveVideo } from '../video/detector';
import { getOuterPlayerContainer } from '../distractions/elements';
import { syncAutoHide } from './autohide';
import { showPlayerBanner } from './player-banner';

export const ALWAYS_HIDE_CONTROLS_CLASS = 'pwc-always-hide-controls';
const ALWAYS_HIDE_BANNER_KEY = 'always-hide-controls';

let lastAppliedAlwaysHide: boolean | null = null;
let initialLoadNoticeShown = false;

function formatHideControlsHint(): string {
  const key = state.enableKeyHideControls ? state.keyHideControls.trim().toUpperCase() : '';
  return key ? `Controls hidden (press ${key} to show)` : 'Controls hidden';
}

export function syncAlwaysHideControls(options?: { showToast?: boolean }): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (!root) return;

  const shouldHide = Boolean(state.extensionEnabled && state.alwaysHideControls);
  const changed = lastAppliedAlwaysHide !== shouldHide;
  const wasInitialized = lastAppliedAlwaysHide !== null;
  lastAppliedAlwaysHide = shouldHide;

  root.classList.toggle(ALWAYS_HIDE_CONTROLS_CLASS, shouldHide);
  syncAutoHide();

  if (options?.showToast && state.extensionEnabled) {
    showPlayerBanner({
      key: ALWAYS_HIDE_BANNER_KEY,
      icon: 'none',
      text: shouldHide ? formatHideControlsHint() : 'Controls visible',
      durationMs: shouldHide ? 2600 : 1500,
      allowPageFallback: true,
    });
    initialLoadNoticeShown = true;
    return;
  }

  if (shouldHide && ((wasInitialized && changed) || !initialLoadNoticeShown)) {
    const hasPlayer = Boolean(
      getActiveVideo() || getOuterPlayerContainer() || document.fullscreenElement,
    );
    if (hasPlayer) {
      initialLoadNoticeShown = true;
      showPlayerBanner({
        key: ALWAYS_HIDE_BANNER_KEY,
        icon: 'none',
        text: formatHideControlsHint(),
        durationMs: 2600,
        allowPageFallback: true,
      });
    }
  }
}
