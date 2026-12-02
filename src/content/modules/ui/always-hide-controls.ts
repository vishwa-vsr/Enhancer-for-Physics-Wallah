import { state } from '../../state';
import { getActiveVideo } from '../video/detector';
import { getOuterPlayerContainer } from '../distractions/elements';
import { syncAutoHide } from './autohide';
import { showPlayerBanner } from './player-banner';

export const ALWAYS_HIDE_CONTROLS_CLASS = 'pwc-always-hide-controls';
const ALWAYS_HIDE_BANNER_KEY = 'always-hide-controls';

let lastAppliedKey: string | null = null;
let initialLoadNoticeShown = false;

function formatHideControlsHint(): string {
  const key = state.enableKeyHideControls ? state.keyHideControls.trim().toUpperCase() : '';
  return key ? `Controls hidden (press ${key} to show)` : 'Controls hidden';
}

// Resolve the active PW video player container; returns null on PW homepage and non-video pages.
export function getAlwaysHideTarget(): HTMLElement | null {
  if (typeof document === 'undefined') return null;

  const video = getActiveVideo();
  const outer = getOuterPlayerContainer();
  const candidate =
    outer && outer !== document.body && outer !== document.documentElement ? outer : null;

  let target: HTMLElement | null = null;
  if (
    candidate &&
    (candidate.id === 'video-player-container' ||
      candidate.classList.contains('video-player-app') ||
      Boolean(
        candidate.querySelector(
          '#video-player-container, #interactive-layer-wrapper, .video-js, .video-player-app, #player-footer-controls, .player-footer, .vjs-control-bar',
        ),
      ))
  ) {
    target = candidate;
  } else if (video) {
    target = video.closest<HTMLElement>('#video-player-container, .video-player-app, .video-js');
  }

  if (!target || target === document.body || target === document.documentElement) {
    return null;
  }

  const hasVideo = Boolean(video || target.querySelector('video'));
  if (!hasVideo) {
    return null;
  }

  return target;
}

export function syncAlwaysHideControls(options?: { showToast?: boolean }): void {
  if (typeof document === 'undefined') return;

  const target = getAlwaysHideTarget();
  const shouldHide = Boolean(state.extensionEnabled && state.alwaysHideControls && target);

  document.querySelectorAll(`.${ALWAYS_HIDE_CONTROLS_CLASS}`).forEach((el) => {
    if (!shouldHide || el !== target) {
      el.classList.remove(ALWAYS_HIDE_CONTROLS_CLASS);
    }
  });

  if (shouldHide && target) {
    target.classList.add(ALWAYS_HIDE_CONTROLS_CLASS);
  }

  const stateKey = target ? `${shouldHide ? 'hide' : 'show'}` : 'no-player';
  const changed = lastAppliedKey !== stateKey;
  const wasActiveOnPlayer = lastAppliedKey !== null && lastAppliedKey !== 'no-player';
  lastAppliedKey = stateKey;

  syncAutoHide();

  if (!target) {
    return;
  }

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

  if (shouldHide && ((wasActiveOnPlayer && changed) || !initialLoadNoticeShown)) {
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
