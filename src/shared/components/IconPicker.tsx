import { useState, useRef, useEffect } from 'preact/hooks';
import { StudyIcon, STUDY_ICONS_LIST } from './StudyIcons';
import { getAlphaColor } from '@shared/theme';
import styles from './IconPicker.module.css';

export interface IconPickerProps {
  value: string;
  onChange: (iconId: string) => void;
  color?: string;
  label?: string;
  iconSize?: number;
  className?: string;
}

const CATEGORIES = ['All', 'Math', 'Physics', 'Chemistry & Biology', 'Study & General'] as const;

export const IconPicker = ({
  value,
  onChange,
  color = 'var(--accent-primary)',
  label = 'Icon',
  iconSize = 18,
  className = '',
}: IconPickerProps) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const categoryBarRef = useRef<HTMLDivElement>(null);
  const [fadeEdges, setFadeEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = categoryBarRef.current;
    if (!el) return;

    const updateFades = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setFadeEdges((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right },
      );
    };

    updateFades();
    el.addEventListener('scroll', updateFades, { passive: true });
    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateFades);
      resizeObserver.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', updateFades);
      resizeObserver?.disconnect();
    };
  }, []);

  const displayedIcons =
    selectedCategory === 'All'
      ? STUDY_ICONS_LIST
      : STUDY_ICONS_LIST.filter((i) => i.category === selectedCategory);

  const selectedItem = STUDY_ICONS_LIST.find((i) => i.id === value);
  const selectedLabel = selectedItem ? selectedItem.label : value;

  return (
    <div class={`${styles.container} ${className}`}>
      <div class={styles.iconHeaderRow}>
        <label class={styles.label}>{label}</label>
        <span class={styles.selectedIconLabel}>{selectedLabel}</span>
      </div>

      <div
        ref={categoryBarRef}
        class={styles.iconCategoryBar}
        role="tablist"
        aria-label="Icon categories"
        data-fade-left={fadeEdges.left ? 'true' : undefined}
        data-fade-right={fadeEdges.right ? 'true' : undefined}
      >
        {CATEGORIES.map((cat) => (
          <button
            type="button"
            key={cat}
            role="tab"
            aria-selected={selectedCategory === cat}
            class={`${styles.iconCategoryChip} ${
              selectedCategory === cat ? styles.iconCategoryChipActive : ''
            }`}
            onClick={() => setSelectedCategory(cat)}
          >
            {cat === 'Chemistry & Biology'
              ? 'Chem & Bio'
              : cat === 'Study & General'
                ? 'General'
                : cat}
          </button>
        ))}
      </div>

      <div class={styles.iconGrid} role="grid" aria-label="Available icons">
        {displayedIcons.map((item) => {
          const isSelected = value === item.id;
          const isCustomColor = color && !color.startsWith('var(');
          const activeStyle =
            isSelected && isCustomColor
              ? {
                  backgroundColor: getAlphaColor(color, 0.16),
                  color,
                }
              : undefined;

          return (
            <button
              type="button"
              key={item.id}
              role="gridcell"
              aria-label={item.label}
              aria-selected={isSelected}
              class={`${styles.iconBtn} ${isSelected ? styles.iconBtnSelected : ''}`}
              style={activeStyle}
              onClick={() => onChange(item.id)}
            >
              <StudyIcon
                name={item.id}
                size={iconSize}
                color={isSelected ? color : 'var(--text-secondary)'}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};
