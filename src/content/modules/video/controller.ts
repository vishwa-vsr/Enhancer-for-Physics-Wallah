import { state, safeSetSettings } from '../../state';
import { getActiveVideo } from './detector';
import { resetDistractionCaches } from '../distractions/elements';
import { updateFinishTime } from '../ui/finish-time';
import { syncThinProgressBar } from '../ui/thin-progress-bar';
import { manageSSVisualizerInterval } from '../ui/silence-hud';
import { updateUI } from '../ui/speed-hud';
import {
  isSSEngineRunning,
  getSSCurrentState,
  getSSConnectedVideo,
  ssInit,
  ssDestroy,
  onSSVideoPause,
  resetSSSessionSaved,
} from '../audio/skip-silence';
import { ensureAudioPipelineIfNeeded } from '../audio/audio-graph';
import {
  isUserHoldingSpace,
  isPointerHolding,
  isPointerDown,
  isPointerReleasing,
  activatePointerHold,
  cancelPointerHold,
  NATIVE_HOLD_SPEED,
} from '../shortcuts/space-hold';
import { autoApplyPreferredQuality } from './quality-controller';

let activeVideo: HTMLVideoElement | null = null;
let nativeSessionSpeed = 1.0;
let isSettingRate = false;
let lastSetRate: number | null = null;
let settingRateTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSpeedSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSpeedToSave: number | null = null;
let pendingSSReinitTimer: ReturnType<typeof setTimeout> | null = null;
let flushListenersBound = false;

function cancelPendingSSReinit(): void {
  if (pendingSSReinitTimer !== null) {
    clearTimeout(pendingSSReinitTimer);
    pendingSSReinitTimer = null;
  }
}

function flushPendingSpeedSave(): void {
  if (pendingSpeedSaveTimer !== null) {
    clearTimeout(pendingSpeedSaveTimer);
    pendingSpeedSaveTimer = null;
  }
  if (pendingSpeedToSave !== null) {
    const speed = pendingSpeedToSave;
    pendingSpeedToSave = null;
    safeSetSettings({ preferredSpeed: speed });
  }
}

function ensureSpeedFlushListeners(): void {
  if (flushListenersBound || typeof window === 'undefined') return;
  flushListenersBound = true;
  window.addEventListener('pagehide', flushPendingSpeedSave);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushPendingSpeedSave();
  });
}

export function getActiveVideoElement(): HTMLVideoElement | null {
  return activeVideo;
}

const THIN_PROGRESS_VIDEO_EVENTS = [
  'play',
  'pause',
  'ended',
  'timeupdate',
  'progress',
  'durationchange',
  'loadedmetadata',
  'seeking',
  'seeked',
] as const;

function detachVideoListeners(video: HTMLVideoElement): void {
  try {
    video.removeEventListener('ratechange', onRateChange);
    video.removeEventListener('play', onVideoPlay);
    video.removeEventListener('play', updateFinishTime);
    video.removeEventListener('pause', onVideoPause);
    video.removeEventListener('ended', onVideoPause);
    video.removeEventListener('timeupdate', updateFinishTime);
    video.removeEventListener('durationchange', updateFinishTime);
    video.removeEventListener('seeking', updateFinishTime);
    video.removeEventListener('seeked', updateFinishTime);
    for (const evt of THIN_PROGRESS_VIDEO_EVENTS) {
      video.removeEventListener(evt, syncThinProgressBar);
    }
  } catch (_e) {
    // Ignored: video element already detached
  }
}

export function setActiveVideoElement(video: HTMLVideoElement | null): void {
  if (activeVideo && activeVideo !== video) {
    detachVideoListeners(activeVideo);
    cancelPendingSSReinit();
  } else if (!video) {
    cancelPendingSSReinit();
  }
  activeVideo = video;
}

export function resetNativeSessionSpeed(speed = 1.0): void {
  nativeSessionSpeed = speed;
}

export function getBaseNormalSpeed(): number {
  if (!state.extensionEnabled) return 1.0;
  return state.videoSpeedEnabled ? state.currentSpeed : nativeSessionSpeed;
}

// Resolve normal (speech) playback speed, respecting active PW 2x hold-click
export function getEffectiveNormalSpeed(): number {
  if (isPointerHolding()) return NATIVE_HOLD_SPEED;
  return getBaseNormalSpeed();
}

// Resolve silence-skip playback speed, using the faster speed when holding click for 2x
export function getEffectiveSilenceSpeed(): number {
  if (!state.extensionEnabled) {
    return 1.0;
  }
  if (isPointerHolding()) {
    return Math.max(NATIVE_HOLD_SPEED, state.skipSilenceSilenceSpeed);
  }
  return state.skipSilenceSilenceSpeed;
}

// Safely set video playback rate without event loop oscillation
export function setVideoPlaybackRate(rate: number): void {
  const video = getActiveVideo();
  if (!video || !Number.isFinite(rate)) return;
  const clamped = Math.min(16, Math.max(0.0625, Math.round(rate * 100) / 100));
  if (Math.abs(video.playbackRate - clamped) > 0.02) {
    isSettingRate = true;
    lastSetRate = clamped;
    try {
      video.playbackRate = clamped;
    } catch {
      isSettingRate = false;
      lastSetRate = null;
      return;
    }
    if (settingRateTimer) clearTimeout(settingRateTimer);
    settingRateTimer = setTimeout(() => {
      isSettingRate = false;
    }, 150);
  }
}

function resolveTargetPlaybackRate(): number {
  if (
    state.extensionEnabled &&
    !isUserHoldingSpace() &&
    state.skipSilenceEnabled &&
    state.skipSilenceActive &&
    isSSEngineRunning() &&
    getSSCurrentState() === 'silence'
  ) {
    return getEffectiveSilenceSpeed();
  }
  return getEffectiveNormalSpeed();
}

// Restore user's preferred speed (or active silence speed) after releasing PW native hold-click
export function restoreSpeedAfterPointerHold(): void {
  if (isUserHoldingSpace() || isPointerHolding()) return;
  setVideoPlaybackRate(resolveTargetPlaybackRate());
  updateUI();
}

// Return true when temporary boost/hold modes should block manual speed adjustments
export function isSpeedAdjustmentBlocked(): boolean {
  return (
    isPointerHolding() ||
    isUserHoldingSpace() ||
    (state.skipSilenceEnabled && state.skipSilenceActive && getSSCurrentState() === 'silence')
  );
}

// Helper to step speed up or down by 0.1, clamped to 0.5–4.0
export function stepSpeed(direction: number): number {
  const baseSpeed = state.videoSpeedEnabled
    ? state.currentSpeed
    : (getActiveVideo()?.playbackRate ?? nativeSessionSpeed);
  const val = direction > 0 ? Math.min(4.0, baseSpeed + 0.1) : Math.max(0.5, baseSpeed - 0.1);
  return Math.round(val * 10) / 10;
}

// Set the playback speed on the video element
export function applySpeedToActiveVideo(forceResetToNative = false): void {
  const video = getActiveVideo();
  if (!video) return;

  if (video !== activeVideo) {
    setupVideoListeners(video);
  }

  const isSkipSilenceActiveInSilence =
    state.extensionEnabled &&
    !isUserHoldingSpace() &&
    state.skipSilenceEnabled &&
    state.skipSilenceActive &&
    isSSEngineRunning() &&
    getSSCurrentState() === 'silence';

  if (!state.extensionEnabled) {
    setVideoPlaybackRate(1.0);
    updateUI();
    return;
  }

  if (forceResetToNative) {
    if (isSkipSilenceActiveInSilence) {
      setVideoPlaybackRate(getEffectiveSilenceSpeed());
    } else if (!isUserHoldingSpace() && !isPointerHolding()) {
      setVideoPlaybackRate(1.0);
    }
    updateUI();
    return;
  }

  if (!state.videoSpeedEnabled) {
    if (isSkipSilenceActiveInSilence) {
      setVideoPlaybackRate(getEffectiveSilenceSpeed());
    }
    updateUI();
    return;
  }

  setVideoPlaybackRate(resolveTargetPlaybackRate());
  updateUI();
}

// Listen to video events to sync our UI badge
export function setupVideoListeners(video: HTMLVideoElement): void {
  if (activeVideo) {
    detachVideoListeners(activeVideo);
  }

  activeVideo = video;
  nativeSessionSpeed =
    Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1.0;

  // Reset cached player controls when switching active videos
  resetDistractionCaches();

  // Reset skip silence session counter and reconnect engine for new video
  resetSSSessionSaved();
  cancelPendingSSReinit();
  if (state.skipSilenceEnabled && state.skipSilenceActive && getSSConnectedVideo() !== video) {
    ssDestroy();
    pendingSSReinitTimer = setTimeout(() => {
      pendingSSReinitTimer = null;
      if (
        state.extensionEnabled &&
        activeVideo === video &&
        state.skipSilenceEnabled &&
        state.skipSilenceActive
      ) {
        ssInit();
      }
    }, 500);
  }

  activeVideo.addEventListener('ratechange', onRateChange);
  activeVideo.addEventListener('play', onVideoPlay);
  activeVideo.addEventListener('play', updateFinishTime);
  activeVideo.addEventListener('pause', onVideoPause);
  activeVideo.addEventListener('ended', onVideoPause);
  activeVideo.addEventListener('timeupdate', updateFinishTime);
  activeVideo.addEventListener('durationchange', updateFinishTime);
  activeVideo.addEventListener('seeking', updateFinishTime);
  activeVideo.addEventListener('seeked', updateFinishTime);
  for (const evt of THIN_PROGRESS_VIDEO_EVENTS) {
    activeVideo.addEventListener(evt, syncThinProgressBar);
  }

  // Auto-apply preferred quality when video is loaded/switched
  autoApplyPreferredQuality();

  ensureAudioPipelineIfNeeded(video);
}

// Update speed UI when speed changes (syncs with native controls)
export function onRateChange(): void {
  if (!activeVideo || !state.extensionEnabled) return;
  if (
    isSettingRate &&
    lastSetRate !== null &&
    Math.abs(activeVideo.playbackRate - lastSetRate) <= 0.02
  ) {
    return;
  }
  if (isUserHoldingSpace()) {
    if (Math.abs(activeVideo.playbackRate - state.holdSpaceSpeed) > 0.05) {
      setVideoPlaybackRate(state.holdSpaceSpeed);
    }
    return;
  }

  // Detect PW native hold-click to 2x while pointer is pressed on the player
  if (
    isPointerDown() &&
    !isPointerHolding() &&
    Math.abs(activeVideo.playbackRate - NATIVE_HOLD_SPEED) < 0.05
  ) {
    activatePointerHold();
  }

  // Ignore intermediate ratechange events while releasing pointer hold and snap back to target speed
  if (isPointerReleasing()) {
    restoreSpeedAfterPointerHold();
    return;
  }

  // If Skip Silence is running, never let automated or native player events overwrite user's preferred speed
  if (state.skipSilenceEnabled && state.skipSilenceActive && isSSEngineRunning()) {
    // When custom Video Speed is OFF, PW's own speed menu controls the normal session speed during speech
    if (!state.videoSpeedEnabled && getSSCurrentState() !== 'silence') {
      nativeSessionSpeed = activeVideo.playbackRate;
      updateUI();
      return;
    }
    const expectedSpeed =
      getSSCurrentState() === 'silence' ? getEffectiveSilenceSpeed() : getEffectiveNormalSpeed();
    if (Math.abs(activeVideo.playbackRate - expectedSpeed) > 0.05) {
      setVideoPlaybackRate(expectedSpeed);
    }
    return;
  }

  if (isPointerHolding()) return;
  // Ignore stale/intermediate ratechange events fired while our own rapid scroll/drag updates are settling
  if (isSettingRate) {
    if (state.videoSpeedEnabled) {
      const targetSpeed = getBaseNormalSpeed();
      if (Math.abs(activeVideo.playbackRate - targetSpeed) > 0.02) {
        setVideoPlaybackRate(targetSpeed);
      }
    } else {
      isSettingRate = false;
      if (settingRateTimer) {
        clearTimeout(settingRateTimer);
        settingRateTimer = null;
      }
      nativeSessionSpeed = activeVideo.playbackRate;
      updateUI();
    }
    return;
  }
  if (state.videoSpeedEnabled) {
    state.currentSpeed = activeVideo.playbackRate;
  } else {
    nativeSessionSpeed = activeVideo.playbackRate;
  }
  updateUI();
}

// Apply speed and wake up audio immediately on play to preserve user gesture
export function onVideoPlay(): void {
  ensureAudioPipelineIfNeeded();
  manageSSVisualizerInterval();
  setTimeout(() => {
    applySpeedToActiveVideo();
    autoApplyPreferredQuality();
    ensureAudioPipelineIfNeeded();
    manageSSVisualizerInterval();
  }, 200);
}

// Reset silence states when video is paused or ended
export function onVideoPause(): void {
  cancelPointerHold();
  onSSVideoPause();
}

// Save the speed setting and apply it to the video
export function saveSpeed(speed: number): void {
  ensureSpeedFlushListeners();
  state.currentSpeed = speed;
  applySpeedToActiveVideo();
  pendingSpeedToSave = speed;
  if (pendingSpeedSaveTimer !== null) {
    clearTimeout(pendingSpeedSaveTimer);
  }
  pendingSpeedSaveTimer = setTimeout(() => {
    flushPendingSpeedSave();
  }, 150);
}

// Apply speed from keyboard shortcuts: persist if Video Speed is enabled, otherwise adjust only the current session
export function applyShortcutSpeed(speed: number): void {
  if (state.videoSpeedEnabled) {
    saveSpeed(speed);
    return;
  }
  nativeSessionSpeed = speed;
  setVideoPlaybackRate(speed);
  updateUI();
}

// Helper to toggle play/pause natively through player controls
export function togglePlayPause(): void {
  const video = getActiveVideo();
  if (!video) return;
  const playerContainer =
    document.getElementById('video-player-container') ||
    video.closest('.video-player-app') ||
    video.parentElement;
  if (playerContainer) {
    const playBtn = playerContainer.querySelector<HTMLElement>(
      '#play-pause-action, .vjs-play-control, [class*="play-control" i], [class*="play-btn" i], .play-btn, .vjs-play-btn',
    );
    if (playBtn) {
      playBtn.click();
      return;
    }
  }
  // Fallback 1: Toggle via HTML5 video API
  try {
    if (video.paused) {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
    } else {
      video.pause();
    }
  } catch {
    // Fallback 2: click the video element
    video.click();
  }
}

// Set temporary speed without saving it permanently to storage
export function applyTemporarySpeed(speed: number): void {
  if (state.videoSpeedEnabled) {
    state.currentSpeed = speed;
  }
  setVideoPlaybackRate(speed);
  updateUI();
}
