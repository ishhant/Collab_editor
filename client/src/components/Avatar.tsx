import { useState } from 'react';

interface AvatarProps {
  name: string;
  picture?: string;
  size?: number;
  ringColor?: string;
  showStatusDot?: boolean;
  isSpeaking?: boolean;
  title?: string;
}

const AVATAR_PALETTE = ['#27272A', '#334155', '#1E3A5F', '#1F4E5F', '#3F3F46'];

const getAvatarColor = (seed: string) => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
};

export const Avatar = ({
  name,
  picture,
  size = 28,
  ringColor,
  showStatusDot = false,
  isSpeaking = false,
  title
}: AvatarProps) => {
  const [imgFailed, setImgFailed] = useState(false);
  const avatarBg = getAvatarColor(name || 'User');

  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';

  const useImage = Boolean(picture) && !imgFailed;

  return (
    <div
      title={title || name}
      className={isSpeaking ? 'cs-avatar-speaking' : undefined}
      style={{
        position: 'relative',
        width: `${size}px`,
        height: `${size}px`,
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}
    >
      {useImage ? (
        <img
          src={picture}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: '50%',
            objectFit: 'cover',
            border: isSpeaking ? '2px solid var(--success-dot)' : (ringColor ? `2px solid ${ringColor}` : '1px solid var(--border)'),
            backgroundColor: avatarBg
          }}
        />
      ) : (
        <div style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '50%',
          backgroundColor: avatarBg,
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: `${Math.max(10, Math.round(size * 0.38))}px`,
          fontWeight: 600,
          border: isSpeaking ? '2px solid var(--success-dot)' : (ringColor ? `2px solid ${ringColor}` : '1px solid var(--border)'),
          letterSpacing: '0.2px',
          userSelect: 'none'
        }}>
          {initials}
        </div>
      )}

      {showStatusDot && (
        <span style={{
          position: 'absolute',
          right: '0px',
          bottom: '0px',
          width: size <= 24 ? '7px' : '8px',
          height: size <= 24 ? '7px' : '8px',
          borderRadius: '50%',
          backgroundColor: 'var(--success-dot)',
          border: '1.5px solid var(--surface)'
        }} />
      )}
    </div>
  );
};
