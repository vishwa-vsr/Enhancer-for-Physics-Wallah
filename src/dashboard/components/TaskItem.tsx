import { useState, useRef, useEffect, useCallback } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { Task } from '../types';
import {
  subjects,
  chapters,
  toggleTask,
  updateTask,
  deleteTask,
  duplicateTask,
  activeView,
  getLocalDateStr,
  customTags,
} from '../store';
import { SelectDropdown } from '@shared/components/SelectDropdown';
import { getAlphaColor } from '@shared/theme';
import { sanitizeHexColor } from '@shared/colors';
import { DatePicker } from './DatePicker';
import { DescriptionView } from './DescriptionView';
import { getChecklistProgress, toggleCheckboxLine } from '../utils/description';
import styles from './TaskItem.module.css';

interface TaskItemProps {
  task: Task;
  onEditRequest?: (task: Task) => void;
}

const TagIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    width="13"
    height="13"
    aria-hidden="true"
  >
    <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
    <line x1="7" y1="7" x2="7.01" y2="7" />
  </svg>
);

const EditIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    width="15"
    height="15"
    aria-hidden="true"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

const DuplicateIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    width="15"
    height="15"
    aria-hidden="true"
  >
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const TrashIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    width="15"
    height="15"
    aria-hidden="true"
  >
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
  </svg>
);

export const TaskItem = ({ task, onEditRequest }: TaskItemProps) => {
  const currentView = activeView.value;
  const [isNoteExpanded, setIsNoteExpanded] = useState(false);
  const [isNoteOverflowing, setIsNoteOverflowing] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [menuPlacement, setMenuPlacement] = useState<'top' | 'bottom'>('bottom');
  const [menuCoords, setMenuCoords] = useState<{
    top?: number;
    bottom?: number;
    right?: number;
    left?: number;
  }>({});
  const descRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pendingFocusTargetRef = useRef<'first' | 'last' | null>(null);

  useEffect(() => {
    setIsNoteExpanded(false);
  }, [task.id]);

  useEffect(() => {
    setIsMenuOpen(false);
    setIsConfirmingDelete(false);
    pendingFocusTargetRef.current = null;
  }, [task.id]);

  const updateMenuCoords = useCallback(() => {
    if (!menuTriggerRef.current) return;
    const rect = menuTriggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const useTop = spaceBelow < 150 && spaceAbove > spaceBelow;
    setMenuPlacement(useTop ? 'top' : 'bottom');

    const nextCoords: { top?: number; bottom?: number; right?: number; left?: number } = {};
    if (useTop) {
      nextCoords.bottom = Math.max(8, window.innerHeight - rect.top + 5);
    } else {
      nextCoords.top = rect.bottom + 5;
    }

    const menuMinWidth = 160;
    if (rect.right >= menuMinWidth + 8) {
      nextCoords.right = Math.max(8, window.innerWidth - rect.right);
    } else {
      nextCoords.left = Math.max(8, Math.min(rect.left, window.innerWidth - menuMinWidth - 8));
    }

    setMenuCoords(nextCoords);
  }, []);

  const getMenuItems = useCallback((): HTMLButtonElement[] => {
    return Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') || [],
    );
  }, []);

  const focusMenuEdgeItem = useCallback(
    (edge: 'first' | 'last') => {
      const items = getMenuItems();
      if (items.length === 0) return;
      const target = edge === 'last' ? items[items.length - 1] : items[0];
      target?.focus();
    },
    [getMenuItems],
  );

  useEffect(() => {
    if (!isMenuOpen) {
      setIsConfirmingDelete(false);
      pendingFocusTargetRef.current = null;
      return;
    }

    updateMenuCoords();

    if (pendingFocusTargetRef.current) {
      const targetEdge = pendingFocusTargetRef.current;
      pendingFocusTargetRef.current = null;
      requestAnimationFrame(() => focusMenuEdgeItem(targetEdge));
    }

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuTriggerRef.current && menuTriggerRef.current.contains(target)) return;
      if (menuRef.current && menuRef.current.contains(target)) return;
      setIsMenuOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    };

    const handleScroll = (e: Event) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      setIsMenuOpen(false);
    };

    const handleResize = () => {
      updateMenuCoords();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isMenuOpen, updateMenuCoords, focusMenuEdgeItem]);

  useEffect(() => {
    if (!isConfirmingDelete) return;
    const timer = setTimeout(() => {
      setIsConfirmingDelete(false);
    }, 3500);
    return () => clearTimeout(timer);
  }, [isConfirmingDelete]);

  useEffect(() => {
    const el = descRef.current;
    if (!el || !task.description) {
      setIsNoteOverflowing(false);
      return;
    }

    const checkOverflow = () => {
      if (!isNoteExpanded && descRef.current) {
        setIsNoteOverflowing(descRef.current.scrollHeight > descRef.current.clientHeight + 1);
      }
    };

    checkOverflow();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(checkOverflow);
      observer.observe(el);
      return () => observer.disconnect();
    }
  }, [task.description, isNoteExpanded]);

  const subject = task.subjectId ? subjects.value.find((s) => s.id === task.subjectId) : null;
  const chapter = task.chapterId ? chapters.value.find((c) => c.id === task.chapterId) : null;
  const isInboxTask = !task.subjectId || !task.chapterId;
  const showOrigin = currentView.type !== 'chapter' && currentView.type !== 'inbox';
  const originText = isInboxTask ? 'Inbox' : chapter?.name || '';
  const originColor = !isInboxTask && subject ? sanitizeHexColor(subject.color, '#6366f1') : null;
  const todayStr = getLocalDateStr();
  const isOverdue = !task.completed && !!task.dueDate && task.dueDate < todayStr;
  const checklistProgress = getChecklistProgress(task.description);

  const getTagColor = (tag: string) => {
    const found = customTags.value.find((t) => t.name.toLowerCase() === tag.toLowerCase());
    return found?.color || '#6366f1';
  };

  const currentTag = task.tags?.[0] || '';
  const matchedTag = currentTag
    ? customTags.value.find((t) => t.name.toLowerCase() === currentTag.toLowerCase())
    : undefined;
  const dropdownTagValue = matchedTag ? matchedTag.name : '';
  const tagOptions = [
    { value: '', label: 'No Label' },
    ...customTags.value.map((t) => ({
      value: t.name,
      label: t.name,
    })),
  ];

  // Format date like "Dec 14" (or "Dec 14, 2027" if not the current year)
  const formattedDate = task.dueDate
    ? (() => {
        try {
          const parts = task.dueDate.split('-');
          if (parts.length === 3) {
            const year = parseInt(parts[0], 10);
            const d = new Date(year, parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
            const currentYear = new Date().getFullYear();
            return d.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              ...(year !== currentYear ? { year: 'numeric' } : {}),
            });
          }
          return task.dueDate;
        } catch {
          return task.dueDate;
        }
      })()
    : null;

  const isNoteExpandable = isNoteOverflowing || isNoteExpanded;
  const hasInteractiveNoteContent = Boolean(
    checklistProgress || (task.description && /https?:\/\/[^\s]+/.test(task.description)),
  );
  const useButtonRoleForNote = isNoteExpandable && !hasInteractiveNoteContent;

  const handleToggleNoteExpanded = (e: Event) => {
    if (!isNoteExpandable) return;
    if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
    e.stopPropagation();
    setIsNoteExpanded((prev) => !prev);
  };

  return (
    <div
      data-task-card="true"
      class={`${styles.taskCard} ${isNoteExpanded ? styles.taskCardExpanded : ''}`}
    >
      {/* Checkbox */}
      <button
        class={`${styles.checkbox} ${task.completed ? styles.checkboxChecked : ''}`}
        onClick={() => toggleTask(task.id)}
      >
        {task.completed && (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            width="12"
            height="12"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        )}
      </button>

      {/* Task Content */}
      <div class={styles.taskContent}>
        <p class={`${styles.taskTitle} ${task.completed ? styles.titleCompleted : ''}`}>
          {task.title}
        </p>
        {task.description && (
          <div class={styles.descriptionWrapper}>
            <div
              ref={descRef}
              class={`${styles.taskDescription} ${
                isNoteExpanded
                  ? styles.taskDescriptionExpanded
                  : `${styles.taskDescriptionClamped} ${isNoteOverflowing ? styles.taskDescriptionFaded : ''}`
              } ${isNoteExpandable ? styles.taskDescriptionInteractive : ''} ${
                task.completed ? styles.titleCompleted : ''
              }`}
              onClick={handleToggleNoteExpanded}
              onKeyDown={
                isNoteExpandable
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleToggleNoteExpanded(e);
                      }
                    }
                  : undefined
              }
              role={useButtonRoleForNote ? 'button' : undefined}
              tabIndex={useButtonRoleForNote ? 0 : undefined}
              aria-expanded={useButtonRoleForNote ? isNoteExpanded : undefined}
              title={
                isNoteExpandable
                  ? isNoteExpanded
                    ? 'Click to collapse note'
                    : 'Click to expand note'
                  : undefined
              }
            >
              <DescriptionView
                text={task.description}
                onToggleCheckbox={(lineIndex) => {
                  if (!task.description) return;
                  const nextDesc = toggleCheckboxLine(task.description, lineIndex);
                  updateTask(task.id, { description: nextDesc });
                }}
              />
            </div>
          </div>
        )}

        <div class={styles.taskMeta}>
          {/* Origin Badge if in Today or Upcoming view */}
          {showOrigin &&
            (isInboxTask ? (
              <span class={styles.originBadge} title="Inbox">
                <span class={styles.originBadgeText}>Inbox</span>
              </span>
            ) : originText ? (
              <span
                class={styles.originBadge}
                style={
                  originColor
                    ? {
                        color: originColor,
                        backgroundColor: getAlphaColor(originColor, 0.14),
                      }
                    : undefined
                }
                title={originText}
              >
                <span class={styles.originBadgeText}>{originText}</span>
              </span>
            ) : null)}

          {/* Inline Label Selector (plain colored text or hover-only add icon) */}
          <SelectDropdown
            options={tagOptions}
            value={dropdownTagValue}
            onChange={(newTag) => {
              updateTask(task.id, { tags: newTag ? [newTag] : [] });
            }}
            size="sm"
            align="left"
            ariaLabel="Change task label"
            renderTrigger={({ isOpen, toggle }) => {
              if (currentTag) {
                return (
                  <button
                    type="button"
                    class={`${styles.tagTextBtn} ${isOpen ? styles.tagTextBtnOpen : ''}`}
                    style={{ color: getTagColor(currentTag) }}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle();
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={isOpen}
                    title="Change label"
                    aria-label={`Change label (${currentTag})`}
                  >
                    <TagIcon />
                    <span>{currentTag}</span>
                  </button>
                );
              }

              return (
                <button
                  type="button"
                  class={`${styles.addTagBtn} ${isOpen ? styles.addTagBtnOpen : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle();
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={isOpen}
                  title="Add label"
                  aria-label="Add label"
                >
                  <TagIcon />
                </button>
              );
            }}
          />

          {/* Checklist progress counter (only shown when description has checkboxes) */}
          {checklistProgress && (
            <span
              class={`${styles.checklistBadge} ${
                checklistProgress.done === checklistProgress.total ? styles.checklistBadgeDone : ''
              }`}
              title={`${checklistProgress.done} of ${checklistProgress.total} checklist items completed`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                width="12"
                height="12"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="18" height="18" rx="4" />
                <polyline points="8.5 12.5 11 15 16 9" />
              </svg>
              <span>
                {checklistProgress.done}/{checklistProgress.total}
              </span>
            </span>
          )}

          {/* Due date / Quick Date Picker */}
          <DatePicker
            value={task.dueDate || ''}
            onChange={(newIso) => {
              updateTask(task.id, { dueDate: newIso || undefined });
            }}
            inline
            renderTrigger={({ toggle }) => {
              if (formattedDate) {
                return (
                  <button
                    type="button"
                    class={`${styles.dateBtn} ${isOverdue ? styles.dateBtnOverdue : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle();
                    }}
                    title="Change due date"
                    aria-label="Change due date"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      width="13"
                      height="13"
                    >
                      <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                      <line x1="16" x2="16" y1="2" y2="6" />
                      <line x1="8" x2="8" y1="2" y2="6" />
                      <line x1="3" x2="21" y1="10" y2="10" />
                    </svg>
                    <span>{formattedDate}</span>
                  </button>
                );
              }

              return (
                <button
                  type="button"
                  class={styles.addDateBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle();
                  }}
                  title="Add due date"
                  aria-label="Add due date"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    width="13"
                    height="13"
                  >
                    <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                    <line x1="16" x2="16" y1="2" y2="6" />
                    <line x1="8" x2="8" y1="2" y2="6" />
                    <line x1="3" x2="21" y1="10" y2="10" />
                  </svg>
                </button>
              );
            }}
          />
        </div>
      </div>

      {/* Task Actions (Three-dot menu) */}
      <div class={`${styles.taskActions} ${isMenuOpen ? styles.taskActionsOpen : ''}`}>
        <button
          ref={menuTriggerRef}
          type="button"
          class={`${styles.menuTriggerBtn} ${isMenuOpen ? styles.menuTriggerBtnOpen : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            if (!isMenuOpen) {
              updateMenuCoords();
            }
            setIsMenuOpen((prev) => !prev);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            e.stopPropagation();
            const edge = e.key === 'ArrowUp' ? 'last' : 'first';
            if (isMenuOpen) {
              focusMenuEdgeItem(edge);
            } else {
              pendingFocusTargetRef.current = edge;
              updateMenuCoords();
              setIsMenuOpen(true);
            }
          }}
          aria-label="Task options"
          title="Task options"
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" aria-hidden="true">
            <circle cx="5" cy="12" r="2.2" />
            <circle cx="12" cy="12" r="2.2" />
            <circle cx="19" cy="12" r="2.2" />
          </svg>
        </button>

        {isMenuOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label="Task options"
              class={`${styles.actionMenu} ${menuPlacement === 'top' ? styles.actionMenuTop : ''}`}
              style={{
                top: menuCoords.top !== undefined ? `${menuCoords.top}px` : 'auto',
                bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : 'auto',
                right: menuCoords.right !== undefined ? `${menuCoords.right}px` : 'auto',
                left: menuCoords.left !== undefined ? `${menuCoords.left}px` : 'auto',
                visibility:
                  menuCoords.top !== undefined || menuCoords.bottom !== undefined
                    ? 'visible'
                    : 'hidden',
              }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (
                  e.key !== 'ArrowDown' &&
                  e.key !== 'ArrowUp' &&
                  e.key !== 'Home' &&
                  e.key !== 'End'
                ) {
                  return;
                }
                const items = getMenuItems();
                if (items.length === 0) return;
                e.preventDefault();
                const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
                let nextIdx = 0;
                if (e.key === 'ArrowDown') {
                  nextIdx = currentIdx < items.length - 1 ? currentIdx + 1 : 0;
                } else if (e.key === 'ArrowUp') {
                  nextIdx = currentIdx > 0 ? currentIdx - 1 : items.length - 1;
                } else if (e.key === 'End') {
                  nextIdx = items.length - 1;
                }
                items[nextIdx]?.focus();
              }}
            >
              {onEditRequest && (
                <button
                  type="button"
                  role="menuitem"
                  class={styles.actionMenuItem}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMenuOpen(false);
                    onEditRequest(task);
                  }}
                >
                  <EditIcon />
                  <span>Edit</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                class={styles.actionMenuItem}
                onClick={async (e) => {
                  e.stopPropagation();
                  setIsMenuOpen(false);
                  await duplicateTask(task.id);
                }}
              >
                <DuplicateIcon />
                <span>Duplicate</span>
              </button>

              <div class={styles.actionMenuDivider} role="separator" />

              <button
                type="button"
                role="menuitem"
                class={`${styles.actionMenuItem} ${styles.actionMenuDelete} ${
                  isConfirmingDelete ? styles.actionMenuDeleteConfirm : ''
                }`}
                onClick={async (e) => {
                  e.stopPropagation();
                  if (!isConfirmingDelete) {
                    setIsConfirmingDelete(true);
                    return;
                  }
                  setIsConfirmingDelete(false);
                  setIsMenuOpen(false);
                  await deleteTask(task.id);
                }}
              >
                <TrashIcon />
                <span>{isConfirmingDelete ? 'Confirm?' : 'Delete'}</span>
              </button>
            </div>,
            document.body,
          )}
      </div>
    </div>
  );
};
