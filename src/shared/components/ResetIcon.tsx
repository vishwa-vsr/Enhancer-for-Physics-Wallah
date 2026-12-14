interface ResetIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/** Shared circular reset arrow icon used across Settings, Backup, and Player tabs. */
export function ResetIcon({ size = 14, strokeWidth = 2, className }: ResetIconProps) {
  return (
    <svg
      class={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}
