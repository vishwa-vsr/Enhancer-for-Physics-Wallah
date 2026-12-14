import { AudioGraph, ContentState, PWCEnhancedVideoElement, PWCEnhancedWindow } from '../../types';
import { state } from '../../state';
import { getActiveVideo } from '../video/detector';
import { applyVolumeBalancerToGraph } from './volume-balancer';
import {
  VOLUME_BOOSTER_HEADROOM,
  applyVolumeBoosterToGraph,
  getBoosterSoftClipCurve,
  getEffectiveVolumeBoosterGain,
  isVolumeBoosterActive,
} from './volume-booster';

// Inline AudioWorklet processor code for skip silence volume detection
export const VOLUME_PROCESSOR_CODE = `
class VolumeProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._rms = 0;
    this._count = 0;
    this._sampleCount = 0;
    this._enabled = true;
    this._batch = 1024;
    this.port.onmessage = (e) => {
      if (typeof e.data === 'boolean') {
        this._enabled = e.data;
      } else if (e.data && typeof e.data === 'object') {
        if (e.data.enabled !== undefined) this._enabled = e.data.enabled;
        if (e.data.lowCpu !== undefined) this._batch = e.data.lowCpu ? 2400 : 1024;
      }
    };
  }
  process(inputs, outputs) {
    const input = inputs[0];
    if (!input || !input.length) return true;
    const samples = input[0];
    if (!samples) return true;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      sum += samples[i] * samples[i];
    }
    this._rms += sum / samples.length;
    this._count += 1;
    this._sampleCount += samples.length;
    // Report every ~1024 samples (~23ms) or ~2400 samples (~54ms in Low CPU mode)
    if (this._count >= Math.ceil(this._batch / samples.length)) {
      if (this._enabled) {
        this.port.postMessage({
          rms: Math.sqrt(this._rms / this._count),
          samples: this._sampleCount,
        });
      }
      this._rms = 0;
      this._count = 0;
      this._sampleCount = 0;
    }
    return true;
  }
}
registerProcessor('pwc-volume-processor', VolumeProcessor);
`;

// Global shared AudioContext singleton per page lifecycle
let sharedAudioContext: AudioContext | null = null;
let gestureUnlockInitialized = false;

// Permanent Audio Graph cache per HTMLMediaElement (WeakMap + DOM property fallback)
const videoAudioGraphs = new WeakMap<HTMLVideoElement, AudioGraph>();
const videoInitPromises = new WeakMap<HTMLVideoElement, Promise<AudioGraph | null>>();

let skipSilenceHooks: {
  isRunning: () => boolean;
  start: () => Promise<void> | void;
} | null = null;

export function registerSkipSilenceHooks(hooks: {
  isRunning: () => boolean;
  start: () => Promise<void> | void;
}): void {
  skipSilenceHooks = hooks;
}

export function isAudioPipelineNeeded(targetState: ContentState = state): boolean {
  return (
    targetState.extensionEnabled &&
    ((targetState.skipSilenceEnabled && targetState.skipSilenceActive) ||
      targetState.volumeBalancerEnabled ||
      isVolumeBoosterActive(targetState))
  );
}

export function getSharedAudioContext(): AudioContext {
  const win = window as unknown as PWCEnhancedWindow;
  if (win.__pwcAudioContext && win.__pwcAudioContext.state !== 'closed') {
    sharedAudioContext = win.__pwcAudioContext;
  }
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    const AudioCtxClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioContext = new AudioCtxClass();
    win.__pwcAudioContext = sharedAudioContext;
    resumeAudioContextOnInteraction(sharedAudioContext);
  }
  return sharedAudioContext;
}

// Helper to ensure AudioContext stays awake across browser autoplay policies
export function resumeAudioContextOnInteraction(audioCtx: AudioContext): void {
  if (!audioCtx || audioCtx.state !== 'suspended') return;
  audioCtx.resume().catch(() => {});
  const resumeFn = () => {
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  };
  document.addEventListener('pointerdown', resumeFn, { once: true, capture: true });
  document.addEventListener('keydown', resumeFn, { once: true, capture: true });
}

// Unified wake-up helper that unlocks AudioContext and starts active audio features if stalled
export function wakeUpAudioEngine(): void {
  if (!isAudioPipelineNeeded()) return;

  try {
    const ctx = getSharedAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  } catch {
    // Ignored: AudioContext resume failed
  }

  const vid = getActiveVideo();
  if (!vid || vid.paused) return;

  const cachedGraph = getCachedAudioGraph(vid);
  const hasLiveGraph = Boolean(
    cachedGraph && cachedGraph.context && cachedGraph.context.state !== 'closed',
  );

  if (
    state.extensionEnabled &&
    state.skipSilenceEnabled &&
    state.skipSilenceActive &&
    skipSilenceHooks &&
    !skipSilenceHooks.isRunning()
  ) {
    skipSilenceHooks.start();
  } else if (
    state.extensionEnabled &&
    (state.volumeBalancerEnabled || isVolumeBoosterActive()) &&
    !hasLiveGraph
  ) {
    ensureAudioPipelineRunning(vid);
  }
}

// Global user-gesture unlock listener that continuously keeps AudioContext awake and kicks stalled engine
export function initGlobalGestureUnlock(): void {
  if (gestureUnlockInitialized) return;
  gestureUnlockInitialized = true;
  document.addEventListener('pointerdown', wakeUpAudioEngine, { capture: true });
  document.addEventListener('keydown', wakeUpAudioEngine, { capture: true });
}

export function getCachedAudioGraph(video: HTMLVideoElement): AudioGraph | null {
  if (!video) return null;
  const enhancedVideo = video as PWCEnhancedVideoElement;
  return videoAudioGraphs.get(video) || enhancedVideo._pwcAudioGraph || null;
}

// Keep the 60ms lookahead delay aligned with whether Skip Silence is currently active
export function syncSkipSilenceLookaheadDelay(
  target?: AudioGraph | HTMLVideoElement | null,
): void {
  const graph =
    target && 'context' in target
      ? target
      : getCachedAudioGraph(
          (target as HTMLVideoElement | null | undefined) ?? (getActiveVideo() as HTMLVideoElement),
        );
  if (!graph?.delayNode) return;

  const shouldDelay = state.extensionEnabled && state.skipSilenceEnabled;
  const targetDelay = shouldDelay ? 0.06 : 0;
  try {
    if (typeof graph.delayNode.delayTime.setValueAtTime === 'function') {
      graph.delayNode.delayTime.setValueAtTime(targetDelay, graph.context.currentTime);
    } else {
      graph.delayNode.delayTime.value = targetDelay;
    }
  } catch {
    graph.delayNode.delayTime.value = targetDelay;
  }
}

// Safely creates or reuses the audio processing pipeline for a given video
export async function getOrCreateAudioGraph(video: HTMLVideoElement): Promise<AudioGraph | null> {
  const cached = getCachedAudioGraph(video);
  if (cached && cached.context && cached.context.state !== 'closed') return cached;

  const existingPromise = videoInitPromises.get(video);
  if (existingPromise) return existingPromise;

  let finished = false;
  const initPromise = (async (): Promise<AudioGraph | null> => {
    try {
      const audioCtx = getSharedAudioContext();
      initGlobalGestureUnlock();

      // Ensure AudioContext is resumed immediately
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      // Check if this video element already has an attached sourceNode or AudioGraph
      const enhancedVideo = video as PWCEnhancedVideoElement;
      let sourceNode: MediaElementAudioSourceNode | MediaStreamAudioSourceNode | null =
        enhancedVideo._pwcSourceNode || null;
      let isStream = enhancedVideo._pwcIsStreamSource || false;

      if (sourceNode && sourceNode.context !== audioCtx) {
        sourceNode = null;
        enhancedVideo._pwcSourceNode = null;
        enhancedVideo._pwcAudioGraph = null;
        videoAudioGraphs.delete(video);
      }

      if (!sourceNode) {
        try {
          sourceNode = audioCtx.createMediaElementSource(video);
          enhancedVideo._pwcSourceNode = sourceNode;
          enhancedVideo._pwcIsStreamSource = false;
        } catch (sourceErr: unknown) {
          const err = sourceErr as Error;
          if (
            err.name === 'InvalidStateError' ||
            (err.message && err.message.includes('already connected'))
          ) {
            console.warn(
              'PW Control: Video element was already connected to an audio source node. Attempting stream fallback...',
            );
            const existingGraph = enhancedVideo._pwcAudioGraph || videoAudioGraphs.get(video);
            if (existingGraph && existingGraph.context === audioCtx) return existingGraph;

            // Fall back to captureStream() which bypasses Chromium's single-connection lock
            const captureFn = enhancedVideo.captureStream || enhancedVideo.mozCaptureStream;
            if (typeof captureFn === 'function') {
              try {
                const stream: MediaStream = captureFn.call(video);
                if (stream) {
                  sourceNode = audioCtx.createMediaStreamSource(stream);
                  isStream = true;
                  enhancedVideo._pwcSourceNode = sourceNode;
                  enhancedVideo._pwcIsStreamSource = true;
                  console.info(
                    'PW Control: Successfully attached using MediaStreamAudioSourceNode fallback.',
                  );
                }
              } catch (streamErr: unknown) {
                console.warn(
                  'PW Control: captureStream fallback failed:',
                  (streamErr as Error)?.message,
                );
              }
            }
          }
          if (!sourceNode) {
            throw sourceErr;
          }
        }
      }

      let delayNode: DelayNode | null = null;
      let compressorNode: DynamicsCompressorNode | null = null;
      let balancerGainNode: GainNode | null = null;
      let boosterGainNode: GainNode | null = null;
      let boosterDryGainNode: GainNode | null = null;
      let boosterPreScaleNode: GainNode | null = null;
      let boosterShaperNode: WaveShaperNode | null = null;
      let boosterWetGainNode: GainNode | null = null;
      let gainNode: GainNode | null = null;

      // Only route to destination if using MediaElementAudioSourceNode.
      // With captureStream, the video element naturally plays to speakers; routing to destination causes echo!
      if (!isStream) {
        delayNode = audioCtx.createDelay(1.0);
        // Apply the 60ms lookahead delay only while Skip Silence is enabled
        // to avoid lip-sync lag when only Volume Booster or Ear Protection is used.
        delayNode.delayTime.value =
          state.extensionEnabled && state.skipSilenceEnabled ? 0.06 : 0;

        compressorNode = audioCtx.createDynamicsCompressor();
        balancerGainNode = audioCtx.createGain();
        boosterGainNode = audioCtx.createGain();
        boosterGainNode.gain.value = getEffectiveVolumeBoosterGain();

        gainNode = audioCtx.createGain();
        gainNode.gain.value = 1.0;

        // Sound Pipeline:
        // source -> delay -> earProtection -> balancerGain -> boosterGain
        //   -> [dry bypass when boost <= 100%, or preScale -> softClipper when boost > 100%]
        //   -> muteGain -> speakers
        sourceNode.connect(delayNode);
        delayNode.connect(compressorNode);
        compressorNode.connect(balancerGainNode);
        balancerGainNode.connect(boosterGainNode);

        if (typeof audioCtx.createWaveShaper === 'function') {
          const boosterActive = isVolumeBoosterActive();
          boosterDryGainNode = audioCtx.createGain();
          boosterDryGainNode.gain.value = boosterActive ? 0.0 : 1.0;

          boosterPreScaleNode = audioCtx.createGain();
          boosterPreScaleNode.gain.value = 1 / VOLUME_BOOSTER_HEADROOM;
          boosterShaperNode = audioCtx.createWaveShaper();
          boosterShaperNode.curve = getBoosterSoftClipCurve();
          boosterShaperNode.oversample = '2x';
          boosterWetGainNode = audioCtx.createGain();
          boosterWetGainNode.gain.value = boosterActive ? 1.0 : 0.0;

          boosterGainNode.connect(boosterDryGainNode);
          boosterDryGainNode.connect(gainNode);

          boosterGainNode.connect(boosterPreScaleNode);
          boosterPreScaleNode.connect(boosterShaperNode);
          boosterShaperNode.connect(boosterWetGainNode);
          boosterWetGainNode.connect(gainNode);
        } else {
          boosterGainNode.connect(gainNode);
        }

        gainNode.connect(audioCtx.destination);
      } else {
        if (state.volumeBalancerEnabled || isVolumeBoosterActive()) {
          console.warn(
            'PW Control: Video is using captureStream fallback; Volume Booster and Ear Protection cannot alter speaker audio for this stream.',
          );
        }
        // Silent drain: route through gain = 0 to audio destination.
        // Guarantees Chromium's pull-based Web Audio engine continuously pumps samples
        // to our analyzer/worklet without creating any audible double-sound / echo!
        const silentDrain = audioCtx.createGain();
        silentDrain.gain.value = 0.0;
        sourceNode.connect(silentDrain);
        silentDrain.connect(audioCtx.destination);
      }

      let workletNode: AudioWorkletNode | null = null;
      let analyserNode: AnalyserNode | null = null;

      // Try AudioWorklet first, then gracefully fall back to native AnalyserNode
      try {
        const blob = new Blob([VOLUME_PROCESSOR_CODE], { type: 'application/javascript' });
        const workletUrl = URL.createObjectURL(blob);
        try {
          await audioCtx.audioWorklet.addModule(workletUrl);
        } finally {
          URL.revokeObjectURL(workletUrl);
        }

        workletNode = new AudioWorkletNode(audioCtx, 'pwc-volume-processor');
        sourceNode.connect(workletNode);
      } catch (workletErr: unknown) {
        console.info(
          'PW Control: Using native AnalyserNode volume meter (AudioWorklet fallback):',
          (workletErr as Error)?.message,
        );
        analyserNode = audioCtx.createAnalyser();
        analyserNode.fftSize = 256;
        sourceNode.connect(analyserNode);
      }

      const graph: AudioGraph = {
        context: audioCtx,
        sourceNode,
        delayNode,
        compressorNode,
        balancerGainNode,
        boosterGainNode,
        boosterDryGainNode,
        boosterPreScaleNode,
        boosterShaperNode,
        boosterWetGainNode,
        gainNode,
        workletNode,
        analyserNode,
        isStream,
      };

      videoAudioGraphs.set(video, graph);
      enhancedVideo._pwcAudioGraph = graph;
      applyVolumeBalancerToGraph(graph);
      applyVolumeBoosterToGraph(graph);
      return graph;
    } catch (e: unknown) {
      console.warn('PW Control: AudioGraph creation error:', (e as Error)?.message);
      return null;
    } finally {
      finished = true;
      videoInitPromises.delete(video);
    }
  })();

  if (!finished) {
    videoInitPromises.set(video, initPromise);
  }
  return initPromise;
}

// Ensures the audio pipeline is actively running if Skip Silence, Volume Balancer, or Volume Booster is enabled
export async function ensureAudioPipelineRunning(
  targetVideo?: HTMLVideoElement | null,
): Promise<AudioGraph | null> {
  const video = targetVideo ?? getActiveVideo();
  if (!video || video.paused) return null;
  const graph = await getOrCreateAudioGraph(video);
  if (!graph) return null;
  resumeAudioContextOnInteraction(graph.context);
  syncSkipSilenceLookaheadDelay(graph);
  applyVolumeBalancerToGraph(graph);
  applyVolumeBoosterToGraph(graph);
  if (
    state.extensionEnabled &&
    state.skipSilenceEnabled &&
    state.skipSilenceActive &&
    skipSilenceHooks &&
    !skipSilenceHooks.isRunning()
  ) {
    skipSilenceHooks.start();
  }
  return graph;
}

// Shared helper for all callers to start the audio pipeline only when an audio feature is active and playing
export function ensureAudioPipelineIfNeeded(targetVideo?: HTMLVideoElement | null): void {
  const video = targetVideo ?? getActiveVideo();
  if (!video || video.paused || !isAudioPipelineNeeded()) return;
  if (
    state.skipSilenceEnabled &&
    state.skipSilenceActive &&
    skipSilenceHooks &&
    !skipSilenceHooks.isRunning()
  ) {
    skipSilenceHooks.start();
    return;
  }
  ensureAudioPipelineRunning(video);
}
