import { useId } from "react";
import type { HeaderIconChoice } from "../shared/types";

type IconProps = { size?: number };

export function AppLogo({ size = 16 }: IconProps) {
  return (
    <svg className="app-mark" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <ellipse cx="12" cy="12" rx="10" ry="4.15" stroke="currentColor" strokeWidth="1.75" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="10" ry="4.15" stroke="currentColor" strokeWidth="1.75" transform="rotate(-60 12 12)" />
      <ellipse cx="12" cy="12" rx="10" ry="4.15" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" />
    </svg>
  );
}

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

export function DownIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 4.5v13M5.5 12.5 12 19l6.5-6.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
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

export function GearIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3V20.5M4.8 6.6l1.6 1.6M17.6 15.8l1.6 1.6M3.5 12h2.2M18.3 12H20.5M4.8 17.4l1.6-1.6M17.6 8.2l1.6-1.6" />
    </svg>
  );
}

export function ShareIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M12 16V5M8 8.5 12 4.5 16 8.5" />
      <path d="M6 13.5V18a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 18v-4.5" />
    </svg>
  );
}

export function BackIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}><path d="M14.5 6 9 12l5.5 6" /></svg>
  );
}

export function ForwardIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}><path d="M9.5 6 15 12l-5.5 6" /></svg>
  );
}

export function ReloadIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M19 12a7 7 0 1 1-2-4.9" />
      <path d="M19 5v4.2h-4.2" />
    </svg>
  );
}

export function BellIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M6.5 16.5a5.5 5.5 0 0 0 11 0" />
      <path d="M7 16.5V10a5 5 0 0 1 10 0v6.5" />
      <path d="M5.5 16.5h13" />
    </svg>
  );
}

export function HeaderButtonIcon({ choice, size = 16 }: { choice: HeaderIconChoice; size?: number }) {
  if (choice === "bell") return <BellIcon size={size} />;
  if (choice === "mic") return <MicIcon size={size} />;
  return <AppLogo size={size} />;
}

export function PanelIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="4" y="4.5" width="16" height="15" rx="2" />
      <path d="M14 4.5v15" />
    </svg>
  );
}

export function PageIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M7 4.5h7.5L19 9v10.5H7V4.5Z" />
      <path d="M14.5 4.5V9H19" />
      <path d="M10 13h6M10 16.5h4" />
    </svg>
  );
}

export function HomeIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M4.5 11 12 4.5 19.5 11" />
      <path d="M7 10.5V19h10v-8.5" />
    </svg>
  );
}

export function PhoneIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="8" y="3.5" width="8" height="17" rx="2" />
      <path d="M11 17.5h2" />
    </svg>
  );
}

export function ToolsIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.4" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4" />
    </svg>
  );
}

export function ExternalIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M10 6H6.5A1.5 1.5 0 0 0 5 7.5v10A1.5 1.5 0 0 0 6.5 19h10a1.5 1.5 0 0 0 1.5-1.5V14" />
      <path d="M13 5h6v6M19 5l-8 8" />
    </svg>
  );
}

export function GridIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="4" y="4" width="6" height="6" rx="1.2" />
      <rect x="14" y="4" width="6" height="6" rx="1.2" />
      <rect x="4" y="14" width="6" height="6" rx="1.2" />
      <path d="M17 14v6M14 17h6" />
    </svg>
  );
}

export function MonitorIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="3.5" y="4.5" width="17" height="11" rx="2" />
      <path d="M8 19.5h8M12 15.5v4" />
    </svg>
  );
}

export function ShieldIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M12 3.5 19 6.5v5.2c0 4.2-2.8 6.8-7 8.8-4.2-2-7-4.6-7-8.8V6.5L12 3.5Z" />
    </svg>
  );
}

export function VaultIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <circle cx="12" cy="12" r="2.2" />
      <path d="M12 6.5v2M12 15.5v2M6.5 12h2M15.5 12h2" />
    </svg>
  );
}

export function ChartIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M4 19.5h16" />
      <path d="M7 16V11M12 16V7M17 16v-3" />
    </svg>
  );
}

export function DriveIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect x="3.5" y="6.5" width="17" height="11" rx="2" />
      <path d="M7 17.5v2M17 17.5v2" />
      <circle cx="16.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function UpdateIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M12 16V6M8.5 9.5 12 6l3.5 3.5" />
      <path d="M5 18.5h14" />
    </svg>
  );
}

/** Halo ring with a down arrow — bottom-rail update affordance. Only the outer ring spins. */
export function HaloUpdateIcon({ size = 21, pulse = false }: IconProps & { pulse?: boolean }) {
  const uid = useId().replace(/:/g, "");
  const grad = `halo-update-grad-${uid}`;
  const glow = `halo-update-glow-${uid}`;
  const className = pulse ? "halo-update-icon halo-update-icon--pulse" : "halo-update-icon";
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <defs>
        <linearGradient id={grad} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7ed4ff" />
          <stop offset="45%" stopColor="#3da5ff" />
          <stop offset="100%" stopColor="#1b6fcc" />
        </linearGradient>
        <filter id={glow} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="1.1" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g className="halo-update-icon-ring">
        <circle cx="12" cy="12" r="8.75" stroke={`url(#${grad})`} strokeWidth="2.15" opacity="0.38" />
        <circle
          cx="12"
          cy="12"
          r="8.75"
          stroke={`url(#${grad})`}
          strokeWidth="2.35"
          strokeLinecap="round"
          strokeDasharray="16 39"
          filter={`url(#${glow})`}
        />
        <circle
          cx="12"
          cy="12"
          r="8.75"
          stroke="#ffffff"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeDasharray="4 51"
          opacity="0.95"
        />
      </g>
      <path
        className="halo-update-icon-arrow"
        d="M12 15.25V9.25M9.25 12.25 12 15l2.75-2.75"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LinkIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M10 13.5a3.5 3.5 0 0 0 5 0l2-2a3.5 3.5 0 0 0-5-5l-1 1" />
      <path d="M14 10.5a3.5 3.5 0 0 0-5 0l-2 2a3.5 3.5 0 0 0 5 5l1-1" />
    </svg>
  );
}

export function WaveIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M4 10v4M8 7v10M12 4.5v15M16 7v10M20 10v4" />
    </svg>
  );
}

export function MemoryIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M7 4.5h10v15l-5-2.5-5 2.5v-15Z" />
      <path d="M7 4.5a2.5 2.5 0 0 0-2.5 2.5V18" />
    </svg>
  );
}

export function SkillIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M8 7h11M8 12h11M8 17h11" />
      <path d="M4.5 7h.5M4.5 12h.5M4.5 17h.5" />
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

export function UsersIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

export function BriefcaseIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
      <rect width="20" height="14" x="2" y="6" rx="2" />
    </svg>
  );
}

export function ColumnsIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M9 3v18" />
      <path d="M15 3v18" />
    </svg>
  );
}

export function InboxIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
  );
}

export function FileTextIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </svg>
  );
}

export function FolderIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </svg>
  );
}

export function ClipboardListIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <rect width="8" height="4" x="8" y="2" rx="1" ry="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M12 11h4" />
      <path d="M12 16h4" />
      <path d="M8 11h.01" />
      <path d="M8 16h.01" />
    </svg>
  );
}

export function BookOpenIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <path d="M12 7v14" />
      <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
    </svg>
  );
}

export function CheckCircleIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function ClockIcon({ size = 16 }: IconProps) {
  return (
    <svg {...stroke(size)}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </svg>
  );
}
