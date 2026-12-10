import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Toggle } from '@shared/components/Toggle';
import { FeatureRow } from '@shared/components/FeatureRow';
import { Stepper } from '@shared/components/Stepper';
import { SelectDropdown } from '@shared/components/SelectDropdown';
import { ColorPicker } from '@shared/components/ColorPicker';
import { ShortcutInput } from '@shared/components/ShortcutInput';
import { CollapsibleSubOption } from '@shared/components/CollapsibleSubOption';
import { THIN_BAR_COLOR_PRESETS, THIN_BAR_MAX_HEIGHT, THIN_BAR_MIN_HEIGHT } from '@shared/colors';
import { saveSetting } from '@shared/storage';
import type { FinishTimeFormat, PopupSettings } from '@shared/types';
import {
  hideAskAI,
  hideDoubt,
  hideChat,
  hideNotes,
  hideNoteTimeline,
  hideTimeLine,
  hideTimeText,
  hideSetting,
  enableInstantHide,
  autoSkipPromoAds,
  blockRecordedPolls,
  enableSlideViewer,
  keySlideViewer,
  nativePdfViewer,
  lectureTimeEnabled,
  showFinishTime,
  finishTimeFormat,
  showLiveCatchUp,
  thinProgressBar,
  thinProgressBarAlwaysVisible,
  thinProgressBarHeight,
  thinProgressBarColor,
  keyChat,
  keyTimeline,
  keyNotes,
  keyDoubt,
  keyFullscreen,
  keyExit,
  enableFocusShortcuts,
  enableKeyChat,
  enableKeyTimeline,
  enableKeyNotes,
  enableKeyDoubt,
  enableKeyFullscreen,
  enableKeyExit,
  allowShortcutsWhenHidden,
  showShortcutAlerts,
  autoHideControls,
  autoHideDelay,
  autoHideWhenPaused,
  isPhoneMode,
  getReservedShortcutWarning,
  findConflictingShortcut,
} from '@popup/store';
import shared from '../../popupShared.module.css';
import styles from './FocusTab.module.css';

type BoolSignal = { value: boolean };
type StrSignal = { value: string };

function BoolFeatureRow({
  label,
  sublabel,
  badge,
  disabled,
  sig,
  settingKey,
  ariaLabel,
}: {
  label: string;
  sublabel?: string;
  badge?: string;
  disabled?: boolean;
  sig: BoolSignal;
  settingKey: keyof PopupSettings;
  ariaLabel?: string;
}) {
  return (
    <FeatureRow label={label} sublabel={sublabel} badge={badge} disabled={disabled}>
      <Toggle
        checked={sig.value}
        disabled={disabled}
        onChange={(v) => {
          sig.value = v;
          saveSetting(settingKey, v);
        }}
        ariaLabel={ariaLabel ?? `Toggle ${label}`}
      />
    </FeatureRow>
  );
}

const DISTRACTION_TOGGLES: Array<{
  label: string;
  sig: BoolSignal;
  settingKey: keyof PopupSettings;
}> = [
  { label: 'Instant Hide Button', sig: enableInstantHide, settingKey: 'enableInstantHide' },
  { label: 'Hide Live Chat', sig: hideChat, settingKey: 'hideChat' },
  { label: 'Hide Doubt Q&A', sig: hideDoubt, settingKey: 'hideDoubt' },
  { label: "Hide 'Ask AI'", sig: hideAskAI, settingKey: 'hideAskAI' },
  { label: 'Hide Study Notes', sig: hideNotes, settingKey: 'hideNotes' },
  { label: 'Hide Note Timeline', sig: hideNoteTimeline, settingKey: 'hideNoteTimeline' },
  { label: 'Hide Timeline Line', sig: hideTimeLine, settingKey: 'hideTimeLine' },
  { label: 'Hide Time Display', sig: hideTimeText, settingKey: 'hideTimeText' },
  { label: 'Hide Settings Icon', sig: hideSetting, settingKey: 'hideSetting' },
];

type FocusKeyType =
  'keyChat' | 'keyTimeline' | 'keyNotes' | 'keyDoubt' | 'keyFullscreen' | 'keyExit';

const FOCUS_SHORTCUT_ROWS: Array<{
  keyType: FocusKeyType;
  label: string;
  keySig: StrSignal;
  enableSig: BoolSignal;
  enableKey: keyof PopupSettings;
  hideSig?: BoolSignal;
  keyAria: string;
  toggleAria: string;
  defaultTitle: string;
  hiddenMsg?: string;
}> = [
  {
    keyType: 'keyChat',
    label: 'Live Chat',
    keySig: keyChat,
    enableSig: enableKeyChat,
    enableKey: 'enableKeyChat',
    hideSig: hideChat,
    keyAria: 'Live Chat Shortcut Key',
    toggleAria: 'Toggle Live Chat Shortcut',
    defaultTitle: 'Chat shortcut key (Backspace to clear)',
    hiddenMsg: 'Shortcut disabled because Live Chat is hidden',
  },
  {
    keyType: 'keyDoubt',
    label: 'Doubt Q&A',
    keySig: keyDoubt,
    enableSig: enableKeyDoubt,
    enableKey: 'enableKeyDoubt',
    hideSig: hideDoubt,
    keyAria: 'Doubt Shortcut Key',
    toggleAria: 'Toggle Doubt Q&A Shortcut',
    defaultTitle: 'Doubt shortcut key (Backspace to clear)',
    hiddenMsg: 'Shortcut disabled because Doubt Q&A is hidden',
  },
  {
    keyType: 'keyNotes',
    label: 'Study Notes',
    keySig: keyNotes,
    enableSig: enableKeyNotes,
    enableKey: 'enableKeyNotes',
    hideSig: hideNotes,
    keyAria: 'Study Notes Shortcut Key',
    toggleAria: 'Toggle Study Notes Shortcut',
    defaultTitle: 'Study Notes shortcut key (Backspace to clear)',
    hiddenMsg: 'Shortcut disabled because Study Notes is hidden',
  },
  {
    keyType: 'keyTimeline',
    label: 'Note Timeline',
    keySig: keyTimeline,
    enableSig: enableKeyTimeline,
    enableKey: 'enableKeyTimeline',
    hideSig: hideNoteTimeline,
    keyAria: 'Note Timeline Shortcut Key',
    toggleAria: 'Toggle Note Timeline Shortcut',
    defaultTitle: 'Note Timeline shortcut key (Backspace to clear)',
    hiddenMsg: 'Shortcut disabled because Note Timeline is hidden',
  },
  {
    keyType: 'keyFullscreen',
    label: 'Full Screen',
    keySig: keyFullscreen,
    enableSig: enableKeyFullscreen,
    enableKey: 'enableKeyFullscreen',
    keyAria: 'Full Screen Shortcut Key',
    toggleAria: 'Toggle Full Screen Shortcut',
    defaultTitle: 'Full Screen shortcut key (Backspace to clear)',
  },
  {
    keyType: 'keyExit',
    label: 'Quick Exit Class',
    keySig: keyExit,
    enableSig: enableKeyExit,
    enableKey: 'enableKeyExit',
    keyAria: 'Quick Exit Shortcut Key',
    toggleAria: 'Toggle Quick Exit Shortcut',
    defaultTitle: 'Quick Exit shortcut key (Backspace to clear)',
  },
];

const FINISH_TIME_FORMAT_OPTIONS = [
  { value: 'clock', label: 'Simple' },
  { value: 'full', label: 'Detailed' },
];

export function FocusTab() {
  const phoneBlocked = isPhoneMode.value;
  const desktopOnlyBadge = phoneBlocked ? 'Desktop / Tablet only' : undefined;

  return (
    <div class={shared.tabStack}>
      <section class={shared.sectionGroup} aria-label="Focus Lock Settings">
        <h2 class={shared.sectionTitle}>Focus Lock</h2>
        <div class={shared.settingsGroupCard}>
          <FeatureRow label="Strict Study Session">
            <span
              class={shared.removedText}
              title="This feature has been removed and might return in the future with better enhancements."
              aria-label="Strict Study Session has been removed"
              role="status"
              tabIndex={0}
            >
              Removed
            </span>
          </FeatureRow>
        </div>
      </section>

      <section class={shared.sectionGroup} aria-label="Auto-Hide Controls">
        <h2 class={shared.sectionTitle}>Auto-Hide Controls</h2>
        <div class={shared.settingsGroupCard}>
          <BoolFeatureRow
            label="Auto-Hide Controls & Cursor"
            sig={autoHideControls}
            settingKey="autoHideControls"
          />
          <CollapsibleSubOption isOpen={autoHideControls.value}>
            <div class={shared.featureConfigRow}>
              <span class={shared.configLabel}>Inactivity Delay</span>
              <Stepper
                className={shared.stepperCard}
                value={autoHideDelay.value}
                min={0.5}
                max={5.0}
                step={0.1}
                unit="s"
                onChange={(v) => {
                  autoHideDelay.value = v;
                  saveSetting('autoHideDelay', v);
                }}
              />
            </div>
            <BoolFeatureRow
              label="Also Hide When Paused"
              sig={autoHideWhenPaused}
              settingKey="autoHideWhenPaused"
            />
          </CollapsibleSubOption>
        </div>
      </section>

      <section class={shared.sectionGroup} aria-label="Distraction Cleaners">
        <h2 class={shared.sectionTitle}>Distraction Cleaners</h2>
        <div class={shared.settingsGroupCard}>
          {DISTRACTION_TOGGLES.map((item) => (
            <BoolFeatureRow
              key={item.settingKey}
              label={item.label}
              sig={item.sig}
              settingKey={item.settingKey}
            />
          ))}
        </div>
      </section>

      <section class={shared.sectionGroup} aria-label="Smart Lecture Tools">
        <h2 class={shared.sectionTitle}>Smart Lecture Tools</h2>
        <div class={shared.settingsGroupCard}>
          <BoolFeatureRow
            label="Auto-Skip Promo Ads"
            sig={autoSkipPromoAds}
            settingKey="autoSkipPromoAds"
          />
          <BoolFeatureRow
            label="Block Recorded Poll Popups"
            sig={blockRecordedPolls}
            settingKey="blockRecordedPolls"
          />
          <BoolFeatureRow
            label="Timeline Slide Viewer (Fullscreen)"
            badge={desktopOnlyBadge}
            disabled={phoneBlocked}
            sig={enableSlideViewer}
            settingKey="enableSlideViewer"
          />
          <CollapsibleSubOption isOpen={!phoneBlocked && enableSlideViewer.value}>
            <div class={shared.featureConfigRow}>
              <span class={shared.configLabel}>Current Slide in Fullscreen</span>
              <div class={styles.rowControls}>
                <span class={styles.modifierBadge}>Shift +</span>
                <ShortcutInput
                  className={styles.focusShortcutInput}
                  value={keySlideViewer.value}
                  onChange={(key) => {
                    keySlideViewer.value = key;
                    saveSetting('keySlideViewer', key);
                  }}
                  title="Shortcut to open current slide in fullscreen (default: T)"
                  ariaLabel="Current Slide in Fullscreen Shortcut Key"
                />
              </div>
            </div>
          </CollapsibleSubOption>
          <BoolFeatureRow
            label="Native Browser PDF Viewer"
            sublabel="Bypass PW PDF viewer & open notes directly in browser"
            sig={nativePdfViewer}
            settingKey="nativePdfViewer"
          />
          <FeatureRow label="Lecture Finish Time">
            <div class={styles.finishTimeControls}>
              <SelectDropdown
                size="sm"
                options={FINISH_TIME_FORMAT_OPTIONS}
                value={finishTimeFormat.value === 'full' ? 'full' : 'clock'}
                onChange={(val) => {
                  const format = val as FinishTimeFormat;
                  finishTimeFormat.value = format;
                  saveSetting('finishTimeFormat', format);
                }}
                ariaLabel="Lecture Finish Time Format"
              />
              <Toggle
                checked={lectureTimeEnabled.value}
                onChange={(v) => {
                  lectureTimeEnabled.value = v;
                  saveSetting('lectureTimeEnabled', v);
                  showFinishTime.value = v;
                  saveSetting('showFinishTime', v);
                  showLiveCatchUp.value = v;
                  saveSetting('showLiveCatchUp', v);
                }}
                ariaLabel="Toggle Lecture Finish Time"
              />
            </div>
          </FeatureRow>
          <BoolFeatureRow
            label="Thin Progress Bar"
            sublabel="Show a slim progress strip along the bottom of the video"
            sig={thinProgressBar}
            settingKey="thinProgressBar"
          />
          <CollapsibleSubOption isOpen={thinProgressBar.value}>
            <div class={shared.featureConfigRow}>
              <span class={shared.configLabel}>Always Keep Visible</span>
              <Toggle
                checked={thinProgressBarAlwaysVisible.value}
                onChange={(v) => {
                  thinProgressBarAlwaysVisible.value = v;
                  saveSetting('thinProgressBarAlwaysVisible', v);
                }}
                ariaLabel="Toggle Always Keep Thin Progress Bar Visible"
              />
            </div>
            <div class={shared.featureConfigRow}>
              <span class={shared.configLabel}>Bar Height</span>
              <Stepper
                className={shared.stepperCard}
                value={thinProgressBarHeight.value}
                min={THIN_BAR_MIN_HEIGHT}
                max={THIN_BAR_MAX_HEIGHT}
                step={1}
                unit="px"
                onChange={(v) => {
                  const rounded = Math.round(v);
                  thinProgressBarHeight.value = rounded;
                  saveSetting('thinProgressBarHeight', rounded);
                }}
              />
            </div>
            <div class={shared.featureConfigRow}>
              <span class={shared.configLabel}>Played Color</span>
              <ColorPicker
                size="sm"
                align="right"
                value={thinProgressBarColor.value}
                presets={THIN_BAR_COLOR_PRESETS}
                onChange={(hex) => {
                  thinProgressBarColor.value = hex;
                  saveSetting('thinProgressBarColor', hex);
                }}
              />
            </div>
          </CollapsibleSubOption>
        </div>
      </section>

      <ShortcutsSection />
    </div>
  );
}

function ShortcutsSection() {
  const phoneBlocked = isPhoneMode.value;
  const desktopOnlyBadge = phoneBlocked ? 'Desktop / Tablet only' : undefined;
  const [hotkeyNotice, setHotkeyNotice] = useState<{
    keyType: FocusKeyType;
    message: string;
  } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const clearNoticeTimer = () => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  };

  useEffect(() => () => clearNoticeTimer(), []);

  const showHotkeyNotice = (keyType: FocusKeyType, message: string | null) => {
    clearNoticeTimer();
    if (!message) {
      setHotkeyNotice(null);
      return;
    }
    setHotkeyNotice({ keyType, message });
    noticeTimerRef.current = window.setTimeout(() => {
      setHotkeyNotice(null);
      noticeTimerRef.current = null;
    }, 3600);
  };

  const validateKey = (keyType: FocusKeyType) => (candidateKey: string) => {
    const reservedWarning = getReservedShortcutWarning(candidateKey);
    if (reservedWarning) return reservedWarning;
    const conflict = findConflictingShortcut(keyType, candidateKey);
    if (conflict) return `"${candidateKey.toUpperCase()}" is already used by ${conflict}.`;
    return null;
  };

  return (
    <section class={shared.sectionGroup} aria-label="Keyboard Shortcuts">
      <h2 class={shared.sectionTitle}>Keyboard Shortcuts</h2>
      <div class={shared.settingsGroupCard}>
        <BoolFeatureRow
          label="Enable Keyboard Shortcuts"
          badge={desktopOnlyBadge}
          disabled={phoneBlocked}
          sig={enableFocusShortcuts}
          settingKey="enableFocusShortcuts"
        />

        <CollapsibleSubOption isOpen={!phoneBlocked && enableFocusShortcuts.value}>
          <div class={styles.shortcutsExpandBox}>
            <BoolFeatureRow
              label="Show On-Screen Shortcut Alerts"
              sig={showShortcutAlerts}
              settingKey="showShortcutAlerts"
            />
            <BoolFeatureRow
              label="Allow Shortcuts When Icon is Hidden"
              sig={allowShortcutsWhenHidden}
              settingKey="allowShortcutsWhenHidden"
            />

            {FOCUS_SHORTCUT_ROWS.map((row) => {
              const hiddenBlocked = row.hideSig
                ? row.hideSig.value && !allowShortcutsWhenHidden.value
                : false;
              const disabled = !row.enableSig.value || hiddenBlocked;
              const title = !row.enableSig.value
                ? 'Shortcut is toggled off'
                : hiddenBlocked && row.hiddenMsg
                  ? row.hiddenMsg
                  : row.defaultTitle;

              return (
                <Fragment key={row.keyType}>
                  <FeatureRow label={row.label}>
                    <div class={styles.rowControls}>
                      <ShortcutInput
                        value={row.keySig.value}
                        onChange={(v) => {
                          row.keySig.value = v;
                          saveSetting(row.keyType, v);
                        }}
                        disabled={disabled}
                        validate={validateKey(row.keyType)}
                        onNotice={(msg) => showHotkeyNotice(row.keyType, msg)}
                        className={styles.focusShortcutInput}
                        ariaLabel={row.keyAria}
                        title={title}
                      />
                      <Toggle
                        checked={row.enableSig.value}
                        onChange={(v) => {
                          row.enableSig.value = v;
                          saveSetting(row.enableKey, v);
                        }}
                        ariaLabel={row.toggleAria}
                      />
                    </div>
                  </FeatureRow>
                  {hotkeyNotice?.keyType === row.keyType && (
                    <div
                      class={`${shared.hotkeyNotice} ${styles.focusHotkeyNotice}`}
                      role="status"
                      aria-live="polite"
                    >
                      {hotkeyNotice.message}
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
        </CollapsibleSubOption>
      </div>
    </section>
  );
}
