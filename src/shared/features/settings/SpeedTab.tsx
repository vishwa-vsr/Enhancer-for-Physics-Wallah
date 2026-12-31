import { useState, useRef, useEffect } from 'preact/hooks';
import { Toggle } from '@shared/components/Toggle';
import { FeatureRow } from '@shared/components/FeatureRow';
import { Stepper } from '@shared/components/Stepper';
import { ShortcutInput } from '@shared/components/ShortcutInput';
import { SelectDropdown } from '@shared/components/SelectDropdown';
import { ColorPicker } from '@shared/components/ColorPicker';
import { CollapsibleSubOption } from '@shared/components/CollapsibleSubOption';
import { ResetIcon } from '@shared/components/ResetIcon';
import { useIsAndroid } from '@shared/components/useIsAndroid';
import { THIN_BAR_COLOR_PRESETS, THIN_BAR_MAX_HEIGHT, THIN_BAR_MIN_HEIGHT } from '@shared/colors';
import {
  DARK_OVERLAY_MAX_OPACITY,
  DARK_OVERLAY_MIN_OPACITY,
  DARK_OVERLAY_STEP,
} from '@shared/overlay';
import { saveSetting } from '@shared/storage';
import { TIME_DISPLAY_OPTIONS, type TimeDisplayMode } from '@shared/time-display';
import { clamp, sanitizeSnapPoints } from '@shared/utils';
import {
  videoSpeedEnabled,
  preferredSpeed,
  snapPoints,
  alwaysExpandWidget,
  enableHotkeys,
  speedScrollEnabled,
  volumeScrollEnabled,
  volumeScrollMouseStep,
  volumeScrollTrackpadStep,
  showVolumeBubble,
  volumeBubbleDelay,
  holdSpaceSpeedUp,
  holdSpaceSpeed,
  holdSpeedKey,
  formatHoldSpeedKey,
  sanitizeHoldSpeedKey,
  keySpeedUp,
  keySlowDown,
  keyReset,
  autoPauseOnHide,
  autoSkipPromoAds,
  blockRecordedPolls,
  enableSlideViewer,
  keySlideViewer,
  nativePdfViewer,
  openDppInNewTab,
  pwDarkMode,
  timeDisplayEnabled,
  timeDisplayMode,
  thinProgressBar,
  thinProgressBarAlwaysVisible,
  thinProgressBarHeight,
  thinProgressBarColor,
  removeDarkOverlay,
  darkOverlayOpacity,
  findConflictingShortcut,
} from '@shared/settingsStore';
import { BoolFeatureRow } from './BoolFeatureRow';
import shared from './settingsShared.module.css';
import styles from './SpeedTab.module.css';

export interface SettingsTabProps {
  layout?: 'popup' | 'dashboard';
}

// Segmented 4-point slider interpolation math
function speedToSliderPercent(speed: number, points: number[]): number {
  const pts = points.length === 4 ? points : [1.0, 1.5, 2.0, 2.5];
  const s = speed;
  if (s <= pts[0]) return 0;
  if (s >= pts[3]) return 100;
  if (s <= pts[1]) {
    const span = pts[1] - pts[0];
    const frac = span > 0 ? (s - pts[0]) / span : 0;
    return frac * (100 / 3);
  }
  if (s <= pts[2]) {
    const span = pts[2] - pts[1];
    const frac = span > 0 ? (s - pts[1]) / span : 0;
    return 100 / 3 + frac * (100 / 3);
  }
  const span = pts[3] - pts[2];
  const frac = span > 0 ? (s - pts[2]) / span : 0;
  return 200 / 3 + frac * (100 / 3);
}

function sliderPercentToSpeed(pct: number, points: number[]): number {
  const pts = points.length === 4 ? points : [1.0, 1.5, 2.0, 2.5];
  const p = Math.max(0, Math.min(100, pct));
  if (p <= 0) return pts[0];
  if (p >= 100) return pts[3];
  if (p <= 100 / 3) {
    const frac = p / (100 / 3);
    return pts[0] + frac * (pts[1] - pts[0]);
  }
  if (p <= 200 / 3) {
    const frac = (p - 100 / 3) / (100 / 3);
    return pts[1] + frac * (pts[2] - pts[1]);
  }
  const frac = (p - 200 / 3) / (100 / 3);
  return pts[2] + frac * (pts[3] - pts[2]);
}

function resolveSliderSpeed(
  pct: number,
  points: number[],
): { speed: number; snappedIndex: number | null } {
  const snapPercents = [0, 100 / 3, 200 / 3, 100];
  for (let i = 0; i < snapPercents.length; i++) {
    if (Math.abs(pct - snapPercents[i]) <= 2.0) {
      return { speed: points[i], snappedIndex: i };
    }
  }
  const raw = sliderPercentToSpeed(pct, points);
  return { speed: Math.round(raw * 10) / 10, snappedIndex: null };
}

type SpeedKeyType = 'keySpeedUp' | 'keySlowDown' | 'keyReset';

export function SpeedTab({ layout = 'popup' }: SettingsTabProps) {
  const isAndroid = useIsAndroid();
  const [editorOpen, setEditorOpen] = useState(false);
  const [hotkeyNotice, setHotkeyNotice] = useState<string | null>(null);
  const [holdKeyNotice, setHoldKeyNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const liveSaveTimerRef = useRef<number | null>(null);
  const holdNoticeTimerRef = useRef<number | null>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const speedValueRef = useRef<HTMLSpanElement>(null);
  const isDraggingRef = useRef(false);

  const pts = snapPoints.value;
  const speed = preferredSpeed.value;
  const percent = speedToSliderPercent(speed, pts);
  const [snapDrafts, setSnapDrafts] = useState<string[]>(() => pts.map((pt) => pt.toFixed(1)));
  const editingSnapIndexRef = useRef<number | null>(null);

  useEffect(() => {
    if (editingSnapIndexRef.current === null) {
      setSnapDrafts(pts.map((pt) => pt.toFixed(1)));
    }
  }, [pts]);

  useEffect(() => {
    if (sliderRef.current && !isDraggingRef.current) {
      sliderRef.current.value = String(Math.round(percent * 10));
    }
    if (speedValueRef.current && !isDraggingRef.current) {
      speedValueRef.current.textContent = `${speed.toFixed(1)}x`;
    }
  }, [percent, speed]);

  const clearNoticeTimer = () => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  };

  const clearLiveSaveTimer = () => {
    if (liveSaveTimerRef.current) {
      clearTimeout(liveSaveTimerRef.current);
      liveSaveTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearNoticeTimer();
      clearLiveSaveTimer();
      if (holdNoticeTimerRef.current) {
        clearTimeout(holdNoticeTimerRef.current);
        holdNoticeTimerRef.current = null;
      }
    };
  }, []);

  const showHotkeyNotice = (message: string | null) => {
    clearNoticeTimer();
    setHotkeyNotice(message);
    if (message) {
      noticeTimerRef.current = window.setTimeout(() => {
        setHotkeyNotice(null);
        noticeTimerRef.current = null;
      }, 3600);
    }
  };

  const showHoldKeyNotice = (message: string | null) => {
    if (holdNoticeTimerRef.current) {
      clearTimeout(holdNoticeTimerRef.current);
      holdNoticeTimerRef.current = null;
    }
    setHoldKeyNotice(message);
    if (message) {
      holdNoticeTimerRef.current = window.setTimeout(() => {
        setHoldKeyNotice(null);
        holdNoticeTimerRef.current = null;
      }, 3600);
    }
  };

  const toggleEditor = () => {
    setEditorOpen((prev) => !prev);
  };

  const scheduleLiveSpeedSave = (val: number) => {
    clearLiveSaveTimer();
    liveSaveTimerRef.current = window.setTimeout(() => {
      liveSaveTimerRef.current = null;
      saveSetting('preferredSpeed', val);
    }, 60);
  };

  const handleSliderInput = (e: Event) => {
    isDraggingRef.current = true;
    const target = e.target as HTMLInputElement;
    const pct = parseFloat(target.value) / 10;
    const { speed: resolved, snappedIndex } = resolveSliderSpeed(pct, pts);

    if (snappedIndex !== null) {
      const snapSliderVal = String(Math.round(tickPositions[snappedIndex] * 10));
      if (target.value !== snapSliderVal) {
        target.value = snapSliderVal;
      }
    }

    if (speedValueRef.current) {
      speedValueRef.current.textContent = `${resolved.toFixed(1)}x`;
    }
    if (preferredSpeed.value !== resolved) {
      preferredSpeed.value = resolved;
      scheduleLiveSpeedSave(resolved);
    }
  };

  const handleSliderChange = (e: Event) => {
    isDraggingRef.current = false;
    clearLiveSaveTimer();
    const target = e.target as HTMLInputElement;
    const pct = parseFloat(target.value) / 10;
    const { speed: finalVal } = resolveSliderSpeed(pct, pts);

    const finalPct = speedToSliderPercent(finalVal, pts);
    target.value = String(Math.round(finalPct * 10));
    preferredSpeed.value = finalVal;
    saveSetting('preferredSpeed', finalVal);
  };

  const resetSpeed = () => {
    preferredSpeed.value = 1.0;
    saveSetting('preferredSpeed', 1.0);
  };

  const handleSnapInput = (index: number, raw: string) => {
    // Allow free editing and Backspace to empty without mutating snap points mid-typing
    if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
    setSnapDrafts((prev) => {
      const next = [...prev];
      next[index] = raw;
      return next;
    });
  };

  const commitSnapDraft = (index: number) => {
    editingSnapIndexRef.current = null;
    const raw = (snapDrafts[index] ?? '').trim();
    const parsed = parseFloat(raw);
    if (!raw || isNaN(parsed)) {
      setSnapDrafts(pts.map((pt) => pt.toFixed(1)));
      return;
    }
    const newPts = [...pts];
    newPts[index] = parsed;
    const sanitized = sanitizeSnapPoints(newPts);
    snapPoints.value = sanitized;
    saveSetting('snapPoints', sanitized);
    setSnapDrafts(sanitized.map((pt) => pt.toFixed(1)));
  };

  const resetSnapDefaults = () => {
    editingSnapIndexRef.current = null;
    const defaults = [1.0, 1.5, 2.0, 2.5];
    snapPoints.value = defaults;
    saveSetting('snapPoints', defaults);
    setSnapDrafts(defaults.map((pt) => pt.toFixed(1)));
  };

  const validateSpeedKey = (keyType: SpeedKeyType) => (candidateKey: string) => {
    const conflict = findConflictingShortcut(keyType, candidateKey);
    if (conflict) return `"${candidateKey.toUpperCase()}" is already used by ${conflict}.`;
    return null;
  };

  const validateHoldKey = (candidateKey: string) => {
    if (candidateKey === ' ') return null;
    const conflict = findConflictingShortcut('holdSpeedKey', candidateKey);
    if (conflict) return `"${candidateKey.toUpperCase()}" is already used by ${conflict}.`;
    return null;
  };

  const tickPositions = [0, 100 / 3, 200 / 3, 100];
  const isVideoSpeedOn = videoSpeedEnabled.value;

  const toggleVideoSpeed = (next: boolean) => {
    videoSpeedEnabled.value = next;
    saveSetting('videoSpeedEnabled', next);
    if (!next) {
      setEditorOpen(false);
    }
  };

  const speedControlsSection = (
    <section class={shared.sectionGroup} aria-label="Speed Controls Settings">
      <h2 class={shared.sectionTitle}>Speed Controls</h2>
      <section class={`${styles.hudSection} ${!isVideoSpeedOn ? styles.hudSectionCollapsed : ''}`}>
        <div class={`${styles.hudHeader} ${!isVideoSpeedOn ? styles.hudHeaderCollapsed : ''}`}>
          <div class={styles.hudTitleGroup}>
            <label class={styles.hudTitle} onClick={() => toggleVideoSpeed(!isVideoSpeedOn)}>
              Video Speed
            </label>
            {isVideoSpeedOn && (
              <span ref={speedValueRef} class={styles.hudValue}>
                {speed.toFixed(1)}x
              </span>
            )}
          </div>
          <div class={styles.hudControlsGroup}>
            {isVideoSpeedOn && (
              <>
                <button
                  type="button"
                  class={shared.resetSpeedBtn}
                  onClick={resetSpeed}
                  title="Reset speed to 1.0x"
                  aria-label="Reset speed"
                >
                  <ResetIcon size={14} strokeWidth={2.2} className={shared.resetIcon} />
                </button>
                <button
                  type="button"
                  class={`${shared.settingsToggleBtn} ${editorOpen ? styles.settingsToggleBtnActive : ''}`}
                  onClick={toggleEditor}
                  aria-expanded={editorOpen ? 'true' : 'false'}
                  title="Customize Speed Snap Points"
                  aria-label="Customize Speed Snap Points"
                >
                  <svg
                    class={styles.settingsIcon}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                </button>
              </>
            )}
            <Toggle
              checked={isVideoSpeedOn}
              onChange={toggleVideoSpeed}
              ariaLabel="Toggle Video Speed"
            />
          </div>
        </div>

        <CollapsibleSubOption isOpen={isVideoSpeedOn} className={styles.hudBodyCollapsible}>
          <div class={styles.hudBodyInner}>
            <div class={styles.sliderWrapper}>
              <div class={shared.sliderTrackContainer}>
                <div class={shared.sliderTrackBar} />
                <div class={styles.snapDotsLayer} aria-hidden="true">
                  {pts.map((pt, i) => {
                    const isActiveSnap = Math.abs(speed - pt) < 0.06;
                    return (
                      <span
                        key={i}
                        class={`${styles.snapDot} ${isActiveSnap ? styles.snapDotActive : ''}`}
                        style={{ left: `${tickPositions[i]}%` }}
                      />
                    );
                  })}
                </div>
                <input
                  ref={sliderRef}
                  type="range"
                  min="0"
                  max="1000"
                  step="1"
                  defaultValue={String(Math.round(percent * 10))}
                  onInput={handleSliderInput}
                  onChange={handleSliderChange}
                  onPointerUp={() => {
                    isDraggingRef.current = false;
                  }}
                  onPointerCancel={() => {
                    isDraggingRef.current = false;
                    clearLiveSaveTimer();
                  }}
                  onBlur={() => {
                    isDraggingRef.current = false;
                  }}
                  class={shared.rangeSlider}
                  aria-label="Playback Speed Slider"
                />
              </div>
              <div class={styles.ticksRow}>
                {pts.map((pt, i) => {
                  const isActiveSnap = Math.abs(speed - pt) < 0.06;
                  return (
                    <span
                      key={i}
                      class={`${styles.tickLabel} ${isActiveSnap ? styles.tickLabelActive : ''}`}
                      style={{ left: `${tickPositions[i]}%` }}
                      onClick={() => {
                        preferredSpeed.value = pt;
                        saveSetting('preferredSpeed', pt);
                      }}
                    >
                      {pt.toFixed(1).replace(/\.0$/, '')}x
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Snap Points Collapsible Editor with Smooth 2-way Animation */}
            <CollapsibleSubOption isOpen={editorOpen} variant="hud">
              <div class={styles.presetsEditorSection}>
                <div class={styles.presetEditorHeader}>
                  <span class={styles.presetEditorTitle}>Edit Snap Points</span>
                  <button
                    type="button"
                    class={styles.snapResetDefaultsBtn}
                    onClick={resetSnapDefaults}
                    title="Reset Snap Points to 1.0x, 1.5x, 2.0x, 2.5x"
                  >
                    <ResetIcon size={11} strokeWidth={2.2} />
                    Reset
                  </button>
                </div>
                <div class={styles.presetsEditorGrid}>
                  {pts.map((_pt, i) => (
                    <div key={i} class={styles.presetEditBox}>
                      <span class={styles.presetLabel}>Pt {i + 1}</span>
                      <div class={styles.snapInputWrapper}>
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          spellcheck={false}
                          value={snapDrafts[i] ?? ''}
                          class={styles.snapEditInput}
                          aria-label={`Snap point ${i + 1} speed`}
                          onFocus={() => {
                            editingSnapIndexRef.current = i;
                          }}
                          onInput={(e) =>
                            handleSnapInput(i, (e.target as HTMLInputElement).value)
                          }
                          onBlur={() => {
                            if (editingSnapIndexRef.current !== i) return;
                            commitSnapDraft(i);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.isComposing) {
                              e.preventDefault();
                              commitSnapDraft(i);
                              (e.target as HTMLInputElement).blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              editingSnapIndexRef.current = null;
                              setSnapDrafts(pts.map((pt) => pt.toFixed(1)));
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                        />
                        <span class={styles.snapUnit}>x</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </CollapsibleSubOption>

            {/* Direct Speed Bar Rows */}
            <div class={styles.hudFooterRow}>
              <label
                class={styles.hudFooterTitle}
                onClick={() => {
                  alwaysExpandWidget.value = !alwaysExpandWidget.value;
                  saveSetting('alwaysExpandWidget', alwaysExpandWidget.value);
                }}
              >
                Always Expand Speed Bar
              </label>
              <Toggle
                checked={alwaysExpandWidget.value}
                onChange={(v) => {
                  alwaysExpandWidget.value = v;
                  saveSetting('alwaysExpandWidget', v);
                }}
                ariaLabel="Toggle Always Expand Speed Bar"
              />
            </div>

            <div
              class={`${styles.hudFooterRow} ${isAndroid ? styles.hudFooterRowDisabled : ''}`}
              aria-disabled={isAndroid ? 'true' : undefined}
            >
              <label
                class={styles.hudFooterTitle}
                onClick={
                  isAndroid
                    ? undefined
                    : () => {
                        speedScrollEnabled.value = !speedScrollEnabled.value;
                        saveSetting('speedScrollEnabled', speedScrollEnabled.value);
                      }
                }
              >
                Scroll to Adjust Speed
              </label>
              <div class={shared.rowControls}>
                {isAndroid && <span class={styles.desktopOnlyBadge}>Desktop only</span>}
                <Toggle
                  checked={isAndroid ? false : speedScrollEnabled.value}
                  disabled={isAndroid}
                  onChange={(v) => {
                    if (isAndroid) return;
                    speedScrollEnabled.value = v;
                    saveSetting('speedScrollEnabled', v);
                  }}
                  ariaLabel="Toggle Scroll to Adjust Speed"
                />
              </div>
            </div>
          </div>
        </CollapsibleSubOption>

        <div class={styles.hudExtras}>
          <div class={shared.settingRowGroup}>
            <FeatureRow
              label="Speed Keyboard Shortcuts"
              disabled={isAndroid}
              desktopOnly={isAndroid}
            >
              <Toggle
                checked={isAndroid ? false : enableHotkeys.value}
                disabled={isAndroid}
                onChange={(v) => {
                  if (isAndroid) return;
                  enableHotkeys.value = v;
                  saveSetting('enableHotkeys', v);
                }}
                ariaLabel="Toggle Speed Keyboard Shortcuts"
              />
            </FeatureRow>
            <CollapsibleSubOption isOpen={!isAndroid && enableHotkeys.value}>
              <div class={styles.hotkeysEditor}>
                <div class={styles.inputRow}>
                  <span class={styles.inputLabel}>Speed Up</span>
                  <ShortcutInput
                    value={keySpeedUp.value}
                    onChange={(v) => {
                      keySpeedUp.value = v;
                      saveSetting('keySpeedUp', v);
                    }}
                    validate={validateSpeedKey('keySpeedUp')}
                    onNotice={showHotkeyNotice}
                    title="Speed Up shortcut key (Backspace to clear, default: H)"
                    ariaLabel="Speed Up Hotkey"
                  />
                </div>
                <div class={styles.inputRow}>
                  <span class={styles.inputLabel}>Slow Down</span>
                  <ShortcutInput
                    value={keySlowDown.value}
                    onChange={(v) => {
                      keySlowDown.value = v;
                      saveSetting('keySlowDown', v);
                    }}
                    validate={validateSpeedKey('keySlowDown')}
                    onNotice={showHotkeyNotice}
                    title="Slow Down shortcut key (Backspace to clear, default: J)"
                    ariaLabel="Slow Down Hotkey"
                  />
                </div>
                <div class={styles.inputRow}>
                  <span class={styles.inputLabel}>Reset Speed</span>
                  <ShortcutInput
                    value={keyReset.value}
                    onChange={(v) => {
                      keyReset.value = v;
                      saveSetting('keyReset', v);
                    }}
                    validate={validateSpeedKey('keyReset')}
                    onNotice={showHotkeyNotice}
                    title="Reset Speed shortcut key (Backspace to clear, default: L)"
                    ariaLabel="Reset Speed Hotkey"
                  />
                </div>
              </div>
              {hotkeyNotice && (
                <div class={shared.hotkeyNotice} role="status" aria-live="polite">
                  {hotkeyNotice}
                </div>
              )}
            </CollapsibleSubOption>
          </div>

          <div class={shared.settingRowGroup}>
            <FeatureRow
              label={`Hold ${formatHoldSpeedKey(holdSpeedKey.value)} to Speed Up`}
              disabled={isAndroid}
              desktopOnly={isAndroid}
            >
              <Toggle
                checked={isAndroid ? false : holdSpaceSpeedUp.value}
                disabled={isAndroid}
                onChange={(v) => {
                  if (isAndroid) return;
                  holdSpaceSpeedUp.value = v;
                  saveSetting('holdSpaceSpeedUp', v);
                }}
                ariaLabel="Toggle Hold to Speed Up"
              />
            </FeatureRow>
            <CollapsibleSubOption isOpen={!isAndroid && holdSpaceSpeedUp.value}>
              <div class={shared.featureConfigRow}>
                <span class={shared.configLabel}>Hold Key</span>
                <div class={styles.holdKeyInputWrap}>
                  <ShortcutInput
                    value={holdSpeedKey.value}
                    allowSpace
                    onChange={(v) => {
                      const next = sanitizeHoldSpeedKey(v);
                      holdSpeedKey.value = next;
                      saveSetting('holdSpeedKey', next);
                    }}
                    validate={validateHoldKey}
                    onNotice={showHoldKeyNotice}
                    title="Key to hold for temporary speed boost (Backspace resets to Space, default: Space)"
                    ariaLabel="Hold to Speed Up Key"
                  />
                </div>
              </div>
              {holdKeyNotice && (
                <div class={shared.hotkeyNotice} role="status" aria-live="polite">
                  {holdKeyNotice}
                </div>
              )}
              <div class={shared.featureConfigRow}>
                <span class={shared.configLabel}>Speed Up Rate</span>
                <Stepper
                  className={shared.stepperCard}
                  value={holdSpaceSpeed.value}
                  min={1.1}
                  max={4.0}
                  step={0.1}
                  unit="x"
                  onChange={(v) => {
                    holdSpaceSpeed.value = v;
                    saveSetting('holdSpaceSpeed', v);
                  }}
                />
              </div>
            </CollapsibleSubOption>
          </div>
        </div>
      </section>
    </section>
  );

  const extraControlsSection = (
    <section class={shared.sectionGroup} aria-label="Extra Controls">
      <h2 class={shared.sectionTitle}>Extra Controls</h2>
      <div class={shared.settingsGroupCard}>
        <BoolFeatureRow
          label="Auto-pause on Tab Switch"
          sig={autoPauseOnHide}
          settingKey="autoPauseOnHide"
        />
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
        <div class={shared.settingRowGroup}>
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
        <div class={shared.settingRowGroup}>
          <BoolFeatureRow
            label="Remove Dark Overlay"
            sublabel="Adjust how dark the video edges look when controls show"
            badge="New"
            sig={removeDarkOverlay}
            settingKey="removeDarkOverlay"
          />
          <CollapsibleSubOption isOpen={removeDarkOverlay.value}>
            <div class={shared.featureConfigRow}>
              <span class={shared.configLabel}>Overlay Darkness</span>
              <Stepper
                className={shared.stepperCard}
                value={darkOverlayOpacity.value}
                min={DARK_OVERLAY_MIN_OPACITY}
                max={DARK_OVERLAY_MAX_OPACITY}
                step={DARK_OVERLAY_STEP}
                unit="%"
                onChange={(v) => {
                  const rounded = Math.round(v);
                  darkOverlayOpacity.value = rounded;
                  saveSetting('darkOverlayOpacity', rounded);
                }}
              />
            </div>
          </CollapsibleSubOption>
        </div>
      </div>
    </section>
  );

  const smartLectureToolsSection = (
    <section class={shared.sectionGroup} aria-label="Smart Lecture Tools">
      <h2 class={shared.sectionTitle}>Smart Lecture Tools</h2>
      <div class={shared.settingsGroupCard}>
        <BoolFeatureRow
          label="Timeline Slide Viewer (Fullscreen)"
          sig={enableSlideViewer}
          settingKey="enableSlideViewer"
          disabled={isAndroid}
          desktopOnly={isAndroid}
        />
        <CollapsibleSubOption isOpen={!isAndroid && enableSlideViewer.value}>
          <div class={shared.featureConfigRow}>
            <span class={shared.configLabel}>Current Slide in Fullscreen</span>
            <div class={shared.rowControls}>
              <span class={styles.modifierBadge}>Shift +</span>
              <ShortcutInput
                className={shared.focusShortcutInput}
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
        <FeatureRow label="Time Display">
          <div class={shared.rowControls}>
            <SelectDropdown
              size="sm"
              options={TIME_DISPLAY_OPTIONS}
              value={timeDisplayMode.value}
              disabled={!timeDisplayEnabled.value}
              onChange={(val) => {
                const mode = val as TimeDisplayMode;
                timeDisplayMode.value = mode;
                saveSetting('timeDisplayMode', mode);
              }}
              ariaLabel="Time Display Mode"
            />
            <Toggle
              checked={timeDisplayEnabled.value}
              onChange={(v) => {
                timeDisplayEnabled.value = v;
                saveSetting('timeDisplayEnabled', v);
              }}
              ariaLabel="Toggle Time Display"
            />
          </div>
        </FeatureRow>
        <div class={shared.settingRowGroup}>
          <BoolFeatureRow
            label="Scroll to Adjust Volume"
            sig={volumeScrollEnabled}
            settingKey="volumeScrollEnabled"
            disabled={isAndroid}
            desktopOnly={isAndroid}
          />
          <CollapsibleSubOption isOpen={!isAndroid && volumeScrollEnabled.value}>
            <div class={shared.featureConfigRow}>
              <span class={shared.configLabel}>Mouse Sensy</span>
              <Stepper
                className={shared.stepperCard}
                value={volumeScrollMouseStep.value}
                min={1}
                max={30}
                step={1}
                unit=""
                onChange={(v) => {
                  const clamped = clamp(Math.round(v), 1, 30);
                  volumeScrollMouseStep.value = clamped;
                  saveSetting('volumeScrollMouseStep', clamped);
                }}
              />
            </div>
            <div class={shared.featureConfigRow}>
              <span class={shared.configLabel}>Trackpad Sensy</span>
              <Stepper
                className={shared.stepperCard}
                value={volumeScrollTrackpadStep.value}
                min={1}
                max={10}
                step={1}
                unit=""
                onChange={(v) => {
                  const clamped = clamp(Math.round(v), 1, 10);
                  volumeScrollTrackpadStep.value = clamped;
                  saveSetting('volumeScrollTrackpadStep', clamped);
                }}
              />
            </div>
            <div class={shared.featureConfigRow}>
              <label
                class={shared.configLabel}
                style={{ cursor: 'pointer', userSelect: 'none' }}
                onClick={() => {
                  showVolumeBubble.value = !showVolumeBubble.value;
                  saveSetting('showVolumeBubble', showVolumeBubble.value);
                }}
              >
                Show Volume Bubble
              </label>
              <Toggle
                checked={showVolumeBubble.value}
                onChange={(v) => {
                  showVolumeBubble.value = v;
                  saveSetting('showVolumeBubble', v);
                }}
                ariaLabel="Toggle Show Volume Bubble"
              />
            </div>
            <CollapsibleSubOption isOpen={showVolumeBubble.value}>
              <div class={shared.featureConfigRow}>
                <span class={shared.configLabel}>Disappear Delay</span>
                <Stepper
                  className={shared.stepperCard}
                  value={volumeBubbleDelay.value}
                  min={0.2}
                  max={2.0}
                  step={0.1}
                  unit="s"
                  onChange={(v) => {
                    const clamped = Math.round(v * 10) / 10;
                    volumeBubbleDelay.value = clamped;
                    saveSetting('volumeBubbleDelay', clamped);
                  }}
                />
              </div>
            </CollapsibleSubOption>
          </CollapsibleSubOption>
        </div>
      </div>
    </section>
  );

  const pwToolsSection = (
    <section class={shared.sectionGroup} aria-label="PW Tools">
      <h2 class={shared.sectionTitle}>PW Tools</h2>
      <div class={shared.settingsGroupCard}>
        <BoolFeatureRow
          label="Native Browser PDF Viewer"
          sublabel="Bypass PW PDF viewer & open notes directly in browser"
          sig={nativePdfViewer}
          settingKey="nativePdfViewer"
        />
        <BoolFeatureRow
          label="Open DPP in New Tab"
          badge="New"
          sig={openDppInNewTab}
          settingKey="openDppInNewTab"
        />
        <BoolFeatureRow
          label="PW Dark Mode"
          badge="Beta"
          sig={pwDarkMode}
          settingKey="pwDarkMode"
        />
      </div>
    </section>
  );

  if (layout === 'dashboard') {
    return (
      <div class={shared.dashboardColumnsGrid}>
        <div class={shared.dashboardColumn}>
          {speedControlsSection}
          {pwToolsSection}
        </div>
        <div class={shared.dashboardColumn}>
          {smartLectureToolsSection}
          {extraControlsSection}
        </div>
      </div>
    );
  }

  return (
    <div class={shared.tabStack}>
      {speedControlsSection}
      {smartLectureToolsSection}
      {pwToolsSection}
      {extraControlsSection}
    </div>
  );
}
