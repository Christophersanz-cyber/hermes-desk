type IconProps = { size?: number };

function stroke(size: number) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
}

export function SearchIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16.5 20 20.5" />
    </svg>
  );
}

export function PlusIcon({ size = 18 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function PaperclipIcon({ size = 18 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M8 12.5 14.2 6.3a3 3 0 0 1 4.2 4.2l-8.4 8.4a4.2 4.2 0 0 1-6-6L12.6 4.4" />
    </svg>
  );
}

export function MicIcon({ size = 18 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="9" y="3.5" width="6" height="10" rx="3" />
      <path d="M6.5 11a5.5 5.5 0 0 0 11 0M12 16.5V20" />
    </svg>
  );
}

export function SendIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M12 19V6M6.5 11.5 12 6l5.5 5.5" />
    </svg>
  );
}

export function StopIcon({ size = 14 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function CloseIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}
