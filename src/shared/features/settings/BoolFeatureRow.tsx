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
}: {
  label: string;
  sublabel?: string;
  badge?: string;
  badgeTitle?: string;
  sig: BoolSignal;
  settingKey: keyof PopupSettings;
  ariaLabel?: string;
}) {
  return (
    <FeatureRow label={label} sublabel={sublabel} badge={badge} badgeTitle={badgeTitle}>
      <Toggle
        checked={sig.value}
        onChange={(v) => {
          sig.value = v;
          saveSetting(settingKey, v);
        }}
        ariaLabel={ariaLabel ?? `Toggle ${label}`}
      />
    </FeatureRow>
  );
}
