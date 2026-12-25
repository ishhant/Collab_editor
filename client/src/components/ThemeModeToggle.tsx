import { useTheme, type ThemePreference } from '../context/ThemeContext';
import { MoonIcon, SunIcon, MonitorIcon } from './Icons';

interface ThemeModeToggleProps {
  compact?: boolean;
  fullWidth?: boolean;
}

const MODES: Array<{ id: ThemePreference; label: string; title: string }> = [
  { id: 'dark', label: 'Dark', title: 'Always dark' },
  { id: 'light', label: 'Light', title: 'Always light' },
  { id: 'system', label: 'System', title: 'Match browser setting' }
];

export const ThemeModeToggle = ({ compact = false, fullWidth = true }: ThemeModeToggleProps) => {
  const { preference, setPreference } = useTheme();

  const renderIcon = (id: ThemePreference) => {
    const iconSize = compact ? 13 : 14;
    if (id === 'dark') return <MoonIcon size={iconSize} />;
    if (id === 'light') return <SunIcon size={iconSize} />;
    return <MonitorIcon size={iconSize} />;
  };

  return (
    <div
      role="group"
      aria-label="Appearance mode"
      style={{
        display: fullWidth ? 'grid' : 'inline-flex',
        gridTemplateColumns: fullWidth ? 'repeat(3, 1fr)' : undefined,
        backgroundColor: 'var(--surface-muted)',
        border: '1px solid var(--border)',
        borderRadius: '6px',
        padding: '2px',
        gap: '2px'
      }}
    >
      {MODES.map((mode) => {
        const active = preference === mode.id;
        return (
          <button
            key={mode.id}
            type="button"
            title={mode.title}
            aria-pressed={active}
            onClick={() => setPreference(mode.id)}
            style={{
              height: compact ? '26px' : '28px',
              padding: compact ? '0 8px' : '0 10px',
              borderRadius: '4px',
              border: active ? '1px solid var(--border)' : '1px solid transparent',
              backgroundColor: active ? 'var(--surface)' : 'transparent',
              color: active ? 'var(--text)' : 'var(--text-muted)',
              fontSize: '12px',
              fontWeight: active ? 500 : 400,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              fontFamily: 'inherit',
              transition: 'background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease'
            }}
          >
            {renderIcon(mode.id)}
            <span>{mode.label}</span>
          </button>
        );
      })}
    </div>
  );
};
