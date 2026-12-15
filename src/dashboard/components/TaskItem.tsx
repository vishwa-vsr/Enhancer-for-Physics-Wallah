import { useState, useRef, useEffect } from 'preact/hooks';
import { Task } from '../types';
import {
  subjects,
  chapters,
  toggleTask,
  updateTask,
  activeView,
  getLocalDateStr,
  customTags,
} from '../store';
import { SelectDropdown } from '@shared/components/SelectDropdown';
import { getAlphaColor } from '@shared/theme';
import { sanitizeHexColor } from '@shared/colors';
import { DatePicker } from './DatePicker';
import styles from './TaskItem.module.css';

interface TaskItemProps {
  task: Task;
  onEditRequest?: (task: Task) => void;
}

const URL_SPLIT_REGEX = /(https?:\/\/[^\s]+)/g;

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

function renderTextWithLinks(text: string) {
  const parts = text.split(URL_SPLIT_REGEX);
  return parts.map((part, idx) => {
    if (part.match(/^https?:\/\/[^\s]+$/)) {
      const cleanUrl = part.replace(/[.,;!?)]+$/, '');
      const trailing = part.slice(cleanUrl.length);
      return (
        <span key={idx}>
          <a
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            class={styles.noteLink}
            onClick={(e) => e.stopPropagation()}
          >
            {cleanUrl}
          </a>
          {trailing}
        </span>
      );
    }
    return part;
  });
}

export const TaskItem = ({ task, onEditRequest }: TaskItemProps) => {
  const currentView = activeView.value;
  const [isNoteExpanded, setIsNoteExpanded] = useState(false);
  const [isNoteOverflowing, setIsNoteOverflowing] = useState(false);
  const descRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    setIsNoteExpanded(false);
  }, [task.id, task.description]);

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
  const originText = isInboxTask
    ? 'Inbox'
    : [subject?.name, chapter?.name].filter(Boolean).join(' • ');
  const originColor = !isInboxTask && subject ? sanitizeHexColor(subject.color, '#6366f1') : null;
  const todayStr = getLocalDateStr();
  const isOverdue = !task.completed && !!task.dueDate && task.dueDate < todayStr;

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
            <p
              ref={descRef}
              class={`${styles.taskDescription} ${
                isNoteExpanded ? styles.taskDescriptionExpanded : styles.taskDescriptionClamped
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
              role={isNoteExpandable ? 'button' : undefined}
              tabIndex={isNoteExpandable ? 0 : undefined}
              aria-expanded={isNoteExpandable ? isNoteExpanded : undefined}
              title={
                isNoteExpandable
                  ? isNoteExpanded
                    ? 'Click to collapse note'
                    : 'Click to expand note'
                  : undefined
              }
            >
              {renderTextWithLinks(task.description)}
            </p>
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

      {/* Task Actions (Options on hover) */}
      <div class={styles.taskActions}>
        {onEditRequest && (
          <button
            class={styles.editBtn}
            onClick={(e) => {
              e.stopPropagation();
              onEditRequest(task);
            }}
            aria-label="Edit task"
            title="Edit task"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
              <circle cx="5" cy="12" r="2.2" />
              <circle cx="12" cy="12" r="2.2" />
              <circle cx="19" cy="12" r="2.2" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
};
