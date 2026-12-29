import type { CSSProperties } from 'react';

interface IconProps {
  size?: number;
  color?: string;
  style?: CSSProperties;
}

const baseProps = (size: number, color: string, style?: CSSProperties) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: color,
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  style: { flexShrink: 0, ...style }
});

export const BrandMark = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" style={{ flexShrink: 0 }}>
    <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="var(--brand-bg)" stroke="var(--brand-border)" />
    <path d="M12.5 11L7.5 16L12.5 21" fill="none" stroke="var(--brand-fg)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M19.5 11L24.5 16L19.5 21" fill="none" stroke="var(--brand-fg)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="16" cy="16" r="1.9" fill="var(--brand-fg)" />
  </svg>
);

export const PlusIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

export const CloseIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

export const CheckIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

export const ArrowRightIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <line x1="5" y1="12" x2="19" y2="12" />
    <polyline points="12 5 19 12 12 19" />
  </svg>
);

export const ArrowLeftIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="12 19 5 12 12 5" />
  </svg>
);

export const ArrowUpRightIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <line x1="7" y1="17" x2="17" y2="7" />
    <polyline points="7 7 17 7 17 17" />
  </svg>
);

export const MoreHorizontalIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
    <circle cx="5" cy="12" r="1" />
  </svg>
);

export const ChevronDownIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

export const ChevronRightIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

export const SearchIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

export const FileIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
  </svg>
);

export const FilePlusIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="12" y1="18" x2="12" y2="12" />
    <line x1="9" y1="15" x2="15" y2="15" />
  </svg>
);

export const FolderIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
  </svg>
);

export const FolderPlusIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    <line x1="12" y1="11" x2="12" y2="17" />
    <line x1="9" y1="14" x2="15" y2="14" />
  </svg>
);

export const GitBranchIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <line x1="6" y1="3" x2="6" y2="15" />
    <circle cx="18" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M18 9a9 9 0 0 1-9 9" />
  </svg>
);

export const SettingsIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

export const CopyIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

export const EditIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
);

export const TrashIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </svg>
);

export const PinIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <line x1="12" y1="17" x2="12" y2="22" />
    <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" />
  </svg>
);

export const UploadIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
);

export const DownloadIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

export const RefreshIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polyline points="23 4 23 10 17 10" />
    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
  </svg>
);

export const MicIcon = ({ muted = false, size = 16, color = 'currentColor', style }: IconProps & { muted?: boolean }) => (
  <svg {...baseProps(size, color, style)}>
    {muted ? (
      <>
        <line x1="1" y1="1" x2="23" y2="23" />
        <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
        <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </>
    ) : (
      <>
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </>
    )}
  </svg>
);

export const CodeIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polyline points="16 18 22 12 16 6" />
    <polyline points="8 6 2 12 8 18" />
  </svg>
);

export const TerminalIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polyline points="4 17 10 11 4 5" />
    <line x1="12" y1="19" x2="20" y2="19" />
  </svg>
);

export const CommandIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
  </svg>
);

export const KeyboardIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="2" y="4" width="20" height="16" rx="2" ry="2" />
    <path d="M6 8h.001M10 8h.001M14 8h.001M18 8h.001M8 12h.001M12 12h.001M16 12h.001M7 16h10" />
  </svg>
);

export const CompassIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <circle cx="12" cy="12" r="10" />
    <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
  </svg>
);

export const EyeIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const LockIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

export const UnlockIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 9.9-1" />
  </svg>
);

export const UsersIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

export const ShieldIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </svg>
);

export const LayoutGridIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </svg>
);

export const FileTextIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="16" y1="13" x2="8" y2="13" />
    <line x1="16" y1="17" x2="8" y2="17" />
  </svg>
);

export const LogOutIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
);

export const AlertCircleIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="8" x2="12" y2="12" />
    <line x1="12" y1="16" x2="12.01" y2="16" />
  </svg>
);

export const LayersIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 17 12 22 22 17" />
    <polyline points="2 12 12 17 22 12" />
  </svg>
);

export const WrapTextIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <line x1="3" y1="6" x2="21" y2="6" />
    <path d="M3 12h15a3 3 0 1 1 0 6h-4" />
    <polyline points="16 16 14 18 16 20" />
    <line x1="3" y1="18" x2="10" y2="18" />
  </svg>
);

export const PanelLeftIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
    <line x1="9" y1="3" x2="9" y2="21" />
  </svg>
);

export const UserCheckIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="8.5" cy="7" r="4" />
    <polyline points="17 11 19 13 23 9" />
  </svg>
);

export const BanIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <circle cx="12" cy="12" r="10" />
    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
  </svg>
);

export const SunIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <circle cx="12" cy="12" r="4" />
    <line x1="12" y1="2" x2="12" y2="4" />
    <line x1="12" y1="20" x2="12" y2="22" />
    <line x1="4.93" y1="4.93" x2="6.34" y2="6.34" />
    <line x1="17.66" y1="17.66" x2="19.07" y2="19.07" />
    <line x1="2" y1="12" x2="4" y2="12" />
    <line x1="20" y1="12" x2="22" y2="12" />
    <line x1="6.34" y1="17.66" x2="4.93" y2="19.07" />
    <line x1="19.07" y1="4.93" x2="17.66" y2="6.34" />
  </svg>
);

export const MoonIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

export const MonitorIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </svg>
);

export const GithubIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
    <path d="M9 18c-4.51 2-5-2-7-2" />
  </svg>
);

export const LinkIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);

export const PauseIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </svg>
);

export const PlayIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <polygon points="5 3 19 12 5 21 5 3" />
  </svg>
);

export const ClockIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
);

export const ClipboardIcon = ({ size = 16, color = 'currentColor', style }: IconProps) => (
  <svg {...baseProps(size, color, style)}>
    <rect x="8" y="2" width="8" height="4" rx="1" />
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    <line x1="9" y1="12" x2="15" y2="12" />
    <line x1="9" y1="16" x2="13" y2="16" />
  </svg>
);
