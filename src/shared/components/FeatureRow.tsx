import { ComponentChildren } from 'preact';
import styles from './FeatureRow.module.css';

interface FeatureRowProps {
  label: string;
  sublabel?: string;
  badge?: string;
  badgeTitle?: string;
  disabled?: boolean;
  desktopOnly?: boolean;
  children: ComponentChildren;
}

export function FeatureRow({
  label,
  sublabel,
  badge,
  badgeTitle,
  disabled = false,
  desktopOnly = false,
  children,
}: FeatureRowProps) {
  return (
    <div
      class={`${styles.featureRow} ${disabled ? styles.featureRowDisabled : ''}`}
      aria-disabled={disabled ? 'true' : undefined}
    >
      <div class={styles.featureInfo}>
        <span class={styles.featureTitle}>{label}</span>
        {sublabel && <span class={styles.featureSublabel}>{sublabel}</span>}
      </div>
      {desktopOnly ? (
        <span class={styles.desktopOnlyBadge}>Desktop only</span>
      ) : (
        badge && (
          <span class={styles.featureBadge} title={badgeTitle}>
            {badge}
          </span>
        )
      )}
      {children}
    </div>
  );
}
