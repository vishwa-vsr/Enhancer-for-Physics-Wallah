import { signal } from '@preact/signals';
import {
  DEFAULT_SETTINGS,
  PopupSettings,
  ReviewPromptStatus,
  VideoQuality,
} from '@shared/types';
import {
  DEFAULT_TIME_DISPLAY_MODE,
  sanitizeTimeDisplayMode,
  type TimeDisplayMode,
} from '@shared/time-display';
import { loadSettings, onSettingsChanged, saveSettings } from '@shared/storage';
import {
  formatHoldSpeedKey,
  resolveSafeHoldSpeedKey,
  resolveSafeSpeedShortcuts,
  sanitizeHoldSpeedKey,
  sanitizeSpeedShortcut,
} from '@shared/shortcuts';
import { sanitizeHexColor, sanitizeThinBarHeight } from '@shared/colors';
import { sanitizeDarkOverlayOpacity } from '@shared/overlay';
import { VOLUME_BOOSTER_DEFAULT, sanitizeVolumeBoosterLevel } from '@shared/audio';
import { clamp, sanitizeSnapPoints } from '@shared/utils';

export { formatHoldSpeedKey, sanitizeHoldSpeedKey };

// ===== Master & Speed/Quality signals =====
export const extensionEnabled = signal(DEFAULT_SETTINGS.extensionEnabled);
export const videoSpeedEnabled = signal(DEFAULT_SETTINGS.videoSpeedEnabled);
export const preferredSpeed = signal(DEFAULT_SETTINGS.preferredSpeed);
export const constantVideoQuality = signal(DEFAULT_SETTINGS.constantVideoQuality);
export const preferredQuality = signal<VideoQuality>(DEFAULT_SETTINGS.preferredQuality);
export const snapPoints = signal<number[]>([...DEFAULT_SETTINGS.snapPoints]);

// ===== Focus toggle signals (match chrome.storage keys exactly) =====
export const hideAskAI = signal(DEFAULT_SETTINGS.hideAskAI);
export const hideDoubt = signal(DEFAULT_SETTINGS.hideDoubt);
export const hideChat = signal(DEFAULT_SETTINGS.hideChat);
export const hideNotes = signal(DEFAULT_SETTINGS.hideNotes);
export const hideNoteTimeline = signal(DEFAULT_SETTINGS.hideNoteTimeline);
export const hideTimeLine = signal(DEFAULT_SETTINGS.hideTimeLine);
export const hideSetting = signal(DEFAULT_SETTINGS.hideSetting);
export const hidePlayPause = signal(DEFAULT_SETTINGS.hidePlayPause);
export const hideRewind = signal(DEFAULT_SETTINGS.hideRewind);
export const hideForward = signal(DEFAULT_SETTINGS.hideForward);
export const hideVolume = signal(DEFAULT_SETTINGS.hideVolume);
export const enableInstantHide = signal(DEFAULT_SETTINGS.enableInstantHide);
export const autoSkipPromoAds = signal(DEFAULT_SETTINGS.autoSkipPromoAds);
export const blockRecordedPolls = signal(DEFAULT_SETTINGS.blockRecordedPolls);
export const enableSlideViewer = signal(DEFAULT_SETTINGS.enableSlideViewer);
export const keySlideViewer = signal(DEFAULT_SETTINGS.keySlideViewer);
export const nativePdfViewer = signal(DEFAULT_SETTINGS.nativePdfViewer);
export const openDppInNewTab = signal(DEFAULT_SETTINGS.openDppInNewTab);
export const pwDarkMode = signal(DEFAULT_SETTINGS.pwDarkMode);
export const autoPauseOnHide = signal(DEFAULT_SETTINGS.autoPauseOnHide);

// ===== Shortcut signals =====
export const enableHotkeys = signal(DEFAULT_SETTINGS.enableHotkeys);
export const speedScrollEnabled = signal(DEFAULT_SETTINGS.speedScrollEnabled);
export const volumeScrollEnabled = signal(DEFAULT_SETTINGS.volumeScrollEnabled);
export const volumeScrollMouseStep = signal(DEFAULT_SETTINGS.volumeScrollMouseStep);
export const volumeScrollTrackpadStep = signal(DEFAULT_SETTINGS.volumeScrollTrackpadStep);
export const showVolumeBubble = signal(DEFAULT_SETTINGS.showVolumeBubble);
export const volumeBubbleDelay = signal(DEFAULT_SETTINGS.volumeBubbleDelay);
export const holdSpaceSpeedUp = signal(DEFAULT_SETTINGS.holdSpaceSpeedUp);
export const holdSpaceSpeed = signal(DEFAULT_SETTINGS.holdSpaceSpeed);
export const holdSpeedKey = signal(DEFAULT_SETTINGS.holdSpeedKey);
export const keySpeedUp = signal(DEFAULT_SETTINGS.keySpeedUp);
export const keySlowDown = signal(DEFAULT_SETTINGS.keySlowDown);
export const keyReset = signal(DEFAULT_SETTINGS.keyReset);
export const alwaysExpandWidget = signal(DEFAULT_SETTINGS.alwaysExpandWidget);
export const timeDisplayEnabled = signal(DEFAULT_SETTINGS.timeDisplayEnabled);
export const timeDisplayMode = signal<TimeDisplayMode>(DEFAULT_SETTINGS.timeDisplayMode);
export const thinProgressBar = signal(DEFAULT_SETTINGS.thinProgressBar);
export const thinProgressBarAlwaysVisible = signal(DEFAULT_SETTINGS.thinProgressBarAlwaysVisible);
export const thinProgressBarHeight = signal(DEFAULT_SETTINGS.thinProgressBarHeight);
export const thinProgressBarColor = signal(DEFAULT_SETTINGS.thinProgressBarColor);
export const removeDarkOverlay = signal(DEFAULT_SETTINGS.removeDarkOverlay);
export const darkOverlayOpacity = signal(DEFAULT_SETTINGS.darkOverlayOpacity);

// ===== Focus shortcuts signals (Issue #14) =====
export const enableFocusShortcuts = signal(DEFAULT_SETTINGS.enableFocusShortcuts);
export const enableKeyChat = signal(DEFAULT_SETTINGS.enableKeyChat);
export const enableKeyTimeline = signal(DEFAULT_SETTINGS.enableKeyTimeline);
export const enableKeyNotes = signal(DEFAULT_SETTINGS.enableKeyNotes);
export const enableKeyDoubt = signal(DEFAULT_SETTINGS.enableKeyDoubt);
export const enableKeyFullscreen = signal(DEFAULT_SETTINGS.enableKeyFullscreen);
export const enableKeyExit = signal(DEFAULT_SETTINGS.enableKeyExit);
export const keyChat = signal(DEFAULT_SETTINGS.keyChat);
export const keyTimeline = signal(DEFAULT_SETTINGS.keyTimeline);
export const keyNotes = signal(DEFAULT_SETTINGS.keyNotes);
export const keyDoubt = signal(DEFAULT_SETTINGS.keyDoubt);
export const keyFullscreen = signal(DEFAULT_SETTINGS.keyFullscreen);
export const keyExit = signal(DEFAULT_SETTINGS.keyExit);
export const allowShortcutsWhenHidden = signal(DEFAULT_SETTINGS.allowShortcutsWhenHidden);
export const showShortcutAlerts = signal(DEFAULT_SETTINGS.showShortcutAlerts);

type ShortcutKeyId =
  | 'holdSpeedKey'
  | 'keySpeedUp'
  | 'keySlowDown'
  | 'keyReset'
  | 'keyDoubt'
  | 'keyChat'
  | 'keyNotes'
  | 'keyTimeline'
  | 'keyFullscreen'
  | 'keyExit';

const ALL_SHORTCUT_ENTRIES: Array<{
  id: ShortcutKeyId;
  label: string;
  signal: { value: string };
}> = [
  { id: 'holdSpeedKey', label: 'Hold to Speed Up', signal: holdSpeedKey },
  { id: 'keySpeedUp', label: 'Speed Up', signal: keySpeedUp },
  { id: 'keySlowDown', label: 'Slow Down', signal: keySlowDown },
  { id: 'keyReset', label: 'Reset Speed', signal: keyReset },
  { id: 'keyDoubt', label: 'Doubt Q&A', signal: keyDoubt },
  { id: 'keyChat', label: 'Live Chat', signal: keyChat },
  { id: 'keyNotes', label: 'Study Notes', signal: keyNotes },
  { id: 'keyTimeline', label: 'Note Timeline', signal: keyTimeline },
  { id: 'keyFullscreen', label: 'Toggle Fullscreen', signal: keyFullscreen },
  { id: 'keyExit', label: 'Quick Exit Class', signal: keyExit },
];

export function findConflictingShortcut(
  currentId: ShortcutKeyId,
  candidateKey: string,
): string | null {
  const normalized = candidateKey.trim().toLowerCase();
  if (!normalized) return null;
  for (const entry of ALL_SHORTCUT_ENTRIES) {
    if (entry.id === currentId) continue;
    const existing = entry.signal.value.trim().toLowerCase();
    if (existing && existing === normalized) {
      return entry.label;
    }
  }
  return null;
}

// ===== Auto-hide signals =====
export const autoHideControls = signal(DEFAULT_SETTINGS.autoHideControls);
export const autoHideDelay = signal(DEFAULT_SETTINGS.autoHideDelay);
export const autoHideWhenPaused = signal(DEFAULT_SETTINGS.autoHideWhenPaused);

// ===== Skip Silence signals =====
export const skipSilenceEnabled = signal(DEFAULT_SETTINGS.skipSilenceEnabled);
export const skipSilenceActive = signal(DEFAULT_SETTINGS.skipSilenceActive);
export const skipSilenceSilenceSpeed = signal(DEFAULT_SETTINGS.skipSilenceSilenceSpeed);
export const skipSilenceThreshold = signal(DEFAULT_SETTINGS.skipSilenceThreshold);
export const skipSilenceDynamicThreshold = signal(DEFAULT_SETTINGS.skipSilenceDynamicThreshold);
export const skipSilenceMute = signal(DEFAULT_SETTINGS.skipSilenceMute);
export const skipSilenceTimeSaved = signal(DEFAULT_SETTINGS.skipSilenceTimeSaved);
export const skipSilenceMinDuration = signal(DEFAULT_SETTINGS.skipSilenceMinDuration);
export const skipSilenceLowCpu = signal(DEFAULT_SETTINGS.skipSilenceLowCpu);

// ===== Ear Protection & Volume Booster signals =====
export const volumeBalancerEnabled = signal(DEFAULT_SETTINGS.volumeBalancerEnabled);
export const volumeBoosterEnabled = signal(DEFAULT_SETTINGS.volumeBoosterEnabled);
export const volumeBoosterLevel = signal(DEFAULT_SETTINGS.volumeBoosterLevel);

// ===== Review prompt & onboarding signals =====
export const installDate = signal(DEFAULT_SETTINGS.installDate);
export const reviewPromptStatus = signal<ReviewPromptStatus>(DEFAULT_SETTINGS.reviewPromptStatus);
export const reviewPromptNextShowTime = signal(DEFAULT_SETTINGS.reviewPromptNextShowTime);
export const hasSeenRefreshPrompt = signal(DEFAULT_SETTINGS.hasSeenRefreshPrompt);

// ===== Loading state =====
export const isLoading = signal(true);

const BOOLEAN_SIGNALS: Array<[keyof PopupSettings, { value: boolean }, boolean]> = [
  ['extensionEnabled', extensionEnabled, true],
  ['videoSpeedEnabled', videoSpeedEnabled, true],
  ['constantVideoQuality', constantVideoQuality, true],
  ['hideAskAI', hideAskAI, false],
  ['hideDoubt', hideDoubt, false],
  ['hideChat', hideChat, false],
  ['hideNotes', hideNotes, false],
  ['hideNoteTimeline', hideNoteTimeline, false],
  ['hideTimeLine', hideTimeLine, false],
  ['hideSetting', hideSetting, false],
  ['hidePlayPause', hidePlayPause, false],
  ['hideRewind', hideRewind, false],
  ['hideForward', hideForward, false],
  ['hideVolume', hideVolume, false],
  ['enableInstantHide', enableInstantHide, true],
  ['autoSkipPromoAds', autoSkipPromoAds, false],
  ['blockRecordedPolls', blockRecordedPolls, false],
  ['enableSlideViewer', enableSlideViewer, true],
  ['nativePdfViewer', nativePdfViewer, true],
  ['openDppInNewTab', openDppInNewTab, true],
  ['pwDarkMode', pwDarkMode, false],
  ['autoPauseOnHide', autoPauseOnHide, false],
  ['enableHotkeys', enableHotkeys, false],
  ['speedScrollEnabled', speedScrollEnabled, true],
  ['volumeScrollEnabled', volumeScrollEnabled, true],
  ['showVolumeBubble', showVolumeBubble, true],
  ['holdSpaceSpeedUp', holdSpaceSpeedUp, true],
  ['alwaysExpandWidget', alwaysExpandWidget, false],
  ['timeDisplayEnabled', timeDisplayEnabled, true],
  ['thinProgressBar', thinProgressBar, false],
  ['thinProgressBarAlwaysVisible', thinProgressBarAlwaysVisible, false],
  ['removeDarkOverlay', removeDarkOverlay, false],
  ['enableFocusShortcuts', enableFocusShortcuts, false],
  ['enableKeyChat', enableKeyChat, true],
  ['enableKeyTimeline', enableKeyTimeline, true],
  ['enableKeyNotes', enableKeyNotes, true],
  ['enableKeyDoubt', enableKeyDoubt, true],
  ['enableKeyFullscreen', enableKeyFullscreen, true],
  ['enableKeyExit', enableKeyExit, true],
  ['allowShortcutsWhenHidden', allowShortcutsWhenHidden, false],
  ['showShortcutAlerts', showShortcutAlerts, true],
  ['autoHideControls', autoHideControls, false],
  ['autoHideWhenPaused', autoHideWhenPaused, false],
  ['skipSilenceEnabled', skipSilenceEnabled, false],
  ['skipSilenceActive', skipSilenceActive, false],
  ['skipSilenceDynamicThreshold', skipSilenceDynamicThreshold, true],
  ['skipSilenceMute', skipSilenceMute, false],
  ['skipSilenceLowCpu', skipSilenceLowCpu, false],
  ['volumeBalancerEnabled', volumeBalancerEnabled, false],
  ['volumeBoosterEnabled', volumeBoosterEnabled, false],
  ['hasSeenRefreshPrompt', hasSeenRefreshPrompt, false],
];

const NULLISH_SIGNALS: Array<[keyof PopupSettings, { value: unknown }]> = [
  ['volumeScrollMouseStep', volumeScrollMouseStep],
  ['volumeScrollTrackpadStep', volumeScrollTrackpadStep],
  ['volumeBubbleDelay', volumeBubbleDelay],
  ['holdSpaceSpeed', holdSpaceSpeed],
  ['autoHideDelay', autoHideDelay],
  ['skipSilenceSilenceSpeed', skipSilenceSilenceSpeed],
  ['skipSilenceThreshold', skipSilenceThreshold],
  ['skipSilenceTimeSaved', skipSilenceTimeSaved],
  ['skipSilenceMinDuration', skipSilenceMinDuration],
  ['keyChat', keyChat],
  ['keyTimeline', keyTimeline],
  ['keyNotes', keyNotes],
  ['keyDoubt', keyDoubt],
  ['keyFullscreen', keyFullscreen],
  ['keyExit', keyExit],
];

const SHORTCUT_SANITIZE_DEFAULTS: Record<
  'keySpeedUp' | 'keySlowDown' | 'keyReset',
  [typeof keySpeedUp, string]
> = {
  keySpeedUp: [keySpeedUp, 'h'],
  keySlowDown: [keySlowDown, 'j'],
  keyReset: [keyReset, 'l'],
};

const CUSTOM_HANDLERS: Partial<Record<keyof PopupSettings, (val: unknown) => void>> = {
  preferredSpeed: (val) => {
    if (val !== undefined) {
      preferredSpeed.value =
        typeof val === 'number' && Number.isFinite(val)
          ? clamp(Math.round(val * 10) / 10, 0.5, 4.0)
          : DEFAULT_SETTINGS.preferredSpeed;
    }
  },
  preferredQuality: (val) => {
    preferredQuality.value = (val as VideoQuality) || DEFAULT_SETTINGS.preferredQuality;
  },
  snapPoints: (val) => {
    snapPoints.value = Array.isArray(val)
      ? sanitizeSnapPoints(val)
      : [...DEFAULT_SETTINGS.snapPoints];
  },
  keySlideViewer: (val) => {
    keySlideViewer.value = typeof val === 'string' ? val : DEFAULT_SETTINGS.keySlideViewer;
  },
  holdSpeedKey: (val) => {
    holdSpeedKey.value = sanitizeHoldSpeedKey(val);
  },
  timeDisplayMode: (val) => {
    timeDisplayMode.value = sanitizeTimeDisplayMode(val, DEFAULT_TIME_DISPLAY_MODE);
  },
  volumeBoosterLevel: (val) => {
    volumeBoosterLevel.value = sanitizeVolumeBoosterLevel(val, VOLUME_BOOSTER_DEFAULT);
  },
  thinProgressBarHeight: (val) => {
    thinProgressBarHeight.value = sanitizeThinBarHeight(val);
  },
  thinProgressBarColor: (val) => {
    thinProgressBarColor.value = sanitizeHexColor(val);
  },
  darkOverlayOpacity: (val) => {
    darkOverlayOpacity.value = sanitizeDarkOverlayOpacity(val);
  },
  installDate: (val) => {
    installDate.value = (val as number) || 0;
  },
  reviewPromptStatus: (val) => {
    reviewPromptStatus.value = (val as ReviewPromptStatus) || 'pending';
  },
  reviewPromptNextShowTime: (val) => {
    reviewPromptNextShowTime.value = (val as number) || 0;
  },
};

function sanitizeNullishSignalValue(key: keyof PopupSettings, raw: unknown): unknown {
  const fallback = DEFAULT_SETTINGS[key];
  if (typeof fallback === 'number') {
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  }
  if (typeof fallback === 'string') {
    return typeof raw === 'string' ? raw : fallback;
  }
  return raw ?? fallback;
}

function applyCustomPopupChange(key: keyof PopupSettings, val: unknown): void {
  const handler = CUSTOM_HANDLERS[key];
  if (handler) {
    handler(val);
  } else if (key in SHORTCUT_SANITIZE_DEFAULTS) {
    const [sig, fallback] =
      SHORTCUT_SANITIZE_DEFAULTS[key as keyof typeof SHORTCUT_SANITIZE_DEFAULTS];
    sig.value = sanitizeSpeedShortcut(val, fallback);
  }
}

let initPromise: Promise<void> | null = null;
let listenerRegistered = false;

/**
 * Loads all extension settings into reactive signals and subscribes once to live storage changes.
 */
export function initSettingsStore(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const s = await loadSettings();

    for (const [key, sig, defaultTrue] of BOOLEAN_SIGNALS) {
      sig.value = defaultTrue ? s[key] !== false : !!s[key];
    }
    for (const [key, sig] of NULLISH_SIGNALS) {
      sig.value = sanitizeNullishSignalValue(key, s[key]);
    }
    for (const key of [
      'preferredSpeed',
      'preferredQuality',
      'snapPoints',
      'keySlideViewer',
      'holdSpeedKey',
      'timeDisplayMode',
      'volumeBoosterLevel',
      'thinProgressBarHeight',
      'thinProgressBarColor',
      'darkOverlayOpacity',
      'installDate',
      'reviewPromptStatus',
      'reviewPromptNextShowTime',
    ] as const) {
      applyCustomPopupChange(key, s[key]);
    }

    const resolvedSpeedKeys = resolveSafeSpeedShortcuts(s, [
      keyChat.value,
      keyTimeline.value,
      keyNotes.value,
      keyDoubt.value,
      keyFullscreen.value,
      keyExit.value,
    ]);
    const shortcutCleanup: Partial<PopupSettings> = {};
    for (const k of ['keySpeedUp', 'keySlowDown', 'keyReset'] as const) {
      const sig = SHORTCUT_SANITIZE_DEFAULTS[k][0];
      sig.value = resolvedSpeedKeys[k];
      if (s[k] !== sig.value) shortcutCleanup[k] = sig.value;
    }
    if (Object.keys(shortcutCleanup).length > 0) {
      saveSettings(shortcutCleanup);
    }

    const resolvedHoldKey = resolveSafeHoldSpeedKey(holdSpeedKey.value, [
      resolvedSpeedKeys.keySpeedUp,
      resolvedSpeedKeys.keySlowDown,
      resolvedSpeedKeys.keyReset,
      keyChat.value,
      keyTimeline.value,
      keyNotes.value,
      keyDoubt.value,
      keyFullscreen.value,
      keyExit.value,
    ]);
    if (resolvedHoldKey !== holdSpeedKey.value) {
      holdSpeedKey.value = resolvedHoldKey;
      saveSettings({ holdSpeedKey: resolvedHoldKey });
    } else if (s.holdSpeedKey !== undefined && s.holdSpeedKey !== holdSpeedKey.value) {
      saveSettings({ holdSpeedKey: holdSpeedKey.value });
    }

    if (!listenerRegistered) {
      listenerRegistered = true;
      onSettingsChanged((changes) => {
        for (const [key, sig] of BOOLEAN_SIGNALS) {
          if (changes[key] !== undefined) {
            sig.value = !!changes[key];
          }
        }
        for (const [key, sig] of NULLISH_SIGNALS) {
          if (changes[key] !== undefined) {
            sig.value = sanitizeNullishSignalValue(key, changes[key]);
          }
        }
        for (const key of Object.keys(changes) as (keyof PopupSettings)[]) {
          if (changes[key] !== undefined) {
            applyCustomPopupChange(key, changes[key]);
          }
        }
      });
    }

    isLoading.value = false;
  })();

  return initPromise;
}
