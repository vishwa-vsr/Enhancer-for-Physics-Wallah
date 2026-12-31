import { state } from '../../state';
import { isAndroid } from '../../../shared/platform';
import { getActiveVideo } from './detector';
import { getOuterPlayerContainer } from '../distractions/elements';
import { showVolumeHud } from '../ui/volume-hud';

const TOUCHPAD_STEP_THRESHOLD = 14;
const TOUCHPAD_RESET_MS = 150;
const MOUSE_WHEEL_MIN_DELTA = 40;

let touchpadAccumulator = 0;
let touchpadTimer: ReturnType<typeof setTimeout> | null = null;
let isTrackpadGestureActive = false;
let isListenerActive = false;

// Excluded selectors: bottom controls, buttons, sliders, speed/quality widgets, input elements
const EXCLUDED_CONTROLS_SELECTOR = [
  '#footer-right-section',
  '#footer-left-section',
  '#progress-control',
  '#progress-placeholder',
  '.player-footer',
  '.vjs-control-bar',
  '.pwc-speed-container',
  '#pwc-speed-control',
  '.pwc-ss-container',
  '#pwc-finish-time-badge',
  'button',
  '[role="button"]',
  '[role="slider"]',
  'input',
  'textarea',
  '[class*="timeline-sidebar" i]',
  '[id*="timeline-sidebar" i]',
  '#pwc-slide-viewer-modal',
  '.pwc-slide-viewer-modal',
].join(', ');

function applyVolumeAdjustment(video: HTMLVideoElement, deltaPercent: number): void {
  // If video is muted, treat current perceived volume as 0 when scrolling up
  const currentVol = video.muted ? 0 : video.volume;
  let newVol = currentVol + deltaPercent;

  // Clamp strictly between 0.0 and 1.0 (0% to 100%)
  newVol = Math.max(0, Math.min(1, Math.round(newVol * 100) / 100));

  if (newVol > 0 && video.muted) {
    video.muted = false;
  }

  video.volume = newVol;

  // Notify video element so standard player bars (VideoJS) sync their bottom slider
  try {
    video.dispatchEvent(new Event('volumechange'));
  } catch {
    /* ignore */
  }

  showVolumeHud(newVol, video.muted || newVol === 0);
}

function handleWheel(event: WheelEvent): void {
  // 1. Guard: feature must be enabled and not on Android (desktop wheel-only control)
  if (!state.extensionEnabled || isAndroid() || !state.volumeScrollEnabled) {
    return;
  }

  // 2. Guard: ignore modified scroll events so browser zoom (Ctrl+wheel) and shortcuts work normally
  if (event.ctrlKey || event.altKey || event.metaKey) {
    return;
  }

  // 3. Locate active video and player container
  const video = getActiveVideo();
  if (!video) return;

  const container = getOuterPlayerContainer() || video.parentElement;
  if (!container) return;

  const target = event.target as HTMLElement | null;
  if (!target) return;

  // 4. Verify event is inside the player container (if outside, let page scroll normally)
  if (!container.contains(target) && target !== video) {
    return;
  }

  // 5. Exclude bottom control bar, buttons, and custom widgets
  if (target.closest && target.closest(EXCLUDED_CONTROLS_SELECTOR)) {
    return;
  }

  if (event.deltaY === 0) {
    return;
  }

  // 6. Intercept wheel event on the main video screen area
  event.preventDefault();
  event.stopPropagation();

  // 7. Differentiate between mouse wheel notches and continuous touchpad swipes.
  // OS DPI scaling and browser zoom turn standard 100/120 wheel notches into values
  // like 80, 66.67, 125, or 150, so we avoid strict modulo checks on 100/120.
  const absDelta = Math.abs(event.deltaY);
  const hasHorizontalComponent = event.deltaX !== 0;
  const isMouseWheel =
    event.deltaMode !== 0 ||
    (!isTrackpadGestureActive && !hasHorizontalComponent && absDelta >= MOUSE_WHEEL_MIN_DELTA);

  if (isMouseWheel) {
    touchpadAccumulator = 0;
    if (touchpadTimer) {
      clearTimeout(touchpadTimer);
      touchpadTimer = null;
    }
    // Physical mouse wheel: rolling forward/up is negative deltaY, which increases volume
    const direction = event.deltaY < 0 ? 1 : -1;
    const mouseStep = (state.volumeScrollMouseStep ?? 5) / 100;
    applyVolumeAdjustment(video, direction * mouseStep);
  } else {
    // Touchpad swipe: two-finger upward gesture sends positive deltaY on Windows natural scroll
    isTrackpadGestureActive = true;
    if (touchpadAccumulator !== 0 && Math.sign(event.deltaY) !== Math.sign(touchpadAccumulator)) {
      touchpadAccumulator = 0;
    }
    touchpadAccumulator += event.deltaY;

    if (touchpadTimer) {
      clearTimeout(touchpadTimer);
    }
    touchpadTimer = setTimeout(() => {
      touchpadAccumulator = 0;
      isTrackpadGestureActive = false;
      touchpadTimer = null;
    }, TOUCHPAD_RESET_MS);

    if (Math.abs(touchpadAccumulator) >= TOUCHPAD_STEP_THRESHOLD) {
      const steps = Math.trunc(touchpadAccumulator / TOUCHPAD_STEP_THRESHOLD);
      touchpadAccumulator -= steps * TOUCHPAD_STEP_THRESHOLD;
      // Positive steps (swiping up) increases volume
      const trackpadStep = (state.volumeScrollTrackpadStep ?? 2) / 100;
      const deltaPercent = steps * trackpadStep;
      applyVolumeAdjustment(video, deltaPercent);
    }
  }
}

export function initVolumeScroll(): void {
  if (isListenerActive) return;
  window.addEventListener('wheel', handleWheel, { passive: false, capture: true });
  isListenerActive = true;
}
