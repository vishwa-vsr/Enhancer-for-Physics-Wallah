import { useState, useEffect, useRef } from 'preact/hooks';
import { activeView, currentDisplaySettings, setViewLayout, setViewGroupBy } from '../store';
import { GroupByMode, LayoutMode } from '../types';
import { SelectDropdown } from '@shared/components/SelectDropdown';
import styles from './DisplayMenu.module.css';

const GROUPING_OPTIONS = [
  { value: 'date', label: 'Date' },
  { value: 'label', label: 'Label' },
];

export const DisplayMenu = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [layoutSwapped, setLayoutSwapped] = useState(false);
  const [mobilePopoverTop, setMobilePopoverTop] = useState<number | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const view = activeView.value;
  const { layout, groupBy } = currentDisplaySettings.value;
  const isModified = layout !== 'list' || groupBy !== 'date';

  // Close popover if user navigates to another view
  useEffect(() => {
    setIsOpen(false);
  }, [view.type, view.subjectId, view.chapterId]);

  const measureMobilePopoverTop = (): number | null => {
    const isNarrowOrLandscape =
      window.innerWidth <= 640 || (window.innerWidth <= 960 && window.innerHeight <= 520);
    if (isNarrowOrLandscape && wrapperRef.current) {
      const rect = wrapperRef.current.getBoundingClientRect();
      return Math.max(12, Math.round(rect.bottom + 8));
    }
    return null;
  };

  useEffect(() => {
    if (!isOpen) {
      setMobilePopoverTop(null);
      return;
    }

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      const targetEl = target instanceof Element ? target : target?.parentElement;
      // SelectDropdown renders its menu in a document.body portal, so keep Display open until an option is clicked
      if (targetEl?.closest('[data-pwc-dropdown-menu="true"]')) {
        return;
      }
      if (wrapperRef.current && target && !wrapperRef.current.contains(target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setIsOpen(false);
      }
    };

    const updatePopoverPosition = () => {
      setMobilePopoverTop(measureMobilePopoverTop());
    };

    updatePopoverPosition();

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePopoverPosition);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePopoverPosition);
    };
  }, [isOpen]);

  const handleLayoutSelect = (nextLayout: LayoutMode) => {
    if (nextLayout !== layout) {
      setLayoutSwapped(true);
    }
    setViewLayout(nextLayout);
  };

  const handleGroupSelect = (nextGroup: string) => {
    setViewGroupBy(nextGroup as GroupByMode);
    setIsOpen(false);
  };

  return (
    <div class={styles.wrapper} ref={wrapperRef}>
      <button
        type="button"
        class={`${styles.triggerBtn} ${isOpen ? styles.triggerBtnOpen : ''} ${
          isModified ? styles.triggerBtnActive : ''
        }`}
        onClick={() => {
          setIsOpen((prev) => {
            if (!prev) {
              setMobilePopoverTop(measureMobilePopoverTop());
            }
            return !prev;
          });
        }}
        aria-expanded={isOpen}
        aria-label="Display options"
        title="Display"
      >
        <span class={styles.triggerIcon}>
          {layout === 'board' ? (
            <svg
              key="board"
              class={layoutSwapped ? 'icon-swap' : undefined}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              width="15"
              height="15"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="9" y1="3" x2="9" y2="21" />
              <line x1="15" y1="3" x2="15" y2="21" />
            </svg>
          ) : (
            <svg
              key="list"
              class={layoutSwapped ? 'icon-swap' : undefined}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              width="15"
              height="15"
            >
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="18" x2="20" y2="18" />
              <circle cx="8" cy="6" r="1.5" fill="currentColor" />
              <circle cx="15" cy="12" r="1.5" fill="currentColor" />
              <circle cx="10" cy="18" r="1.5" fill="currentColor" />
            </svg>
          )}
        </span>
        <span class={styles.triggerLabel}>Display</span>
      </button>

      {isOpen && (
        <div
          class={styles.popover}
          style={mobilePopoverTop !== null ? { top: `${mobilePopoverTop}px` } : undefined}
        >
          {/* Layout Section */}
          <div class={styles.section}>
            <div class={styles.sectionHeader}>
              <span class={styles.sectionTitle}>Layout</span>
            </div>

            <div class={styles.layoutGrid}>
              <button
                type="button"
                class={`${styles.layoutCard} ${layout === 'list' ? styles.layoutCardActive : ''}`}
                onClick={() => handleLayoutSelect('list')}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  width="18"
                  height="18"
                >
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <line x1="7" y1="9" x2="17" y2="9" />
                  <line x1="7" y1="13" x2="17" y2="13" />
                  <line x1="7" y1="17" x2="13" y2="17" />
                </svg>
                <span>List</span>
              </button>

              <button
                type="button"
                class={`${styles.layoutCard} ${layout === 'board' ? styles.layoutCardActive : ''}`}
                onClick={() => handleLayoutSelect('board')}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  width="18"
                  height="18"
                >
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <line x1="9" y1="4" x2="9" y2="20" />
                  <line x1="15" y1="4" x2="15" y2="20" />
                </svg>
                <span>Board</span>
              </button>
            </div>
          </div>

          <div class={styles.divider} />

          {/* Grouping Section */}
          <div class={styles.section}>
            <div class={styles.row}>
              <span class={styles.rowLabel}>Grouping</span>

              <div class={styles.dropdownControl}>
                <SelectDropdown
                  options={GROUPING_OPTIONS}
                  value={groupBy}
                  onChange={handleGroupSelect}
                  size="sm"
                  align="right"
                  ariaLabel="Grouping"
                  className={styles.groupingDropdown}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
