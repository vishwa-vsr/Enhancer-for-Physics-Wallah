import { useEffect } from 'preact/hooks';
import { desktopOnlyDashboardModalOpen } from '@popup/store';
import styles from './RefreshModal.module.css';

export function DesktopOnlyModal() {
  const visible = desktopOnlyDashboardModalOpen.value;

  useEffect(() => {
    if (!visible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        desktopOnlyDashboardModalOpen.value = false;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [visible]);

  const closeModal = () => {
    desktopOnlyDashboardModalOpen.value = false;
  };

  return (
    <div class={`${styles.overlay} ${visible ? styles.active : ''}`} aria-hidden={!visible}>
      <div class={styles.backdrop} onClick={closeModal} />
      <div class={styles.card} role="dialog" aria-modal="true" aria-labelledby="pwc-desktop-only-title">
        <h2 id="pwc-desktop-only-title" class={styles.title}>
          Desktop & Tablet Only
        </h2>
        <p class={styles.desc}>
          Padhle Dashboard is only available on desktop and tablet screens for now.
        </p>
        <p class={styles.note}>
          Open it on a laptop or tablet (or switch Firefox to Desktop site) to use your study
          planner.
        </p>
        <div class={styles.actions}>
          <button type="button" class={`${styles.btn} ${styles.btnPrimary}`} onClick={closeModal}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
