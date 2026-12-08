import { state, safeSetSettings } from '../../state';
import { getActiveVideo } from './detector';
import { resetDistractionCaches } from '../distractions/elements';
import { updateFinishTime } from '../ui/finish-time';
import { syncThinProgressBar } from '../ui/thin-progress-bar';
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
let isSettingRate = false;
let lastSetRate: number | null = null;
let settingRateTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSpeedSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSpeedToSave: number | null = null;
let flushListenersBound = false;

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
  }
  activeVideo = video;
}

// Resolve normal (speech) playback speed, respecting active PW 2x hold-click
export function getEffectiveNormalSpeed(): number {
  if (isPointerHolding()) return NATIVE_HOLD_SPEED;
  return state.extensionEnabled ? state.currentSpeed : 1.0;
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
  if (!video) return;
  const clamped = Math.round(rate * 100) / 100;
  if (Math.abs(video.playbackRate - clamped) > 0.02) {
    isSettingRate = true;
    lastSetRate = clamped;
    video.playbackRate = clamped;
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
  const val =
    direction > 0
      ? Math.min(4.0, state.currentSpeed + 0.1)
      : Math.max(0.5, state.currentSpeed - 0.1);
  return Math.round(val * 10) / 10;
}

// Set the playback speed on the video element
export function applySpeedToActiveVideo(): void {
  const video = getActiveVideo();
  if (!video) return;

  if (video !== activeVideo) {
    setupVideoListeners(video);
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

  // Reset cached player controls when switching active videos
  resetDistractionCaches();

  // Reset skip silence session counter and reconnect engine for new video
  resetSSSessionSaved();
  if (state.skipSilenceEnabled && state.skipSilenceActive && getSSConnectedVideo() !== video) {
    ssDestroy();
    setTimeout(() => {
      if (state.skipSilenceEnabled && state.skipSilenceActive) ssInit();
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
    if (Math.abs(activeVideo.playbackRate - state.currentSpeed) > 0.02) {
      setVideoPlaybackRate(state.currentSpeed);
    }
    return;
  }
  state.currentSpeed = activeVideo.playbackRate;
  updateUI();
}

// Apply speed and wake up audio immediately on play to preserve user gesture
export function onVideoPlay(): void {
  ensureAudioPipelineIfNeeded();
  setTimeout(() => {
    applySpeedToActiveVideo();
    autoApplyPreferredQuality();
    ensureAudioPipelineIfNeeded();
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
      video.play();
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
  state.currentSpeed = speed;
  setVideoPlaybackRate(speed);
  updateUI();
}
