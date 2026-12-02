import { state, initState, subscribeState, safeSetSettings } from './state';
import {
  applySpeedToActiveVideo,
  setVideoPlaybackRate,
  getEffectiveSilenceSpeed,
} from './modules/video/controller';
import {
  initQualityController,
  applyQuality,
  syncBridgeQualityState,
} from './modules/video/quality-controller';
import {
  applySettingsHTML,
  applyDistractorsState,
  classMap,
} from './modules/distractions/focus-css';
import { applyAlwaysExpandState, updatePlayerTicks } from './modules/ui/speed-hud';
import { injectFinishTimeBadge, updateFinishTime } from './modules/ui/finish-time';
import { injectInstantHideButton } from './modules/ui/focus-mode';
import { syncTimelineSlideActions } from './modules/ui/slide-viewer';
import { injectSkipSilenceButton, updateSkipSilenceUI } from './modules/ui/silence-hud';
import {
  ssInit,
  ssDestroy,
  isSSEngineRunning,
  getSSCurrentState,
  getSSAudioContext,
  getSSGainNode,
  initGlobalGestureUnlock,
  syncSSLowCpuMode,
  ensureAudioPipelineRunning,
} from './modules/audio/skip-silence';
import { syncVolumeBalancer } from './modules/audio/volume-balancer';
import { isVolumeBoosterActive, syncVolumeBooster } from './modules/audio/volume-booster';
import { getActiveVideo } from './modules/video/detector';
import { initKeyboardShortcuts } from './modules/shortcuts/keyboard';
import { initSpaceHold, cancelPointerHold, cancelSpaceHold } from './modules/shortcuts/space-hold';
import { initAutoPause } from './modules/visibility/auto-pause';
import { initFocusLock, deactivateFocusLock } from './modules/ui/focus-lock';
import { startDomObserver, throttledMonitor, initWakeupTriggers } from './modules/dom/observer';
import { initAutoHide, syncAutoHide } from './modules/ui/autohide';
import { syncAlwaysHideControls } from './modules/ui/always-hide-controls';
import { initVolumeScroll } from './modules/video/volume-scroll';
import { handlePromoAds } from './modules/distractions/promo-skipper';
import {
  initPollBlocker,
  handleRecordedPolls,
  syncPollSuppressionClass,
} from './modules/distractions/poll-blocker';
import { hideVolumeHudImmediately } from './modules/ui/volume-hud';
import { isPwNotesViewerPath } from '../shared/pdf';
import { syncNativePdfViewer } from './modules/pdf/native-pdf-viewer';
import { ContentState, HideSettings } from './types';

function bootPlayerFeatures(applyInitialImmediately = false): void {
  // 1. Subscribe to reactive state updates from storage
  let previousSkipSilenceEnabled = state.skipSilenceEnabled;

  const applyInitialState = (currentState: ContentState) => {
    syncNativePdfViewer();
    handlePromoAds();
    handleRecordedPolls();
    syncPollSuppressionClass();
    applyAlwaysExpandState();
    applySettingsHTML(currentState.hideSettings);
    applyDistractorsState();
    applySpeedToActiveVideo();
    syncAutoHide();
    syncAlwaysHideControls();
    syncTimelineSlideActions();
    syncBridgeQualityState();
    const initVid = getActiveVideo();
    if (
      currentState.extensionEnabled &&
      ((currentState.skipSilenceEnabled && currentState.skipSilenceActive) ||
        currentState.volumeBalancerEnabled ||
        isVolumeBoosterActive(currentState)) &&
      initVid &&
      !initVid.paused
    ) {
      ensureAudioPipelineRunning();
    }
    previousSkipSilenceEnabled = currentState.skipSilenceEnabled;
  };

  subscribeState((currentState, changedKeys) => {
    let focusChanged = false;

    if (changedKeys.includes('*')) {
      applyInitialState(currentState);
      return;
    }

    if (changedKeys.includes('extensionEnabled')) {
      if (!currentState.extensionEnabled) {
        // Turning the extension off must also end any running Focus Lock
        // session so all distraction hiding is restored cleanly.
        deactivateFocusLock();
        cancelPointerHold();
        cancelSpaceHold();
      } else if (currentState.volumeBalancerEnabled || isVolumeBoosterActive(currentState)) {
        const activeVid = getActiveVideo();
        if (activeVid && !activeVid.paused) {
          ensureAudioPipelineRunning();
        }
      }
      injectInstantHideButton();
      syncVolumeBalancer();
      syncVolumeBooster();
      syncNativePdfViewer();
      syncPollSuppressionClass();
      syncBridgeQualityState();
      syncAlwaysHideControls();
      focusChanged = true;
    }

    const hideKeys = Object.keys(classMap) as (keyof HideSettings)[];
    for (const key of hideKeys) {
      if (changedKeys.includes(key)) {
        focusChanged = true;
      }
    }

    if (
      changedKeys.includes('enableInstantHide') ||
      changedKeys.includes('allowShortcutsWhenHidden')
    ) {
      injectInstantHideButton();
      focusChanged = true;
    }

    if (changedKeys.includes('autoSkipPromoAds')) {
      handlePromoAds();
    }

    if (changedKeys.includes('blockRecordedPolls')) {
      handleRecordedPolls();
      syncPollSuppressionClass();
    }

    if (changedKeys.includes('alwaysExpandWidget')) {
      applyAlwaysExpandState();
    }

    if (
      changedKeys.includes('lectureTimeEnabled') ||
      changedKeys.includes('showFinishTime') ||
      changedKeys.includes('showLiveCatchUp')
    ) {
      injectFinishTimeBadge();
      updateFinishTime();
    }

    if (changedKeys.includes('finishTimeFormat')) {
      updateFinishTime();
    }

    if (
      changedKeys.includes('enableSlideViewer') ||
      changedKeys.includes('keySlideViewer') ||
      changedKeys.includes('extensionEnabled')
    ) {
      syncTimelineSlideActions();
    }

    if (changedKeys.includes('nativePdfViewer')) {
      syncNativePdfViewer();
    }

    if (changedKeys.includes('skipSilenceEnabled')) {
      const wasEnabled = previousSkipSilenceEnabled;
      previousSkipSilenceEnabled = currentState.skipSilenceEnabled;
      if (!currentState.skipSilenceEnabled) {
        state.skipSilenceActive = false;
        safeSetSettings({ skipSilenceActive: false });
        ssDestroy();
      } else if (currentState.skipSilenceEnabled && !wasEnabled) {
        state.skipSilenceActive = false;
        safeSetSettings({ skipSilenceActive: false });
        injectSkipSilenceButton();
      }
      updateSkipSilenceUI();
    }

    if (changedKeys.includes('skipSilenceActive')) {
      state.skipSilenceActive = currentState.skipSilenceActive;
      if (currentState.skipSilenceEnabled && currentState.skipSilenceActive) {
        const activeVid = getActiveVideo();
        if (activeVid && !activeVid.paused) {
          ssInit();
        }
      } else {
        ssDestroy();
      }
      updateSkipSilenceUI();
    }

    if (changedKeys.includes('skipSilenceSilenceSpeed')) {
      if (isSSEngineRunning() && getSSCurrentState() === 'silence') {
        setVideoPlaybackRate(getEffectiveSilenceSpeed());
      }
    }

    if (changedKeys.includes('skipSilenceMute')) {
      const audioCtx = getSSAudioContext();
      const gainNode = getSSGainNode();
      if (gainNode && audioCtx) {
        if (currentState.skipSilenceMute && getSSCurrentState() === 'silence') {
          gainNode.gain.setTargetAtTime(0, audioCtx.currentTime, 0.01);
        } else {
          gainNode.gain.setTargetAtTime(1, audioCtx.currentTime, 0.01);
        }
      }
    }

    if (changedKeys.includes('skipSilenceLowCpu')) {
      syncSSLowCpuMode(currentState.skipSilenceLowCpu);
    }

    if (changedKeys.includes('volumeBalancerEnabled')) {
      if (currentState.volumeBalancerEnabled) {
        const activeVid = getActiveVideo();
        if (activeVid && !activeVid.paused) {
          ensureAudioPipelineRunning();
        }
      }
      syncVolumeBalancer();
    }

    if (
      changedKeys.includes('volumeBoosterEnabled') ||
      changedKeys.includes('volumeBoosterLevel')
    ) {
      if (isVolumeBoosterActive(currentState)) {
        const activeVid = getActiveVideo();
        if (activeVid && !activeVid.paused) {
          ensureAudioPipelineRunning();
        }
      }
      syncVolumeBooster();
    }
    if (changedKeys.includes('snapPoints')) {
      updatePlayerTicks(currentState.snapPoints);
    }

    if (changedKeys.includes('preferredSpeed')) {
      applySpeedToActiveVideo();
    }

    if (changedKeys.includes('constantVideoQuality')) {
      syncBridgeQualityState();
      focusChanged = true;
    }

    if (changedKeys.includes('preferredQuality')) {
      if (currentState.extensionEnabled && currentState.constantVideoQuality) {
        applyQuality(currentState.preferredQuality);
      }
    }

    if (
      changedKeys.includes('autoHideControls') ||
      changedKeys.includes('autoHideDelay') ||
      changedKeys.includes('autoHideWhenPaused')
    ) {
      syncAutoHide();
    }

    if (
      changedKeys.includes('alwaysHideControls') ||
      changedKeys.includes('enableKeyHideControls') ||
      changedKeys.includes('keyHideControls')
    ) {
      syncAlwaysHideControls();
    }

    if (changedKeys.includes('showVolumeBubble') || changedKeys.includes('volumeScrollEnabled')) {
      if (!currentState.showVolumeBubble || !currentState.volumeScrollEnabled) {
        hideVolumeHudImmediately();
      }
    }

    if (focusChanged) {
      applySettingsHTML(currentState.hideSettings);
      applyDistractorsState();
      syncTimelineSlideActions();
      setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      }, 50);
    }
  });

  // 2. Initialize quality controller & bridge listener
  initQualityController();

  // 3. Initialize state from storage (or apply already-loaded state after leaving a notes page)
  if (applyInitialImmediately) {
    applyInitialState(state);
  } else {
    initState();
  }

  // 4. Register user interactions & global listeners
  initGlobalGestureUnlock();
  initKeyboardShortcuts();
  initAutoHide();
  initSpaceHold();
  initAutoPause();
  initFocusLock();
  initVolumeScroll();
  initWakeupTriggers();
  initPollBlocker();

  // 5. Start DOM observer for dynamic injections
  startDomObserver();

  // 6. Refresh controls upon full-screen toggling or window resize
  document.addEventListener('fullscreenchange', () => {
    throttledMonitor();
    applyDistractorsState();
    syncAlwaysHideControls();
  });
  window.addEventListener('resize', throttledMonitor);
}

function initNotesOnlyMode(watchNavigation: boolean): void {
  let isNotesOnlyActive = true;
  let initialStateLoaded = false;

  const unsubscribe = subscribeState((_currentState, changedKeys) => {
    if (!isNotesOnlyActive) return;
    if (changedKeys.includes('*')) {
      initialStateLoaded = true;
      syncNativePdfViewer();
      return;
    }
    if (changedKeys.includes('extensionEnabled') || changedKeys.includes('nativePdfViewer')) {
      syncNativePdfViewer();
    }
  });

  initState();

  if (!watchNavigation) return;

  const maybeUpgradeToPlayer = () => {
    if (!isNotesOnlyActive) return;
    if (!isPwNotesViewerPath(window.location.pathname) || document.querySelector('video')) {
      isNotesOnlyActive = false;
      unsubscribe();
      window.removeEventListener('popstate', maybeUpgradeToPlayer);
      window.removeEventListener('hashchange', maybeUpgradeToPlayer);
      bootPlayerFeatures(initialStateLoaded);
    }
  };

  window.addEventListener('popstate', maybeUpgradeToPlayer);
  window.addEventListener('hashchange', maybeUpgradeToPlayer);
}

// Entry point initialization
function init(): void {
  const hasVideo = Boolean(document.querySelector('video'));
  const onNotesViewer = isPwNotesViewerPath(window.location.pathname);

  // Guard against non-video subframes (e.g. payment, quizzes, chat frames, notes subframes)
  if (window.top !== window.self && !hasVideo) {
    if (onNotesViewer) {
      initNotesOnlyMode(false);
    }
    return;
  }

  // Keep all video-player tools asleep while viewing a PW notes PDF page
  if (onNotesViewer && !hasVideo) {
    initNotesOnlyMode(true);
    return;
  }

  bootPlayerFeatures(false);
}

// Execute immediately upon content script injection
init();
