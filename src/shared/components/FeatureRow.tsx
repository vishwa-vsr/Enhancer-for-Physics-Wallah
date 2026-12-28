import { ComponentChildren } from 'preact';
import styles from './FeatureRow.module.css';

interface FeatureRowProps {
  label: string;
  sublabel?: string;
  badge?: string;
  children: ComponentChildren;
}

export function FeatureRow({ label, sublabel, badge, children }: FeatureRowProps) {
  return (
    <div class={styles.featureRow}>
      <div class={styles.featureInfo}>
        <span class={styles.featureTitle}>{label}</span>
        {sublabel && <span class={styles.featureSublabel}>{sublabel}</span>}
      </div>
      {badge && <span class={styles.featureBadge}>{badge}</span>}
      {children}
    </div>
  );
}
