import { THIN_BAR_DEFAULT_COLOR, THIN_BAR_DEFAULT_HEIGHT } from './colors';
import { DARK_OVERLAY_DEFAULT_OPACITY } from './overlay';
import { DEFAULT_TIME_DISPLAY_MODE, type TimeDisplayMode } from './time-display';

export type { TimeDisplayMode };

// ===== Theme & Format Types =====
export type ThemeMode = 'light' | 'dark';
export type ReviewPromptStatus = 'pending' | 'reviewed' | 'dismissed_permanently';
export type VideoQuality = 'auto' | '720p' | '480p' | '360p' | '240p';

// ===== Hide / Focus UI Settings =====
export interface HideSettings {
  hideAskAI: boolean;
  hideDoubt: boolean;
  hideChat: boolean;
  hideNotes: boolean;
  hideNoteTimeline: boolean;
  hideTimeLine: boolean;
  hideSetting: boolean;
  hidePlayPause: boolean;
  hideRewind: boolean;
  hideForward: boolean;
  hideVolume: boolean;
}

export const DEFAULT_HIDE_SETTINGS: HideSettings = {
  hideAskAI: false,
  hideDoubt: false,
  hideChat: false,
  hideNotes: false,
  hideNoteTimeline: false,
  hideTimeLine: false,
  hideSetting: false,
  hidePlayPause: false,
  hideRewind: false,
  hideForward: false,
  hideVolume: false,
};

export const HIDE_SETTING_KEYS = Object.keys(DEFAULT_HIDE_SETTINGS) as (keyof HideSettings)[];

// ===== All chrome.storage keys used by the popup =====
export interface PopupSettings extends HideSettings {
  // Speed controls
  videoSpeedEnabled: boolean;
  preferredSpeed: number;
  constantVideoQuality: boolean;
  preferredQuality: VideoQuality;
  snapPoints: number[]; // Array of 4 snap point values, e.g. [1.0, 1.5, 2.0, 2.5]

  // Focus toggles (hide UI & lecture tools on PW)
  enableInstantHide: boolean;
  autoSkipPromoAds: boolean;
  blockRecordedPolls: boolean;
  enableSlideViewer: boolean;
  keySlideViewer: string;
  nativePdfViewer: boolean;
  openDppInNewTab: boolean;
  pwDarkMode: boolean;

  // Shortcut & control settings
  enableHotkeys: boolean;
  speedScrollEnabled: boolean;
  volumeScrollEnabled: boolean;
  volumeScrollMouseStep: number;
  volumeScrollTrackpadStep: number;
  showVolumeBubble: boolean;
  volumeBubbleDelay: number;
  holdSpaceSpeedUp: boolean;
  holdSpaceSpeed: number;
  holdSpeedKey: string; // Key held to temporarily speed up; ' ' (Space) by default
  alwaysExpandWidget: boolean;
  timeDisplayEnabled: boolean;
  timeDisplayMode: TimeDisplayMode;
  thinProgressBar: boolean;
  thinProgressBarAlwaysVisible: boolean;
  thinProgressBarHeight: number;
  thinProgressBarColor: string;
  removeDarkOverlay: boolean;
  darkOverlayOpacity: number;
  keySpeedUp: string;
  keySlowDown: string;
  keyReset: string;
  autoPauseOnHide: boolean;

  // Focus shortcuts (Issue #14)
  enableFocusShortcuts: boolean;
  enableKeyChat: boolean;
  enableKeyTimeline: boolean;
  enableKeyNotes: boolean;
  enableKeyDoubt: boolean;
  enableKeyFullscreen: boolean;
  enableKeyExit: boolean;
  keyChat: string;
  keyTimeline: string;
  keyNotes: string;
  keyDoubt: string;
  keyFullscreen: string;
  keyExit: string;
  allowShortcutsWhenHidden: boolean;
  showShortcutAlerts: boolean;

  // Auto-hide controls & cursor (Issue #14)
  autoHideControls: boolean;
  autoHideDelay: number;
  autoHideWhenPaused: boolean;

  // Skip Silence settings
  skipSilenceEnabled: boolean;
  skipSilenceActive: boolean;
  skipSilenceSilenceSpeed: number;
  skipSilenceThreshold: number; // dB value, e.g. -40
  skipSilenceDynamicThreshold: boolean;
  skipSilenceMute: boolean;
  skipSilenceTimeSaved: number; // milliseconds
  skipSilenceMinDuration: number; // seconds, e.g. 0.5
  skipSilenceLowCpu: boolean;

  // Ear Protection setting (Issue #6)
  volumeBalancerEnabled: boolean;

  // Volume Booster settings
  volumeBoosterEnabled: boolean;
  volumeBoosterLevel: number; // Percentage: 100 to 500

  // Extension state
  extensionEnabled: boolean;
  themeMode: ThemeMode;
  showDashboardScrollbars: boolean;
  showPopupScrollbar: boolean;

  // Review prompt
  installDate: number; // Unix timestamp
  reviewPromptStatus: ReviewPromptStatus;
  reviewPromptNextShowTime: number; // Unix timestamp

  // First-time onboarding / refresh notice
  hasSeenRefreshPrompt: boolean;
}

// ===== Defaults matching existing popup behavior =====
export const DEFAULT_SETTINGS: PopupSettings = {
  ...DEFAULT_HIDE_SETTINGS,
  videoSpeedEnabled: true,
  preferredSpeed: 1.0,
  constantVideoQuality: true,
  preferredQuality: '720p',
  snapPoints: [1.0, 1.5, 2.0, 2.5],

  enableInstantHide: true,
  autoSkipPromoAds: false,
  blockRecordedPolls: false,
  enableSlideViewer: true,
  keySlideViewer: 't',
  nativePdfViewer: true,
  openDppInNewTab: true,
  pwDarkMode: false,

  enableHotkeys: false,
  speedScrollEnabled: true,
  volumeScrollEnabled: true,
  volumeScrollMouseStep: 5,
  volumeScrollTrackpadStep: 2,
  showVolumeBubble: true,
  volumeBubbleDelay: 0.4,
  holdSpaceSpeedUp: true,
  holdSpaceSpeed: 2.0,
  holdSpeedKey: ' ',
  alwaysExpandWidget: false,
  timeDisplayEnabled: true,
  timeDisplayMode: DEFAULT_TIME_DISPLAY_MODE,
  thinProgressBar: false,
  thinProgressBarAlwaysVisible: false,
  thinProgressBarHeight: THIN_BAR_DEFAULT_HEIGHT,
  thinProgressBarColor: THIN_BAR_DEFAULT_COLOR,
  removeDarkOverlay: false,
  darkOverlayOpacity: DARK_OVERLAY_DEFAULT_OPACITY,
  keySpeedUp: 'h',
  keySlowDown: 'j',
  keyReset: 'l',
  autoPauseOnHide: false,

  enableFocusShortcuts: false,
  enableKeyChat: true,
  enableKeyTimeline: true,
  enableKeyNotes: true,
  enableKeyDoubt: true,
  enableKeyFullscreen: true,
  enableKeyExit: true,
  keyChat: 'c',
  keyTimeline: 't',
  keyNotes: 'n',
  keyDoubt: 'd',
  keyFullscreen: 'f',
  keyExit: 'e',
  allowShortcutsWhenHidden: false,
  showShortcutAlerts: true,

  autoHideControls: false,
  autoHideDelay: 0.8,
  autoHideWhenPaused: false,

  skipSilenceEnabled: false,
  skipSilenceActive: false,
  skipSilenceSilenceSpeed: 6.0,
  skipSilenceThreshold: -40,
  skipSilenceDynamicThreshold: true,
  skipSilenceMute: false,
  skipSilenceTimeSaved: 0,
  skipSilenceMinDuration: 0.5,
  skipSilenceLowCpu: false,

  volumeBalancerEnabled: false,

  volumeBoosterEnabled: false,
  volumeBoosterLevel: 150,

  extensionEnabled: true,
  themeMode: 'dark',
  showDashboardScrollbars: true,
  showPopupScrollbar: true,

  installDate: 0,
  reviewPromptStatus: 'pending',
  reviewPromptNextShowTime: 0,
  hasSeenRefreshPrompt: false,
};

export const POPUP_ONLY_STORAGE_KEYS = new Set<string>([
  'showDashboardScrollbars',
  'showPopupScrollbar',
  'installDate',
  'reviewPromptStatus',
  'reviewPromptNextShowTime',
  'hasSeenRefreshPrompt',
]);

export const CONTENT_STORAGE_KEYS = Object.keys(DEFAULT_SETTINGS).filter(
  (k) => !POPUP_ONLY_STORAGE_KEYS.has(k),
);
