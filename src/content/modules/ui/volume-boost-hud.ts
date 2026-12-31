import {
  VOLUME_BOOSTER_DEFAULT,
  VOLUME_BOOSTER_MAX,
  VOLUME_BOOSTER_MIN,
  VOLUME_BOOSTER_STEP,
  sanitizeVolumeBoosterLevel,
} from '../../../shared/audio';
import { safeSetSettings, state } from '../../state';
import { isAndroid } from '../../../shared/platform';
import { ensureAudioPipelineIfNeeded, getCachedAudioGraph } from '../audio/audio-graph';
import { syncVolumeBooster } from '../audio/volume-booster';
import { getOuterPlayerContainer } from '../distractions/elements';
import { getActiveVideo } from '../video/detector';

export const VOLUME_BOOST_CONTROL_ID = 'pwc-vb-control';
export const VOLUME_BOOST_HOST_CLASS = 'pwc-volume-boost-active';
export const VOLUME_BOOST_DRAGGING_CLASS = 'pwc-vb-dragging';
export const VOLUME_BOOST_EXPANDED_CLASS = 'pwc-vb-expanded';
const VOLUME_BOOST_SLIDER_MAX = 1000;
const VOLUME_BOOST_MIDPOINT = 500;
const VOLUME_BOOST_STEPS = (VOLUME_BOOSTER_MAX - VOLUME_BOOSTER_MIN) / VOLUME_BOOSTER_STEP;

let boundVideo: HTMLVideoElement | null = null;
let boundHost: HTMLElement | null = null;
let isDragging = false;
let activeDragCleanup: (() => void) | null = null;

function isTouchOrAndroid(): boolean {
  if (isAndroid()) return true;
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: none) and (pointer: coarse)').matches
  );
}

function handleHostClick(e: Event): void {
  if (!isTouchOrAndroid()) return;
  const target = e.target;
  if (target instanceof Element && target.closest(`#${VOLUME_BOOST_CONTROL_ID}`)) {
    return;
  }
  if (isDragging) return;
  e.preventDefault();
  e.stopPropagation();
  boundHost?.classList.toggle(VOLUME_BOOST_EXPANDED_CLASS);
}

function handleDocumentOutsideTap(e: Event): void {
  if (!isTouchOrAndroid() || isDragging || !boundHost) return;
  if (!boundHost.classList.contains(VOLUME_BOOST_EXPANDED_CLASS)) return;
  const target = e.target;
  if (target instanceof Node && boundHost.contains(target)) return;
  boundHost.classList.remove(VOLUME_BOOST_EXPANDED_CLASS);
}

function bindHostListener(host: HTMLElement | null): void {
  if (boundHost === host) return;
  if (boundHost) {
    boundHost.removeEventListener('click', handleHostClick, true);
  }
  const hadHost = boundHost !== null;
  boundHost = host;
  if (boundHost) {
    boundHost.addEventListener('click', handleHostClick, true);
    if (!hadHost) {
      document.addEventListener('pointerdown', handleDocumentOutsideTap, {
        capture: true,
        passive: true,
      });
    }
  } else if (hadHost) {
    document.removeEventListener('pointerdown', handleDocumentOutsideTap, true);
  }
}

export function syncVolumeBoostPlatformState(): void {
  if (!isTouchOrAndroid()) {
    document
      .querySelectorAll<HTMLElement>(`.${VOLUME_BOOST_EXPANDED_CLASS}`)
      .forEach((el) => el.classList.remove(VOLUME_BOOST_EXPANDED_CLASS));
  }
}

export function findVolumeHost(): HTMLElement | null {
  const outer = getOuterPlayerContainer();
  if (outer) {
    const scoped = outer.querySelector<HTMLElement>('#volume-btn-icon');
    if (scoped && scoped.isConnected) return scoped;
  }
  const direct = document.getElementById('volume-btn-icon');
  return direct && direct.isConnected ? direct : null;
}

export function volumeBoostToSliderValue(
  volume: number,
  boostLevel: number,
  muted: boolean,
): number {
  if (muted || volume <= 0) return 0;
  const clampedVol = Math.max(0, Math.min(1, volume));
  const sanitizedBoost = sanitizeVolumeBoosterLevel(boostLevel, VOLUME_BOOSTER_DEFAULT);
  if (clampedVol >= 0.995 && sanitizedBoost > VOLUME_BOOSTER_MIN) {
    const ratio = (sanitizedBoost - VOLUME_BOOSTER_MIN) / (VOLUME_BOOSTER_MAX - VOLUME_BOOSTER_MIN);
    return Math.round(VOLUME_BOOST_MIDPOINT + ratio * VOLUME_BOOST_MIDPOINT);
  }
  return Math.round(clampedVol * VOLUME_BOOST_MIDPOINT);
}

export function sliderValueToVolumeAndBoost(
  rawSliderVal: number,
  allowBoost: boolean,
): { volume: number; boostLevel: number } {
  const maxVal = allowBoost ? VOLUME_BOOST_SLIDER_MAX : VOLUME_BOOST_MIDPOINT;
  const p = Math.max(0, Math.min(maxVal, Number.isFinite(rawSliderVal) ? rawSliderVal : 0));
  if (p <= VOLUME_BOOST_MIDPOINT) {
    const volPercent = Math.round(p / (VOLUME_BOOST_MIDPOINT / 100));
    return {
      volume: volPercent / 100,
      boostLevel: VOLUME_BOOSTER_MIN,
    };
  }
  const frac = (p - VOLUME_BOOST_MIDPOINT) / VOLUME_BOOST_MIDPOINT;
  const boostSteps = Math.round(frac * VOLUME_BOOST_STEPS);
  return {
    volume: 1,
    boostLevel: VOLUME_BOOSTER_MIN + boostSteps * VOLUME_BOOSTER_STEP,
  };
}

export function stepVolumeAndBoost(
  currentVolume: number,
  currentBoost: number,
  muted: boolean,
  direction: 1 | -1,
  allowBoost: boolean,
): { volume: number; boostLevel: number } {
  const activeBoost =
    !muted && currentVolume >= 0.995 && currentBoost > VOLUME_BOOSTER_MIN ? currentBoost : 100;
  const effectivePct = muted ? 0 : activeBoost > 100 ? activeBoost : Math.round(currentVolume * 100);

  let nextPct: number;
  if (direction === 1) {
    if (effectivePct < 100) {
      nextPct = Math.min(100, effectivePct + 5);
    } else if (allowBoost) {
      nextPct = Math.min(VOLUME_BOOSTER_MAX, effectivePct + VOLUME_BOOSTER_STEP);
    } else {
      nextPct = 100;
    }
  } else {
    if (effectivePct > 100) {
      nextPct = Math.max(100, effectivePct - VOLUME_BOOSTER_STEP);
    } else {
      nextPct = Math.max(0, effectivePct - 5);
    }
  }

  if (nextPct <= 100) {
    return { volume: nextPct / 100, boostLevel: VOLUME_BOOSTER_MIN };
  }
  return { volume: 1, boostLevel: nextPct };
}

function isBoostUnsupportedForVideo(video: HTMLVideoElement | null): boolean {
  if (!video) return false;
  const graph = getCachedAudioGraph(video);
  return Boolean(graph?.isStream);
}

function handleVideoVolumeChange(): void {
  updateVolumeBoostUI();
}

function bindVideoListener(video: HTMLVideoElement | null): void {
  if (boundVideo === video) return;
  if (boundVideo) {
    boundVideo.removeEventListener('volumechange', handleVideoVolumeChange);
  }
  boundVideo = video;
  if (boundVideo) {
    boundVideo.addEventListener('volumechange', handleVideoVolumeChange);
  }
}

function clearDraggingState(host?: HTMLElement | null): void {
  isDragging = false;
  const targetHost = host || findVolumeHost();
  targetHost?.classList.remove(VOLUME_BOOST_DRAGGING_CLASS);
}

function applyVolumeAndBoost(
  video: HTMLVideoElement,
  volume: number,
  boostLevel: number,
): void {
  const clampedVol = Math.max(0, Math.min(1, volume));
  const sanitizedBoost = sanitizeVolumeBoosterLevel(boostLevel, VOLUME_BOOSTER_MIN);

  if (clampedVol > 0 && video.muted) {
    video.muted = false;
  } else if (clampedVol === 0) {
    video.muted = true;
  }

  if (Math.abs(video.volume - clampedVol) > 0.001) {
    video.volume = clampedVol;
  }

  const boostChanged = state.volumeBoosterLevel !== sanitizedBoost;
  state.volumeBoosterLevel = sanitizedBoost;
  if (sanitizedBoost > VOLUME_BOOSTER_MIN) {
    ensureAudioPipelineIfNeeded(video);
  }
  syncVolumeBooster();

  if (boostChanged) {
    safeSetSettings({ volumeBoosterLevel: sanitizedBoost });
  }

  const hadListener = boundVideo === video;
  try {
    video.dispatchEvent(new Event('volumechange'));
  } catch {
    // Ignored: synthetic event unsupported
  }
  if (!hadListener) {
    updateVolumeBoostUI();
  }
}

export function isVolumeBoostControlHealthy(): boolean {
  const needsControl = state.extensionEnabled && state.volumeBoosterEnabled;
  const control = document.getElementById(VOLUME_BOOST_CONTROL_ID);

  if (!needsControl) {
    return !control && !document.querySelector(`.${VOLUME_BOOST_HOST_CLASS}`);
  }

  const host = findVolumeHost();
  if (!host) {
    return true;
  }
  return (
    Boolean(control) &&
    control?.parentElement === host &&
    host.classList.contains(VOLUME_BOOST_HOST_CLASS)
  );
}

export function removeVolumeBoostControl(): void {
  activeDragCleanup?.();
  clearDraggingState();
  bindHostListener(null);
  bindVideoListener(null);
  document.getElementById(VOLUME_BOOST_CONTROL_ID)?.remove();
  document
    .querySelectorAll<HTMLElement>(`.${VOLUME_BOOST_HOST_CLASS}`)
    .forEach((el) =>
      el.classList.remove(
        VOLUME_BOOST_HOST_CLASS,
        VOLUME_BOOST_DRAGGING_CLASS,
        VOLUME_BOOST_EXPANDED_CLASS,
      ),
    );
}

function updateVolumeBoostUI(): void {
  const control = document.getElementById(VOLUME_BOOST_CONTROL_ID);
  if (!control) return;

  const video = getActiveVideo();
  bindVideoListener(video);

  const slider = control.querySelector<HTMLInputElement>('.pwc-vb-slider');
  const fill = control.querySelector<HTMLElement>('.pwc-vb-fill');
  if (!slider || !fill) return;

  const unsupported = isBoostUnsupportedForVideo(video);
  const muted = !video || video.muted || video.volume <= 0;
  const vol = video ? video.volume : 1;
  const boost = sanitizeVolumeBoosterLevel(state.volumeBoosterLevel, VOLUME_BOOSTER_DEFAULT);
  const effectiveBoost = !unsupported && !muted && vol >= 0.995 && boost > VOLUME_BOOSTER_MIN;
  const displayPct = muted ? 0 : effectiveBoost ? boost : Math.round(vol * 100);
  const sliderVal = unsupported
    ? Math.min(VOLUME_BOOST_MIDPOINT, volumeBoostToSliderValue(vol, VOLUME_BOOSTER_MIN, muted))
    : volumeBoostToSliderValue(vol, boost, muted);

  // Dot turns yellow as soon as volume crosses above 100% into the boost zone
  control.dataset.boosted = effectiveBoost ? 'true' : 'false';
  control.classList.toggle('pwc-vb-unsupported', unsupported);

  if (!isDragging) {
    slider.value = String(sliderVal);
  }
  slider.setAttribute('aria-valuetext', muted ? 'Muted' : `${displayPct}%`);
  slider.title = unsupported
    ? 'Volume boost is unavailable on this stream'
    : 'Volume (left) and Volume Booster up to 500% (right)';

  const sliderPct = (sliderVal / VOLUME_BOOST_SLIDER_MAX) * 100;
  fill.style.width = `${sliderPct}%`;
}

export function injectVolumeBoostControl(): void {
  if (!state.extensionEnabled || !state.volumeBoosterEnabled) {
    removeVolumeBoostControl();
    return;
  }

  const host = findVolumeHost();
  if (!host) return;

  host.classList.add(VOLUME_BOOST_HOST_CLASS);
  bindHostListener(host);
  bindVideoListener(getActiveVideo());

  let control = document.getElementById(VOLUME_BOOST_CONTROL_ID) as HTMLElement | null;
  if (control && control.parentElement === host) {
    updateVolumeBoostUI();
    return;
  }

  if (!control) {
    control = document.createElement('div');
    control.id = VOLUME_BOOST_CONTROL_ID;
    control.className = 'pwc-vb-control';

    const sliderWrap = document.createElement('div');
    sliderWrap.className = 'pwc-vb-slider-wrap';

    const trackBg = document.createElement('div');
    trackBg.className = 'pwc-vb-track-bg';
    trackBg.setAttribute('aria-hidden', 'true');

    const boostTrackBg = document.createElement('div');
    boostTrackBg.className = 'pwc-vb-track-boost-bg';

    const fill = document.createElement('div');
    fill.className = 'pwc-vb-fill';

    const unityTick = document.createElement('div');
    unityTick.className = 'pwc-vb-unity-tick';

    trackBg.appendChild(boostTrackBg);
    trackBg.appendChild(fill);
    trackBg.appendChild(unityTick);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'pwc-vb-slider';
    slider.min = '0';
    slider.max = String(VOLUME_BOOST_SLIDER_MAX);
    slider.step = '1';
    slider.setAttribute('aria-label', 'Volume and Boost');

    sliderWrap.appendChild(trackBg);
    sliderWrap.appendChild(slider);

    control.appendChild(sliderWrap);

    // Prevent clicks/double-clicks on the boost bar from toggling play/pause or fullscreen
    control.addEventListener('click', (e) => e.stopPropagation());
    control.addEventListener('dblclick', (e) => e.stopPropagation());

    slider.addEventListener('pointerdown', () => {
      activeDragCleanup?.();
      isDragging = true;
      const activeHost = findVolumeHost();
      activeHost?.classList.add(VOLUME_BOOST_DRAGGING_CLASS);
      const video = getActiveVideo();
      if (video) {
        ensureAudioPipelineIfNeeded(video);
      }
      const finishDrag = () => {
        window.removeEventListener('pointerup', finishDrag);
        window.removeEventListener('pointercancel', finishDrag);
        window.removeEventListener('blur', finishDrag);
        activeDragCleanup = null;
        clearDraggingState(activeHost);
        // Release mouse focus so the slider fades automatically instead of staying pinned open
        if (document.activeElement === slider) {
          slider.blur();
        }
      };
      activeDragCleanup = finishDrag;
      window.addEventListener('pointerup', finishDrag);
      window.addEventListener('pointercancel', finishDrag);
      window.addEventListener('blur', finishDrag);
    });

    slider.addEventListener('input', () => {
      const video = getActiveVideo();
      if (!video) return;
      const allowBoost = !isBoostUnsupportedForVideo(video);
      const raw = Number(slider.value);
      const { volume, boostLevel } = sliderValueToVolumeAndBoost(raw, allowBoost);
      if (!allowBoost && raw > VOLUME_BOOST_MIDPOINT) {
        slider.value = String(VOLUME_BOOST_MIDPOINT);
      }
      applyVolumeAndBoost(video, volume, boostLevel);
    });

    slider.addEventListener('keydown', (e) => {
      const video = getActiveVideo();
      if (!video) return;
      const allowBoost = !isBoostUnsupportedForVideo(video);
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        const direction = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
        const next = stepVolumeAndBoost(
          video.volume,
          state.volumeBoosterLevel,
          video.muted,
          direction,
          allowBoost,
        );
        applyVolumeAndBoost(video, next.volume, next.boostLevel);
      } else if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        applyVolumeAndBoost(video, 0, VOLUME_BOOSTER_MIN);
      } else if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        applyVolumeAndBoost(
          video,
          1,
          allowBoost ? VOLUME_BOOSTER_MAX : VOLUME_BOOSTER_MIN,
        );
      }
    });
  }

  host.appendChild(control);
  updateVolumeBoostUI();
}
