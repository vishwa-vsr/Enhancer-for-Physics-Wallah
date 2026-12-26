import { Toggle } from '@shared/components/Toggle';
import { FeatureRow } from '@shared/components/FeatureRow';
import { Stepper } from '@shared/components/Stepper';
import { SelectDropdown } from '@shared/components/SelectDropdown';
import { CollapsibleSubOption } from '@shared/components/CollapsibleSubOption';
import { ResetIcon } from '@shared/components/ResetIcon';
import { saveSetting } from '@shared/storage';
import {
  VOLUME_BOOSTER_MAX,
  VOLUME_BOOSTER_MIN,
  VOLUME_BOOSTER_STEP,
  VOLUME_BOOSTER_WARNING_THRESHOLD,
  sanitizeVolumeBoosterLevel,
} from '@shared/audio';
import type { PopupSettings, VideoQuality } from '@shared/types';
import { formatTimeSaved } from '@shared/utils';
import {
  skipSilenceEnabled,
  skipSilenceSilenceSpeed,
  skipSilenceThreshold,
  skipSilenceDynamicThreshold,
  skipSilenceMute,
  skipSilenceTimeSaved,
  skipSilenceMinDuration,
  skipSilenceLowCpu,
  constantVideoQuality,
  preferredQuality,
  skipSilenceActive,
  volumeBalancerEnabled,
  volumeBoosterEnabled,
  volumeBoosterLevel,
} from '@shared/settingsStore';
import type { SettingsTabProps } from './SpeedTab';
import shared from './settingsShared.module.css';
import styles from './SilenceTab.module.css';

const VIDEO_QUALITY_OPTIONS = [
  { value: '720p', label: '720p (High)' },
  { value: '480p', label: '480p (Standard)' },
  { value: '360p', label: '360p (Medium)' },
  { value: '240p', label: '240p (Data Saver)' },
  { value: 'auto', label: 'Auto (PW Default)' },
];

const BOOSTER_MARKERS = [100, 200, 300, 400, 500];

function boosterLevelToPercent(level: number): number {
  return ((level - VOLUME_BOOSTER_MIN) / (VOLUME_BOOSTER_MAX - VOLUME_BOOSTER_MIN)) * 100;
}

function SubToggleRow({
  label,
  sig,
  settingKey,
  ariaLabel,
}: {
  label: string;
  sig: { value: boolean };
  settingKey: keyof PopupSettings;
  ariaLabel: string;
}) {
  return (
    <div class={shared.featureConfigRow}>
      <label
        class={shared.configLabel}
        style={{ cursor: 'pointer', userSelect: 'none' }}
        onClick={() => {
          const nextVal = !sig.value;
          sig.value = nextVal;
          saveSetting(settingKey, nextVal);
        }}
      >
        {label}
      </label>
      <Toggle
        checked={sig.value}
        onChange={(val) => {
          sig.value = val;
          saveSetting(settingKey, val);
        }}
        ariaLabel={ariaLabel}
      />
    </div>
  );
}

export function SilenceTab({ layout = 'popup' }: SettingsTabProps) {
  const handleResetTimeSaved = () => {
    skipSilenceTimeSaved.value = 0;
    saveSetting('skipSilenceTimeSaved', 0);
  };

  const applyVolumeBoostLevel = (rawLevel: number) => {
    const sanitized = sanitizeVolumeBoosterLevel(rawLevel, VOLUME_BOOSTER_MIN);
    if (volumeBoosterLevel.value === sanitized) return;
    volumeBoosterLevel.value = sanitized;
    saveSetting('volumeBoosterLevel', sanitized);
  };

  const handleToggleVolumeBooster = (val: boolean) => {
    volumeBoosterEnabled.value = val;
    saveSetting('volumeBoosterEnabled', val);
  };

  const videoQualitySection = (
    <section class={shared.sectionGroup} aria-label="Video Quality Settings">
      <h2 class={shared.sectionTitle}>Video Quality</h2>
      <div class={shared.settingsGroupCard}>
        <FeatureRow label="Constant Video Quality">
          <Toggle
            checked={constantVideoQuality.value}
            onChange={(val) => {
              constantVideoQuality.value = val;
              saveSetting('constantVideoQuality', val);
            }}
            ariaLabel="Toggle Constant Video Quality"
          />
        </FeatureRow>

        <CollapsibleSubOption isOpen={constantVideoQuality.value}>
          <div class={shared.featureConfigRow}>
            <span class={shared.configLabel}>Default Video Quality</span>
            <SelectDropdown
              size="sm"
              options={VIDEO_QUALITY_OPTIONS}
              value={preferredQuality.value}
              onChange={(val) => {
                const quality = val as VideoQuality;
                preferredQuality.value = quality;
                saveSetting('preferredQuality', quality);
              }}
              ariaLabel="Default Video Quality"
            />
          </div>
        </CollapsibleSubOption>
      </div>
    </section>
  );

  const audioSection = (
    <section class={shared.sectionGroup} aria-label="Audio Settings">
      <h2 class={shared.sectionTitle}>Audio</h2>
      <div class={shared.settingsGroupCard}>
        <FeatureRow label="Enable Ear Protection" sublabel="Stops sudden loud shouting">
          <Toggle
            checked={volumeBalancerEnabled.value}
            onChange={(val) => {
              volumeBalancerEnabled.value = val;
              saveSetting('volumeBalancerEnabled', val);
            }}
            ariaLabel="Toggle Ear Protection"
          />
        </FeatureRow>

        <div class={shared.settingRowGroup}>
          <div class={styles.boosterHeader}>
            <div class={styles.boosterTitleGroup}>
              <label
                class={styles.boosterTitle}
                onClick={() => handleToggleVolumeBooster(!volumeBoosterEnabled.value)}
              >
                Volume Booster
              </label>
              {volumeBoosterEnabled.value ? (
                <span
                  class={`${styles.boosterValue} ${
                    volumeBoosterLevel.value > VOLUME_BOOSTER_WARNING_THRESHOLD
                      ? styles.boosterValueWarning
                      : ''
                  }`}
                >
                  {volumeBoosterLevel.value}%
                </span>
              ) : (
                <span class={styles.boosterSublabel}>Amplify quiet lectures up to 500%</span>
              )}
            </div>
            <div class={styles.boosterControlsGroup}>
              {volumeBoosterEnabled.value && (
                <button
                  type="button"
                  class={shared.resetSpeedBtn}
                  onClick={() => applyVolumeBoostLevel(VOLUME_BOOSTER_MIN)}
                  title="Reset volume boost to 100%"
                  aria-label="Reset volume boost"
                >
                  <ResetIcon size={14} strokeWidth={2.2} className={shared.resetIcon} />
                </button>
              )}
              <Toggle
                checked={volumeBoosterEnabled.value}
                onChange={handleToggleVolumeBooster}
                ariaLabel="Toggle Volume Booster"
              />
            </div>
          </div>

          <CollapsibleSubOption isOpen={volumeBoosterEnabled.value}>
            <div class={styles.boosterSliderPanel}>
              <div class={styles.boosterSliderWrapper}>
                <div class={shared.sliderTrackContainer}>
                  <div class={shared.sliderTrackBar} />
                  <div class={styles.boosterDotsLayer} aria-hidden="true">
                    {BOOSTER_MARKERS.map((marker) => {
                      const isActive = volumeBoosterLevel.value === marker;
                      return (
                        <span
                          key={marker}
                          class={`${styles.boosterDot} ${isActive ? styles.boosterDotActive : ''}`}
                          style={{ left: `${boosterLevelToPercent(marker)}%` }}
                        />
                      );
                    })}
                  </div>
                  <input
                    type="range"
                    class={shared.rangeSlider}
                    min={VOLUME_BOOSTER_MIN}
                    max={VOLUME_BOOSTER_MAX}
                    step={VOLUME_BOOSTER_STEP}
                    value={volumeBoosterLevel.value}
                    onInput={(e) => {
                      applyVolumeBoostLevel(Number((e.target as HTMLInputElement).value));
                    }}
                    onChange={(e) => {
                      applyVolumeBoostLevel(Number((e.target as HTMLInputElement).value));
                    }}
                    aria-label="Volume Booster Slider"
                    aria-valuetext={`${volumeBoosterLevel.value}%`}
                  />
                </div>
                <div class={styles.boosterTicksRow}>
                  {BOOSTER_MARKERS.map((marker, i) => {
                    const isActive = volumeBoosterLevel.value === marker;
                    const edgeClass =
                      i === 0
                        ? styles.boosterTickStart
                        : i === BOOSTER_MARKERS.length - 1
                          ? styles.boosterTickEnd
                          : '';
                    return (
                      <button
                        key={marker}
                        type="button"
                        class={`${styles.boosterTickLabel} ${edgeClass} ${
                          isActive ? styles.boosterTickLabelActive : ''
                        }`}
                        style={{ left: `${boosterLevelToPercent(marker)}%` }}
                        onClick={() => applyVolumeBoostLevel(marker)}
                      >
                        {marker}%
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {volumeBoosterLevel.value > VOLUME_BOOSTER_WARNING_THRESHOLD && (
              <div
                class={`${shared.hotkeyNotice} ${styles.boosterWarningRow}`}
                role="status"
                aria-live="polite"
              >
                High boost levels may sound harsh or distort on small speakers.
              </div>
            )}
          </CollapsibleSubOption>
        </div>
      </div>
    </section>
  );

  const skipSilenceSection = (
    <section class={shared.sectionGroup} aria-label="Skip Silence Settings">
      <h2 class={shared.sectionTitle}>Skip Silence</h2>

      <div class={shared.settingsGroupCard}>
        <FeatureRow label="Enable Skip Silence">
          <Toggle
            checked={skipSilenceEnabled.value}
            onChange={(val) => {
              skipSilenceEnabled.value = val;
              saveSetting('skipSilenceEnabled', val);
              skipSilenceActive.value = false;
              saveSetting('skipSilenceActive', false);
            }}
            ariaLabel="Toggle Skip Silence"
          />
        </FeatureRow>

        <CollapsibleSubOption isOpen={skipSilenceEnabled.value}>
          <div class={shared.featureConfigRow}>
            <span class={shared.configLabel}>Silence Speed</span>
            <Stepper
              className={shared.stepperCard}
              value={skipSilenceSilenceSpeed.value}
              min={1.5}
              max={16.0}
              step={0.5}
              unit="x"
              onChange={(val) => {
                skipSilenceSilenceSpeed.value = val;
                saveSetting('skipSilenceSilenceSpeed', val);
              }}
            />
          </div>

          <SubToggleRow
            label="Auto Noise Calibration"
            sig={skipSilenceDynamicThreshold}
            settingKey="skipSilenceDynamicThreshold"
            ariaLabel="Toggle Auto Noise Calibration"
          />

          <CollapsibleSubOption isOpen={!skipSilenceDynamicThreshold.value}>
            <div class={shared.settingRowGroup}>
              <div class={shared.featureConfigRow}>
                <span class={shared.configLabel}>Silence Threshold</span>
                <span class={styles.ssSensitivityValue}>
                  {skipSilenceThreshold.value} dB
                </span>
              </div>
              <div class={styles.ssSensitivityRow}>
                <div class={shared.sliderTrackContainer}>
                  <div class={shared.sliderTrackBar} />
                  <input
                    type="range"
                    class={shared.rangeSlider}
                    min="-60"
                    max="-20"
                    step="1"
                    value={skipSilenceThreshold.value}
                    onInput={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      skipSilenceThreshold.value = val;
                      saveSetting('skipSilenceThreshold', val);
                    }}
                    aria-label="Silence Threshold Slider"
                  />
                </div>
                <div class={styles.ssRangeLabelsRow}>
                  <span class={styles.ssRangeLabel}>Strict</span>
                  <span class={styles.ssRangeLabel}>Aggressive</span>
                </div>
              </div>
            </div>
          </CollapsibleSubOption>

          <div class={shared.featureConfigRow}>
            <span class={shared.configLabel}>Min. Silence</span>
            <Stepper
              className={shared.stepperCard}
              value={skipSilenceMinDuration.value}
              min={0.3}
              max={3.0}
              step={0.1}
              unit="s"
              onChange={(val) => {
                const rounded = Math.round(val * 10) / 10;
                skipSilenceMinDuration.value = rounded;
                saveSetting('skipSilenceMinDuration', rounded);
              }}
            />
          </div>

          <SubToggleRow
            label="Mute During Silence"
            sig={skipSilenceMute}
            settingKey="skipSilenceMute"
            ariaLabel="Toggle Mute During Silence"
          />
          <SubToggleRow
            label="Low CPU / Battery Saver"
            sig={skipSilenceLowCpu}
            settingKey="skipSilenceLowCpu"
            ariaLabel="Toggle Low CPU Battery Saver"
          />

          <div class={`${shared.featureConfigRow} ${styles.ssTimeSavedCard}`}>
            <span class={shared.configLabel}>Time Saved</span>
            <div class={styles.ssTimeSavedGroup}>
              <span class={styles.ssTimeSavedValue}>
                {formatTimeSaved(skipSilenceTimeSaved.value)}
              </span>
              <button
                type="button"
                class={shared.resetSpeedBtn}
                onClick={handleResetTimeSaved}
                title="Reset Time Saved"
                aria-label="Reset Time Saved"
              >
                <ResetIcon size={14} strokeWidth={2.2} className={shared.resetIcon} />
              </button>
            </div>
          </div>
        </CollapsibleSubOption>
      </div>

      <div class={styles.ssConflictTip}>
        <span class={styles.ssTipIcon}>💡</span>
        <span class={styles.ssTipText}>
          <strong>Tip:</strong> If Skip Silence doesn't activate, check if another sound or volume
          booster extension is running.
        </span>
      </div>
    </section>
  );

  if (layout === 'dashboard') {
    return (
      <div class={shared.dashboardColumnsGrid}>
        <div class={shared.dashboardColumn}>
          {videoQualitySection}
          {audioSection}
        </div>
        <div class={shared.dashboardColumn}>{skipSilenceSection}</div>
      </div>
    );
  }

  return (
    <div class={shared.tabStack}>
      {videoQualitySection}
      {audioSection}
      {skipSilenceSection}
    </div>
  );
}
