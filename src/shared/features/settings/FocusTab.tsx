import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Toggle } from '@shared/components/Toggle';
import { FeatureRow } from '@shared/components/FeatureRow';
import { Stepper } from '@shared/components/Stepper';
import { ShortcutInput } from '@shared/components/ShortcutInput';
import { CollapsibleSubOption } from '@shared/components/CollapsibleSubOption';
import { useIsAndroid } from '@shared/components/useIsAndroid';
import { saveSetting } from '@shared/storage';
import type { PopupSettings } from '@shared/types';
import {
  hideAskAI,
  hideDoubt,
  hideChat,
  hideNotes,
  hideNoteTimeline,
  hideTimeLine,
  hideSetting,
  hidePlayPause,
  hideRewind,
  hideForward,
  hideVolume,
  enableInstantHide,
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
  findConflictingShortcut,
} from '@shared/settingsStore';
import { BoolFeatureRow, type BoolSignal } from './BoolFeatureRow';
import type { SettingsTabProps } from './SpeedTab';
import shared from './settingsShared.module.css';
import styles from './FocusTab.module.css';

type StrSignal = { value: string };

const DISTRACTION_TOGGLES: Array<{
  label: string;
  sig: BoolSignal;
  settingKey: keyof PopupSettings;
  badge?: string;
  badgeTitle?: string;
}> = [
  { label: 'Instant Hide Button', sig: enableInstantHide, settingKey: 'enableInstantHide' },
  {
    label: "Hide 'Ask AI'",
    sig: hideAskAI,
    settingKey: 'hideAskAI',
    badge: 'Recommended',
    badgeTitle: 'Recommended: Removes the Ask AI button to keep the video player distraction-free.',
  },
  {
    label: 'Hide Settings Icon',
    sig: hideSetting,
    settingKey: 'hideSetting',
    badge: 'Recommended',
    badgeTitle:
      "Recommended: PW's settings menu usually isn't needed when you use the Speed Controls and Constant Video Quality.",
  },
  {
    label: 'Hide Study Notes',
    sig: hideNotes,
    settingKey: 'hideNotes',
    badge: 'Recommended',
    badgeTitle:
      'Recommended: Hides the Study Notes button during lectures to keep the player clean and focused.',
  },
  { label: 'Hide Live Chat', sig: hideChat, settingKey: 'hideChat' },
  { label: 'Hide Note Timeline', sig: hideNoteTimeline, settingKey: 'hideNoteTimeline' },
  { label: 'Hide Doubt Q&A', sig: hideDoubt, settingKey: 'hideDoubt' },
  { label: 'Hide Timeline Line', sig: hideTimeLine, settingKey: 'hideTimeLine' },
  { label: 'Hide Play / Pause', sig: hidePlayPause, settingKey: 'hidePlayPause' },
  { label: 'Hide Rewind 10s', sig: hideRewind, settingKey: 'hideRewind' },
  { label: 'Hide Fast Forward 10s', sig: hideForward, settingKey: 'hideForward' },
  { label: 'Hide Volume', sig: hideVolume, settingKey: 'hideVolume' },
];

type FocusKeyType =
  | 'keyChat'
  | 'keyTimeline'
  | 'keyNotes'
  | 'keyDoubt'
  | 'keyFullscreen'
  | 'keyExit';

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

export function FocusTab({ layout = 'popup' }: SettingsTabProps) {
  const isAndroid = useIsAndroid();
  const autoHideSection = (
    <section class={shared.sectionGroup} aria-label="Auto-Hide Controls">
      <h2 class={shared.sectionTitle}>Auto-Hide Controls</h2>
      <div class={shared.settingsGroupCard}>
        <BoolFeatureRow
          label="Auto-Hide Controls & Cursor"
          sig={autoHideControls}
          settingKey="autoHideControls"
          disabled={isAndroid}
          desktopOnly={isAndroid}
        />
        <CollapsibleSubOption isOpen={!isAndroid && autoHideControls.value}>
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
  );

  const distractionCleanersSection = (
    <section class={shared.sectionGroup} aria-label="Distraction Cleaners">
      <h2 class={shared.sectionTitle}>Distraction Cleaners</h2>
      <div class={shared.settingsGroupCard}>
        {DISTRACTION_TOGGLES.map((item) => (
          <BoolFeatureRow
            key={item.settingKey}
            label={item.label}
            sig={item.sig}
            settingKey={item.settingKey}
            badge={item.badge}
            badgeTitle={item.badgeTitle}
          />
        ))}
      </div>
    </section>
  );

  if (layout === 'dashboard') {
    return (
      <div class={shared.dashboardColumnsGrid}>
        <div class={shared.dashboardColumn}>
          {autoHideSection}
          {distractionCleanersSection}
        </div>
        <div class={shared.dashboardColumn}>
          <ShortcutsSection />
        </div>
      </div>
    );
  }

  return (
    <div class={shared.tabStack}>
      {autoHideSection}
      {distractionCleanersSection}
      <ShortcutsSection />
    </div>
  );
}

function ShortcutsSection() {
  const isAndroid = useIsAndroid();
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
          sig={enableFocusShortcuts}
          settingKey="enableFocusShortcuts"
          disabled={isAndroid}
          desktopOnly={isAndroid}
        />

        <CollapsibleSubOption isOpen={!isAndroid && enableFocusShortcuts.value}>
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
                    <div class={shared.rowControls}>
                      <ShortcutInput
                        value={row.keySig.value}
                        onChange={(v) => {
                          row.keySig.value = v;
                          saveSetting(row.keyType, v);
                        }}
                        disabled={disabled}
                        validate={validateKey(row.keyType)}
                        onNotice={(msg) => showHotkeyNotice(row.keyType, msg)}
                        className={shared.focusShortcutInput}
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
