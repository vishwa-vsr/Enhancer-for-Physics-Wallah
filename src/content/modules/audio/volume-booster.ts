import { AudioGraph, ContentState } from '../../types';
import { state } from '../../state';
import { getActiveVideo } from '../video/detector';
import { getCachedAudioGraph } from './skip-silence';
import {
  VOLUME_BOOSTER_DEFAULT,
  VOLUME_BOOSTER_MAX,
  sanitizeVolumeBoosterLevel,
} from '../../../shared/audio';

export const VOLUME_BOOSTER_HEADROOM = VOLUME_BOOSTER_MAX / 100;
const SOFT_CLIP_KNEE = 0.85;
let cachedSoftClipCurve: Float32Array<ArrayBuffer> | null = null;

/**
 * Builds a smooth sample-by-sample soft-clipping curve scaled for up to 500% boost.
 * Signals up to 85% peak pass through untouched (100% linear) with zero volume ducking,
 * while higher spikes round smoothly toward +/-1.0 instead of harsh digital clipping.
 */
export function getBoosterSoftClipCurve(samples = 8193): Float32Array<ArrayBuffer> {
  if (cachedSoftClipCurve && cachedSoftClipCurve.length === samples) {
    return cachedSoftClipCurve;
  }

  const curve = new Float32Array(new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT));
  const kneeRange = 1 - SOFT_CLIP_KNEE;

  for (let i = 0; i < samples; i++) {
    const u = (i * 2) / (samples - 1) - 1;
    const v = u * VOLUME_BOOSTER_HEADROOM;
    const absV = Math.abs(v);
    if (absV <= SOFT_CLIP_KNEE) {
      curve[i] = v;
    } else {
      const overshoot = absV - SOFT_CLIP_KNEE;
      curve[i] = Math.sign(v) * (SOFT_CLIP_KNEE + kneeRange * Math.tanh(overshoot / kneeRange));
    }
  }

  if (samples === 8193) {
    cachedSoftClipCurve = curve;
  }
  return curve;
}

/**
 * Returns true when Volume Booster is actively amplifying audio above 100%.
 */
export function isVolumeBoosterActive(targetState: ContentState = state): boolean {
  return (
    targetState.extensionEnabled &&
    targetState.volumeBoosterEnabled &&
    sanitizeVolumeBoosterLevel(targetState.volumeBoosterLevel, VOLUME_BOOSTER_DEFAULT) > 100
  );
}

/**
 * Computes the linear GainNode multiplier for the current Volume Booster settings.
 * Returns 1.0 (transparent unity gain) when disabled or when the extension is off.
 */
export function getEffectiveVolumeBoosterGain(targetState: ContentState = state): number {
  if (!targetState.extensionEnabled || !targetState.volumeBoosterEnabled) {
    return 1.0;
  }
  const levelPercent = sanitizeVolumeBoosterLevel(
    targetState.volumeBoosterLevel,
    VOLUME_BOOSTER_DEFAULT,
  );
  return levelPercent / 100;
}

/**
 * Smoothly applies Volume Booster gain to the given AudioGraph
 * using exponential ramping (setTargetAtTime) to avoid clicks or pops.
 */
export function applyVolumeBoosterToGraph(graph: AudioGraph | null): void {
  if (!graph || !graph.context || graph.context.state === 'closed') return;
  const { context, boosterGainNode } = graph;
  if (!boosterGainNode) return;

  const now = context.currentTime;
  const timeConstant = 0.025; // 25ms smooth exponential ramp
  const targetGain = getEffectiveVolumeBoosterGain();

  boosterGainNode.gain.setTargetAtTime(targetGain, now, timeConstant);
}

/**
 * Synchronizes Volume Booster gain across the active video's audio graph.
 */
export function syncVolumeBooster(): void {
  const video = getActiveVideo();
  if (!video) return;

  const graph = getCachedAudioGraph(video);
  if (graph) {
    applyVolumeBoosterToGraph(graph);
  }
}
