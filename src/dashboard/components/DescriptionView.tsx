import { parseDescriptionBlocks, parseInlineTokens } from '../utils/description';
import styles from './DescriptionView.module.css';

interface DescriptionViewProps {
  text: string;
  onToggleCheckbox?: (lineIndex: number) => void;
}

function renderInline(text: string) {
  return parseInlineTokens(text).map((token, idx) => {
    if (token.type === 'link') {
      return (
        <span key={idx}>
          <a
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            class={styles.link}
            onClick={(e) => e.stopPropagation()}
          >
            {token.href}
          </a>
          {token.trailing}
        </span>
      );
    }
    if (token.type === 'bold') {
      return <strong key={idx}>{token.value}</strong>;
    }
    if (token.type === 'italic') {
      return <em key={idx}>{token.value}</em>;
    }
    return token.value;
  });
}

export const DescriptionView = ({ text, onToggleCheckbox }: DescriptionViewProps) => {
  const interactiveCheckboxes = Boolean(onToggleCheckbox);
  const blocks = parseDescriptionBlocks(text);

  return (
    <div class={styles.container}>
      {blocks.map((block) => {
        if (block.type === 'empty') {
          return <div key={block.lineIndex} class={styles.emptyLine} aria-hidden="true" />;
        }

        if (block.type === 'heading') {
          return (
            <div
              key={block.lineIndex}
              class={`${styles.heading} ${block.level === 1 ? styles.headingLg : ''}`}
            >
              {renderInline(block.text)}
            </div>
          );
        }

        if (block.type === 'checkbox') {
          return (
            <div key={block.lineIndex} class={styles.checkboxRow}>
              <label
                class={`${styles.checkboxControl} ${interactiveCheckboxes ? styles.checkboxInteractive : ''}`}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <input
                  type="checkbox"
                  class={styles.checkboxInput}
                  aria-label={block.text ? `Toggle "${block.text}"` : 'Toggle checklist item'}
                  checked={block.checked}
                  disabled={!interactiveCheckboxes}
                  onChange={(e) => {
                    e.stopPropagation();
                    onToggleCheckbox?.(block.lineIndex);
                  }}
                />
                <span
                  class={`${styles.checkboxBox} ${block.checked ? styles.checkboxBoxChecked : ''}`}
                  aria-hidden="true"
                >
                  {block.checked && (
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      width="9"
                      height="9"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </span>
              </label>
              <span class={`${styles.itemText} ${block.checked ? styles.checkedText : ''}`}>
                {renderInline(block.text)}
              </span>
            </div>
          );
        }

        if (block.type === 'bullet') {
          return (
            <div key={block.lineIndex} class={styles.bulletRow}>
              <span class={styles.bulletDot} aria-hidden="true" />
              <span class={styles.itemText}>{renderInline(block.text)}</span>
            </div>
          );
        }

        if (block.type === 'number') {
          return (
            <div key={block.lineIndex} class={styles.numberRow}>
              <span class={styles.numberMarker}>{block.marker}.</span>
              <span class={styles.itemText}>{renderInline(block.text)}</span>
            </div>
          );
        }

        return (
          <div key={block.lineIndex} class={styles.paragraph}>
            {renderInline(block.text)}
          </div>
        );
      })}
    </div>
  );
};
