import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ActiveUser } from '../pages/Room';
import type { AuthUser } from '../context/AuthContext';

interface NavbarProps {
  roomName?: string;
  activeUsers?: ActiveUser[];
  showShare?: boolean;
  showDashboardLink?: boolean;
  user?: AuthUser | null;
  onDownloadZip?: () => void;
  onLogout?: () => void;
}

export const Navbar = ({
  roomName = 'Workspaces',
  activeUsers = [],
  showShare = false,
  showDashboardLink = false,
  user = null,
  onDownloadZip,
  onLogout
}: NavbarProps) => {
  const [copied, setCopied] = useState(false);
  const navigate = useNavigate();

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <header style={{
      height: '48px',
      minHeight: '48px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '0 20px',
      backgroundColor: '#0c0c0e',
      borderBottom: '1px solid #222226',
      color: '#fafafa'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
        <div
          onClick={() => navigate('/')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontWeight: 600,
            fontSize: '14px',
            letterSpacing: '-0.2px',
            cursor: 'pointer',
            flexShrink: 0,
            color: '#fafafa'
          }}
        >
          <span style={{
            width: '18px',
            height: '18px',
            borderRadius: '4px',
            backgroundColor: '#fafafa',
            color: '#09090b',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '11px',
            fontWeight: 800
          }}>
            C
          </span>
          <span>CoSync</span>
        </div>

        <span style={{ color: '#3f3f46', fontSize: '14px' }}>/</span>

        {showDashboardLink && (
          <>
            <button
              onClick={() => navigate('/')}
              className="cs-btn-ghost"
              style={{
                padding: '4px 8px',
                fontSize: '13px',
                flexShrink: 0
              }}
            >
              Workspaces
            </button>
            <span style={{ color: '#3f3f46', fontSize: '14px' }}>/</span>
          </>
        )}

        <span style={{
          color: '#a1a1aa',
          fontSize: '13px',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis'
        }}>
          {roomName}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
        {activeUsers.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', marginRight: '4px' }}>
            {activeUsers.map((activeUser, index) => (
              activeUser.picture ? (
                <img
                  key={activeUser.id}
                  src={activeUser.picture}
                  alt={activeUser.name}
                  title={activeUser.name}
                  referrerPolicy="no-referrer"
                  style={{
                    width: '26px',
                    height: '26px',
                    borderRadius: '50%',
                    objectFit: 'cover',
                    border: `2px solid ${activeUser.color}`,
                    marginLeft: index > 0 ? '-6px' : '0',
                    zIndex: activeUsers.length - index
                  }}
                />
              ) : (
                <div
                  key={activeUser.id}
                  title={activeUser.name}
                  style={{
                    width: '26px',
                    height: '26px',
                    borderRadius: '50%',
                    backgroundColor: activeUser.color,
                    color: '#09090b',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '10px',
                    fontWeight: 700,
                    border: '2px solid #0c0c0e',
                    marginLeft: index > 0 ? '-6px' : '0',
                    zIndex: activeUsers.length - index,
                    textTransform: 'uppercase'
                  }}
                >
                  {activeUser.name.substring(0, 2)}
                </div>
              )
            ))}
          </div>
        )}

        {onDownloadZip && (
          <button
            onClick={onDownloadZip}
            title="Download workspace as ZIP"
            className="cs-btn-secondary"
            style={{
              padding: '5px 11px',
              fontSize: '12px'
            }}
          >
            Export ZIP
          </button>
        )}

        {showShare && (
          <button
            onClick={handleShare}
            className="cs-btn-primary"
            style={{
              padding: '5px 12px',
              fontSize: '12px'
            }}
          >
            {copied ? 'Copied' : 'Share'}
          </button>
        )}

        {user && !showShare && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '3px 10px 3px 4px',
            backgroundColor: '#141417',
            border: '1px solid #222226',
            borderRadius: '999px'
          }}>
            {user.picture ? (
              <img
                src={user.picture}
                alt={user.name}
                referrerPolicy="no-referrer"
                style={{ width: '22px', height: '22px', borderRadius: '50%', objectFit: 'cover' }}
              />
            ) : (
              <div style={{
                width: '22px',
                height: '22px',
                borderRadius: '50%',
                backgroundColor: '#27272a',
                color: '#fafafa',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '10px',
                fontWeight: 600,
                textTransform: 'uppercase'
              }}>
                {user.name.substring(0, 2)}
              </div>
            )}
            <span style={{ fontSize: '12px', fontWeight: 500, color: '#e4e4e7' }}>
              {user.name}
            </span>
          </div>
        )}

        {onLogout && (
          <button
            onClick={onLogout}
            className="cs-btn-ghost"
            style={{
              padding: '5px 10px',
              fontSize: '12px'
            }}
          >
            Sign out
          </button>
        )}
      </div>
    </header>
  );
};
