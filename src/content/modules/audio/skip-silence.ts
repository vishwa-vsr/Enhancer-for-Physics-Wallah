import { SilenceState } from '../../types';
import { state, safeSetSettings } from '../../state';
import { getActiveVideo } from '../video/detector';
import {
  setVideoPlaybackRate,
  getBaseNormalSpeed,
  getEffectiveNormalSpeed,
  getEffectiveSilenceSpeed,
} from '../video/controller';
import { showPlayerBanner } from '../ui/player-banner';
import {
  isUserHoldingSpace,
  isPointerHolding,
  isPointerDown,
  activatePointerHold,
  NATIVE_HOLD_SPEED,
} from '../shortcuts/space-hold';
import { updateSkipSilenceUI, manageSSVisualizerInterval } from '../ui/silence-hud';
import { updateUI } from '../ui/speed-hud';
import {
  AudioGraphFailureReason,
  canAttachAudioPipeline,
  getAudioGraphFailureReason,
  getOrCreateAudioGraph,
  registerSkipSilenceHooks,
  resumeAudioContextOnInteraction,
  syncSkipSilenceLookaheadDelay,
  wakeUpAudioEngine,
} from './audio-graph';

export { wakeUpAudioEngine as wakeUpSSEngine };

// Engine state
let ssAudioContext: AudioContext | null = null;
let ssWorkletNode: AudioWorkletNode | null = null;
let ssAnalyserNode: AnalyserNode | null = null;
let ssAnalyserInterval: ReturnType<typeof setInterval> | null = null;
let ssGainNode: GainNode | null = null;
let ssConnectedVideo: HTMLVideoElement | null = null;
let ssCurrentState: SilenceState = 'idle';
let ssIsSilentNow = false;
let ssSilentMsAccumulated = 0;
const ssVolumeHistory: number[] = [];
let ssCalculatedNoiseFloorDb = -45;
let ssSamplesSinceCalc = 0;
let ssLastVolumeLevel = 0;
let ssEngineRunning = false;
let ssInitializing = false;
let skipSilenceSessionSaved = 0;
let ssSaveTimer: ReturnType<typeof setTimeout> | null = null;
const notifiedBlockedVideos = new WeakMap<HTMLVideoElement, string>();

function showSkipSilenceBlockedBanner(
  video: HTMLVideoElement | null,
  reason: AudioGraphFailureReason | null,
): void {
  if (!reason) return;
  if (video) {
    const key = `${video.currentSrc || video.src || ''}:${reason}`;
    if (notifiedBlockedVideos.get(video) === key) return;
    notifiedBlockedVideos.set(video, key);
  }
  const text =
    reason === 'drm'
      ? 'Skip Silence: Unavailable for DRM-protected video'
      : reason === 'cors'
        ? 'Skip Silence: Video source blocked (CORS)'
        : 'Skip Silence: Not supported for this video';
  showPlayerBanner({
    key: `skip-silence-${reason}`,
    icon: 'warning',
    text,
    durationMs: 2400,
  });
}

export function isSSEngineRunning(): boolean {
  return ssEngineRunning;
}

export function getSSCurrentState(): SilenceState {
  return ssCurrentState;
}

export function getSSLastVolumeLevel(): number {
  return ssLastVolumeLevel;
}

export function getSSSessionSaved(): number {
  return skipSilenceSessionSaved;
}

export function resetSSSessionSaved(): void {
  skipSilenceSessionSaved = 0;
}

export function getSSConnectedVideo(): HTMLVideoElement | null {
  return ssConnectedVideo;
}

export function getSSAudioContext(): AudioContext | null {
  return ssAudioContext;
}

export function getSSGainNode(): GainNode | null {
  return ssGainNode;
}

// Convert raw RMS to Decibels (dB), clamped between -100dB and 0dB
export function rmsToDb(rms: number): number {
  if (!rms || rms <= 0.000001) return -100;
  const db = 20 * Math.log10(rms);
  return Math.max(-100, Math.min(0, Math.round(db * 10) / 10));
}

// Converts or clamps manual threshold to dB (-60dB to -20dB)
export function manualThresholdToDb(val: number): number {
  if (typeof val === 'number' && val < 0) {
    return Math.max(-60, Math.min(-20, val));
  }
  return -40;
}

// Calculate effective thresholds with 3dB Hysteresis (Schmitt Trigger)
export function getEffectiveThresholds(): {
  silenceThresholdDb: number;
  speechThresholdDb: number;
} {
  let baseDb: number;
  if (state.skipSilenceDynamicThreshold) {
    baseDb = ssCalculatedNoiseFloorDb;
  } else {
    baseDb = manualThresholdToDb(state.skipSilenceThreshold);
  }
  // Hysteresis: drop below baseDb to enter silence, rise above baseDb + 3dB to exit silence
  return {
    silenceThresholdDb: baseDb,
    speechThresholdDb: baseDb + 3,
  };
}

// Rolling volume history buffer for dynamic noise-floor auto-calibration (~10s history)
export function updateDynamicNoiseFloor(db: number): void {
  if (!Number.isFinite(db)) return;
  ssVolumeHistory.push(db);
  const maxHistory = state.skipSilenceLowCpu ? 240 : 470;
  if (ssVolumeHistory.length > maxHistory) {
    ssVolumeHistory.shift();
  }
  // Recalculate roughly once every ~23 samples (~500ms) or ~46 samples in Low CPU mode
  const calcInterval = state.skipSilenceLowCpu ? 46 : 23;
  ssSamplesSinceCalc++;
  if (ssSamplesSinceCalc >= calcInterval && ssVolumeHistory.length >= Math.min(47, maxHistory)) {
    ssSamplesSinceCalc = 0;
    const sorted = ssVolumeHistory.slice().sort((a, b) => a - b);
    const p15Index = Math.floor(sorted.length * 0.15);
    const noiseFloor = sorted[p15Index];
    // 15th percentile noise floor + 3dB margin, clamped within realistic boundaries (-60dB to -20dB)
    ssCalculatedNoiseFloorDb = Math.max(-60, Math.min(-20, Math.round((noiseFloor + 3) * 10) / 10));
  }
}

export function startAnalyserLoop(analyser: AnalyserNode): void {
  stopAnalyserLoop();
  const buffer = new Float32Array(analyser.fftSize);
  const intervalMs = state.skipSilenceLowCpu ? 55 : 25;
  let lastTickTime = performance.now();
  ssAnalyserInterval = setInterval(() => {
    const now = performance.now();
    const dtMs = Math.min(250, Math.max(1, now - lastTickTime));
    lastTickTime = now;
    if (!state.extensionEnabled || !ssEngineRunning || isUserHoldingSpace()) return;
    const video =
      ssConnectedVideo && ssConnectedVideo.isConnected ? ssConnectedVideo : getActiveVideo();
    if (!video || video.paused || video.ended || video.readyState < 2) {
      ssIsSilentNow = false;
      ssSilentMsAccumulated = 0;
      return;
    }
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) {
      sum += buffer[i] * buffer[i];
    }
    const rms = Math.sqrt(sum / buffer.length);
    ssLastVolumeLevel = rms;
    const db = rmsToDb(rms);
    ssProcessVolume(db, dtMs);
  }, intervalMs);
}

export function stopAnalyserLoop(): void {
  if (ssAnalyserInterval) {
    clearInterval(ssAnalyserInterval);
    ssAnalyserInterval = null;
  }
}

// Initialize or resume the audio pipeline for skip silence
export async function ssInit(): Promise<void> {
  const video = getActiveVideo();
  if (!state.extensionEnabled || !video || video.paused || ssInitializing) return;

  if (!canAttachAudioPipeline(video)) {
    showSkipSilenceBlockedBanner(video, getAudioGraphFailureReason(video));
    updateSkipSilenceUI();
    return;
  }

  ssInitializing = true;
  try {
    const graph = await getOrCreateAudioGraph(video);
    if (!graph) {
      ssInitializing = false;
      showSkipSilenceBlockedBanner(video, getAudioGraphFailureReason(video));
      updateSkipSilenceUI();
      return;
    }

    // Ensure AudioContext is resumed safely
    resumeAudioContextOnInteraction(graph.context);
    syncSkipSilenceLookaheadDelay(graph);

    // Point current engine references to this active video's graph
    ssAudioContext = graph.context;
    ssGainNode = graph.gainNode || null;
    ssWorkletNode = graph.workletNode || null;
    ssAnalyserNode = graph.analyserNode || null;
    ssConnectedVideo = video;

    if (ssWorkletNode) {
      stopAnalyserLoop();
      ssWorkletNode.port.postMessage({ enabled: true, lowCpu: !!state.skipSilenceLowCpu });
      ssWorkletNode.port.onmessage = (event) => {
        if (!state.extensionEnabled || !ssEngineRunning || isUserHoldingSpace()) return;
        const payload = event.data;
        const rms = typeof payload === 'number' ? payload : (payload?.rms ?? 0);
        const sampleCount =
          typeof payload === 'object' && payload && typeof payload.samples === 'number'
            ? payload.samples
            : state.skipSilenceLowCpu
              ? 2432
              : 1024;
        const windowMs = ssAudioContext
          ? (sampleCount / ssAudioContext.sampleRate) * 1000
          : state.skipSilenceLowCpu
            ? 55
            : 23.2;
        ssLastVolumeLevel = rms;
        const db = rmsToDb(rms);
        ssProcessVolume(db, windowMs);
      };
    } else if (ssAnalyserNode) {
      startAnalyserLoop(ssAnalyserNode);
    }

    ssEngineRunning = true;
    ssCurrentState = 'speech';
    ssIsSilentNow = false;
    ssSilentMsAccumulated = 0;
    ssInitializing = false;
    updateSkipSilenceUI();
    manageSSVisualizerInterval();
  } catch (err: unknown) {
    const error = err as Error;
    ssInitializing = false;
    ssEngineRunning = false;
    console.warn('PW Control: Skip Silence init failed:', error.message);
    if (error.name === 'NotSupportedError') {
      showSkipSilenceBlockedBanner(video, 'unsupported');
    } else if (error.message && (error.message.includes('CORS') || error.message.includes('cross-origin'))) {
      showSkipSilenceBlockedBanner(video, 'cors');
    }
    ssDestroy();
  }
}

// Smoothly enter silence state (exponential fade out)
export function ssEnterSilence(): void {
  if (!state.extensionEnabled) return;
  if (state.skipSilenceMute && ssGainNode && ssAudioContext) {
    const now = ssAudioContext.currentTime;
    ssGainNode.gain.cancelScheduledValues(now);
    ssGainNode.gain.setTargetAtTime(0, now, 0.015);
  }
}

// Smoothly exit silence state (restore speed + exponential fade in)
export function ssExitSilence(): void {
  setVideoPlaybackRate(getEffectiveNormalSpeed());
  if (ssGainNode && ssAudioContext) {
    const now = ssAudioContext.currentTime;
    ssGainNode.gain.cancelScheduledValues(now);
    ssGainNode.gain.setTargetAtTime(1, now, 0.04);
  }
  updateUI();
}

// Disable the skip silence engine (never disconnect source to prevent re-creation errors)
export function ssDestroy(): void {
  ssEngineRunning = false;
  ssCurrentState = 'idle';
  ssIsSilentNow = false;
  ssSilentMsAccumulated = 0;

  stopAnalyserLoop();

  // Stop worklet processing
  if (ssWorkletNode) {
    try {
      ssWorkletNode.port.postMessage(false);
    } catch (_e) {
      // Ignored: worklet already terminated
    }
  }

  // Unmute gain node so audio is completely normal
  if (ssGainNode && ssAudioContext) {
    try {
      ssGainNode.gain.cancelScheduledValues(ssAudioContext.currentTime);
      ssGainNode.gain.setValueAtTime(1.0, ssAudioContext.currentTime);
    } catch (_e) {
      // Ignored: context already closed
    }
  }

  // Remove 60ms lookahead delay while Skip Silence is inactive
  syncSkipSilenceLookaheadDelay(ssConnectedVideo);

  // Release references to detached videos/nodes
  ssConnectedVideo = null;
  ssAudioContext = null;
  ssGainNode = null;
  ssWorkletNode = null;
  ssAnalyserNode = null;

  // Restore normal playback speed
  const video = getActiveVideo();
  if (video && !isUserHoldingSpace()) {
    const normalSpeed = getEffectiveNormalSpeed();
    if (video.playbackRate !== normalSpeed) {
      setVideoPlaybackRate(normalSpeed);
    }
  }
  scheduleSkipSilenceSave(true);
  manageSSVisualizerInterval();
  updateSkipSilenceUI();
}

// Process volume level on worklet tick cadence (zero setTimeout reliance)
export function ssProcessVolume(db: number, windowMsOverride?: number): void {
  if (!state.extensionEnabled) return;
  const video = getActiveVideo();
  if (!video || video.paused || video.ended || video.readyState < 2) {
    ssIsSilentNow = false;
    ssSilentMsAccumulated = 0;
    return;
  }

  updateDynamicNoiseFloor(db);
  const { silenceThresholdDb, speechThresholdDb } = getEffectiveThresholds();
  const fallbackSamples = state.skipSilenceLowCpu ? 2432 : 1024;
  const windowMs =
    windowMsOverride ??
    (ssAudioContext
      ? (fallbackSamples / ssAudioContext.sampleRate) * 1000
      : state.skipSilenceLowCpu
        ? 55
        : 23.2);

  // Hysteresis detection
  if (ssIsSilentNow) {
    if (db > speechThresholdDb) {
      ssIsSilentNow = false;
    }
  } else {
    if (db < silenceThresholdDb) {
      ssIsSilentNow = true;
    }
  }

  if (ssIsSilentNow) {
    const prevSilentMs = ssSilentMsAccumulated;
    ssSilentMsAccumulated += windowMs;

    const minSilenceMs = Math.round(state.skipSilenceMinDuration * 1000);
    if (ssSilentMsAccumulated >= minSilenceMs) {
      if (ssCurrentState !== 'silence') {
        ssCurrentState = 'silence';
        ssEnterSilence();
        updateSkipSilenceUI();
      }

      // Detect PW native 2x hold-click if it fired before ratechange was processed
      if (
        isPointerDown() &&
        !isPointerHolding() &&
        Math.abs(video.playbackRate - NATIVE_HOLD_SPEED) < 0.05
      ) {
        activatePointerHold();
      }

      // Tick-based speed ramp over 200ms (zero setInterval)
      const normalBaseSpeed = getBaseNormalSpeed();
      const baseSpeed = getEffectiveNormalSpeed();
      const targetSilenceSpeed = getEffectiveSilenceSpeed();
      if (!isUserHoldingSpace()) {
        if (prevSilentMs < minSilenceMs + 200) {
          const progress = Math.min((ssSilentMsAccumulated - minSilenceMs) / 200, 1);
          const targetSpeed = baseSpeed + (targetSilenceSpeed - baseSpeed) * progress;
          setVideoPlaybackRate(targetSpeed);
        } else if (Math.abs(video.playbackRate - targetSilenceSpeed) > 0.05) {
          setVideoPlaybackRate(targetSilenceSpeed);
        }
      }

      // Track time saved by Skip Silence itself (excluding manual 2x hold-click boost)
      const saved =
        state.skipSilenceSilenceSpeed > normalBaseSpeed
          ? windowMs * (state.skipSilenceSilenceSpeed / normalBaseSpeed - 1)
          : 0;
      state.skipSilenceTimeSaved += saved;
      skipSilenceSessionSaved += saved;
      scheduleSkipSilenceSave();
    }
  } else {
    ssSilentMsAccumulated = 0;
    if (ssCurrentState === 'silence') {
      ssCurrentState = 'speech';
      if (!isUserHoldingSpace()) {
        ssExitSilence();
      }
      updateSkipSilenceUI();
    }
  }
}

// Throttled storage persistence for time saved (max once every 10 seconds or on pause)
export function scheduleSkipSilenceSave(forceImmediate = false): void {
  if (forceImmediate) {
    if (ssSaveTimer) {
      clearTimeout(ssSaveTimer);
      ssSaveTimer = null;
    }
    safeSetSettings({ skipSilenceTimeSaved: Math.round(state.skipSilenceTimeSaved) });
    return;
  }
  if (!ssSaveTimer) {
    ssSaveTimer = setTimeout(() => {
      ssSaveTimer = null;
      safeSetSettings({ skipSilenceTimeSaved: Math.round(state.skipSilenceTimeSaved) });
    }, 10000);
  }
}

// Toggle skip silence active state on/off
export function toggleSkipSilence(active: boolean): void {
  state.skipSilenceActive = active;
  safeSetSettings({ skipSilenceActive: active });
  if (active && state.skipSilenceEnabled) {
    const video = getActiveVideo();
    if (video && !video.paused) {
      ssInit();
    } else {
      updateSkipSilenceUI();
    }
  } else {
    ssDestroy();
  }
}

// Reset silence states when video is paused or ended
export function onSSVideoPause(): void {
  ssIsSilentNow = false;
  ssSilentMsAccumulated = 0;
  scheduleSkipSilenceSave(true);
  if (ssCurrentState === 'silence') {
    ssCurrentState = 'idle';
    if (!isUserHoldingSpace()) {
      ssExitSilence();
    }
  }
  manageSSVisualizerInterval();
  updateSkipSilenceUI();
}

// Synchronize low-CPU sensor mode in real-time
export function syncSSLowCpuMode(isLowCpu: boolean): void {
  if (ssWorkletNode) {
    try {
      ssWorkletNode.port.postMessage({ lowCpu: isLowCpu });
    } catch (_e) {
      // Ignored: worklet port already closed
    }
  } else if (ssAnalyserNode && ssEngineRunning) {
    startAnalyserLoop(ssAnalyserNode);
  }
}

registerSkipSilenceHooks({
  isRunning: isSSEngineRunning,
  start: ssInit,
});
