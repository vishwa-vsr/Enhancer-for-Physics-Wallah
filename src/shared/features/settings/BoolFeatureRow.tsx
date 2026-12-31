import { FeatureRow } from '@shared/components/FeatureRow';
import { Toggle } from '@shared/components/Toggle';
import { saveSetting } from '@shared/storage';
import type { PopupSettings } from '@shared/types';

export type BoolSignal = { value: boolean };

/** Shared settings row binding a boolean signal and storage key to a Toggle. */
export function BoolFeatureRow({
  label,
  sublabel,
  badge,
  badgeTitle,
  sig,
  settingKey,
  ariaLabel,
  disabled = false,
  desktopOnly = false,
}: {
  label: string;
  sublabel?: string;
  badge?: string;
  badgeTitle?: string;
  sig: BoolSignal;
  settingKey: keyof PopupSettings;
  ariaLabel?: string;
  disabled?: boolean;
  desktopOnly?: boolean;
}) {
  return (
    <FeatureRow
      label={label}
      sublabel={sublabel}
      badge={badge}
      badgeTitle={badgeTitle}
      disabled={disabled}
      desktopOnly={desktopOnly}
    >
      <Toggle
        checked={disabled ? false : sig.value}
        disabled={disabled}
        onChange={(v) => {
          if (disabled) return;
          sig.value = v;
          saveSetting(settingKey, v);
        }}
        ariaLabel={ariaLabel ?? `Toggle ${label}`}
      />
    </FeatureRow>
  );
}
