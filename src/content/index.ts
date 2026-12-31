import { state, initState, subscribeState, safeSetSettings } from './state';
import {
  applySpeedToActiveVideo,
  resetNativeSessionSpeed,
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
import { applyAlwaysExpandState, injectSpeedControl, updatePlayerTicks } from './modules/ui/speed-hud';
import { injectFinishTimeBadge, updateFinishTime } from './modules/ui/finish-time';
import { syncThinProgressBar } from './modules/ui/thin-progress-bar';
import { injectInstantHideButton } from './modules/ui/focus-mode';
import {
  syncTimelineSlideActions,
  closeSlideViewer,
  cancelPendingSlideLoad,
} from './modules/ui/slide-viewer';
import { injectSkipSilenceButton, updateSkipSilenceUI } from './modules/ui/silence-hud';
import {
  injectVolumeBoostControl,
  removeVolumeBoostControl,
  syncVolumeBoostPlatformState,
} from './modules/ui/volume-boost-hud';
import {
  ssInit,
  ssDestroy,
  isSSEngineRunning,
  getSSCurrentState,
  getSSAudioContext,
  getSSGainNode,
  syncSSLowCpuMode,
} from './modules/audio/skip-silence';
import {
  ensureAudioPipelineIfNeeded,
  initGlobalGestureUnlock,
  syncSkipSilenceLookaheadDelay,
} from './modules/audio/audio-graph';
import { syncVolumeBalancer } from './modules/audio/volume-balancer';
import { syncVolumeBooster } from './modules/audio/volume-booster';
import { getActiveVideo } from './modules/video/detector';
import { initKeyboardShortcuts } from './modules/shortcuts/keyboard';
import { initSpaceHold, cancelPointerHold, cancelSpaceHold } from './modules/shortcuts/space-hold';
import { initAutoPause } from './modules/visibility/auto-pause';
import {
  startDomObserver,
  stopDomObserver,
  throttledMonitor,
  initWakeupTriggers,
} from './modules/dom/observer';
import { initAutoHide, syncAutoHide } from './modules/ui/autohide';
import {
  removeAllSlideActions,
} from './modules/ui/slide-viewer';
import { initVolumeScroll } from './modules/video/volume-scroll';
import { handlePromoAds } from './modules/distractions/promo-skipper';
import {
  initPollBlocker,
  handleRecordedPolls,
  syncPollSuppressionClass,
} from './modules/distractions/poll-blocker';
import { hideVolumeHudImmediately } from './modules/ui/volume-hud';
import { isPwNotesViewerPath } from '../shared/pdf';
import {
  ANDROID_HTML_CLASS,
  initPlatformDetection,
  isAndroidUserAgent,
  onPlatformDetected,
} from '../shared/platform';
import { syncNativePdfViewer } from './modules/pdf/native-pdf-viewer';
import { syncOpenDppNewTab } from './modules/dpp/open-dpp-new-tab';
import { syncPwDarkMode } from './modules/ui/dark-mode';
import { syncDarkOverlay } from './modules/ui/dark-overlay';
import { ContentState, HideSettings } from './types';

function bootPlayerFeatures(applyInitialImmediately = false): void {
  // 1. Subscribe to reactive state updates from storage
  let previousSkipSilenceEnabled = state.skipSilenceEnabled;

  const applyInitialState = (currentState: ContentState) => {
    syncNativePdfViewer();
    syncOpenDppNewTab();
    syncPwDarkMode();
    syncDarkOverlay();
    handlePromoAds();
    handleRecordedPolls();
    syncPollSuppressionClass();
    applyAlwaysExpandState();
    applySettingsHTML(currentState.hideSettings);
    applyDistractorsState();
    injectFinishTimeBadge();
    updateFinishTime();
    applySpeedToActiveVideo();
    syncAutoHide();
    syncThinProgressBar();
    syncTimelineSlideActions();
    syncBridgeQualityState();
    ensureAudioPipelineIfNeeded(getActiveVideo());
    if (currentState.extensionEnabled) {
      startDomObserver();
    } else {
      stopDomObserver();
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
        cancelPointerHold();
        cancelSpaceHold();
        ssDestroy();
        cancelPendingSlideLoad();
        closeSlideViewer({ closeSidebar: true });
        hideVolumeHudImmediately();
        removeVolumeBoostControl();
        stopDomObserver();
      } else {
        startDomObserver();
        ensureAudioPipelineIfNeeded();
      }
      handleRecordedPolls();
      applySpeedToActiveVideo();
      injectSpeedControl();
      injectFinishTimeBadge();
      updateFinishTime();
      injectInstantHideButton();
      syncAutoHide();
      syncVolumeBalancer();
      syncVolumeBooster();
      injectVolumeBoostControl();
      syncSkipSilenceLookaheadDelay();
      syncNativePdfViewer();
      syncOpenDppNewTab();
      syncPwDarkMode();
      syncDarkOverlay();
      syncPollSuppressionClass();
      syncBridgeQualityState();
      syncThinProgressBar();
      focusChanged = true;
    }

    if (changedKeys.includes('holdSpaceSpeedUp') || changedKeys.includes('holdSpeedKey')) {
      cancelSpaceHold();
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

    if (changedKeys.includes('timeDisplayEnabled') || changedKeys.includes('timeDisplayMode')) {
      injectFinishTimeBadge();
      updateFinishTime();
      focusChanged = true;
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

    if (changedKeys.includes('openDppInNewTab')) {
      syncOpenDppNewTab();
    }

    if (changedKeys.includes('pwDarkMode')) {
      syncPwDarkMode();
    }

    if (changedKeys.includes('removeDarkOverlay') || changedKeys.includes('darkOverlayOpacity')) {
      syncDarkOverlay();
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
      syncSkipSilenceLookaheadDelay();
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
      if (gainNode && audioCtx && audioCtx.state !== 'closed') {
        try {
          if (currentState.skipSilenceMute && getSSCurrentState() === 'silence') {
            gainNode.gain.setTargetAtTime(0, audioCtx.currentTime, 0.01);
          } else {
            gainNode.gain.setTargetAtTime(1, audioCtx.currentTime, 0.01);
          }
        } catch {
          // Ignored: audio context unavailable or closed
        }
      }
    }

    if (changedKeys.includes('skipSilenceLowCpu')) {
      syncSSLowCpuMode(currentState.skipSilenceLowCpu);
    }

    if (changedKeys.includes('volumeBalancerEnabled')) {
      ensureAudioPipelineIfNeeded();
      syncVolumeBalancer();
    }

    if (
      changedKeys.includes('volumeBoosterEnabled') ||
      changedKeys.includes('volumeBoosterLevel')
    ) {
      ensureAudioPipelineIfNeeded();
      syncVolumeBooster();
      injectVolumeBoostControl();
    }
    if (changedKeys.includes('snapPoints')) {
      updatePlayerTicks(currentState.snapPoints);
    }

    if (changedKeys.includes('videoSpeedEnabled')) {
      if (!currentState.videoSpeedEnabled) {
        resetNativeSessionSpeed(1.0);
        applySpeedToActiveVideo(true);
      } else {
        applySpeedToActiveVideo();
      }
      injectSpeedControl();
      focusChanged = true;
    }

    if (changedKeys.includes('preferredSpeed')) {
      if (currentState.videoSpeedEnabled) {
        applySpeedToActiveVideo();
      }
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
      syncThinProgressBar();
    }

    if (
      changedKeys.includes('thinProgressBar') ||
      changedKeys.includes('thinProgressBarAlwaysVisible') ||
      changedKeys.includes('thinProgressBarHeight') ||
      changedKeys.includes('thinProgressBarColor')
    ) {
      syncThinProgressBar();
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
  initVolumeScroll();
  initWakeupTriggers();
  initPollBlocker();

  // 5. Start DOM observer for dynamic injections
  startDomObserver();

  // 6. Refresh controls upon full-screen toggling or window resize
  document.addEventListener('fullscreenchange', () => {
    throttledMonitor();
    applyDistractorsState();
    syncThinProgressBar();
  });
  window.addEventListener('resize', throttledMonitor);

  // 7. Re-sync platform-gated features if async getPlatformInfo() flips Android detection
  // (e.g. Firefox Android "Desktop site" mode spoofing the UA string)
  onPlatformDetected((android) => {
    if (android) {
      cancelSpaceHold();
      cancelPendingSlideLoad();
      closeSlideViewer({ closeSidebar: true });
      removeAllSlideActions();
      hideVolumeHudImmediately();
    }
    syncTimelineSlideActions();
    syncAutoHide();
    applyAlwaysExpandState();
    syncVolumeBoostPlatformState();
  });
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
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.classList.toggle(ANDROID_HTML_CLASS, isAndroidUserAgent());
  }
  void initPlatformDetection();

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
