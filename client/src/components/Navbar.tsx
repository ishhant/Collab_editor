import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ActiveUser } from '../pages/Room';
import type { AuthUser } from '../context/AuthContext';
import { Avatar } from './Avatar';
import { useToast } from './Toast';

interface NavbarProps {
  roomTitle?: string;
  githubBranch?: string;
  activeUsers?: ActiveUser[];
  showRoomControls?: boolean;
  user?: AuthUser | null;
  githubConnected?: boolean;
  githubUsername?: string;
  onConnectGithub?: () => void;
  onDisconnectGithub?: () => void;
  onDownloadZip?: () => void;
  onPushGithub?: () => void;
  onLogout?: () => void;
}

const GithubMark = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

export const Navbar = ({
  roomTitle,
  githubBranch,
  activeUsers = [],
  showRoomControls = false,
  user = null,
  githubConnected = false,
  githubUsername = '',
  onConnectGithub,
  onDisconnectGithub,
  onDownloadZip,
  onPushGithub,
  onLogout
}: NavbarProps) => {
  const [openMenu, setOpenMenu] = useState<'share' | 'more' | 'profile' | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareAccess, setShareAccess] = useState<'edit' | 'view'>('edit');
  const navigate = useNavigate();
  const { showToast } = useToast();
  const navRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleCopyInvite = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    showToast('Invite link copied');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <header
      ref={navRef}
      style={{
        height: '52px',
        minHeight: '52px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 20px',
        backgroundColor: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
        color: 'var(--text)',
        position: 'relative',
        zIndex: 50
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
        <button
          onClick={() => navigate('/')}
          className="cs-btn-ghost"
          style={{
            padding: '4px 8px 4px 4px',
            fontSize: '15px',
            fontWeight: 600,
            color: 'var(--text)',
            letterSpacing: '-0.2px',
            flexShrink: 0
          }}
        >
          <svg width="22" height="22" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="8" fill="#6366F1" />
            <path d="M21.5 11.2A6.8 6.8 0 0 0 16.3 9C12.3 9 9.5 11.9 9.5 16s2.8 7 6.8 7c2.1 0 3.9-.8 5.2-2.2" fill="none" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
          </svg>
          <span>CoSync</span>
        </button>

        {showRoomControls && (
          <>
            <span style={{ color: 'var(--border-hover)', fontSize: '14px' }}>/</span>
            <button
              onClick={() => navigate('/')}
              className="cs-btn-ghost cs-hide-mobile"
              style={{ padding: '4px 8px', fontSize: '13px', flexShrink: 0 }}
            >
              Workspaces
            </button>
            <span className="cs-hide-mobile" style={{ color: 'var(--border-hover)', fontSize: '14px' }}>/</span>
            <span style={{
              color: 'var(--text)',
              fontSize: '13.5px',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}>
              {roomTitle || 'Workspace'}
            </span>
          </>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        {showRoomControls && activeUsers.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', marginRight: '4px' }}>
            {activeUsers.slice(0, 4).map((activeUser, index) => (
              <div
                key={activeUser.id}
                style={{
                  marginLeft: index > 0 ? '-6px' : '0',
                  zIndex: activeUsers.length - index
                }}
              >
                <Avatar
                  name={activeUser.name}
                  picture={activeUser.picture}
                  size={28}
                  ringColor={activeUser.color}
                  showStatusDot={true}
                  title={activeUser.activeFile ? `${activeUser.name} — editing ${activeUser.activeFile}` : `${activeUser.name} — online`}
                />
              </div>
            ))}
            {activeUsers.length > 4 && (
              <span style={{
                marginLeft: '6px',
                fontSize: '12px',
                color: 'var(--muted)',
                fontWeight: 500
              }}>
                +{activeUsers.length - 4}
              </span>
            )}
          </div>
        )}

        {showRoomControls && onPushGithub && (
          <button
            onClick={onPushGithub}
            title="Push changes to GitHub"
            className="cs-btn-secondary cs-hide-mobile"
            style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
          >
            <GithubMark />
            <span>Push</span>
            {githubBranch && (
              <span style={{
                fontSize: '11px',
                color: 'var(--muted)',
                fontFamily: 'monospace',
                backgroundColor: 'var(--bg)',
                padding: '1px 6px',
                borderRadius: '4px',
                border: '1px solid var(--border)'
              }}>
                {githubBranch}
              </span>
            )}
          </button>
        )}

        {showRoomControls && (
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setOpenMenu(prev => (prev === 'share' ? null : 'share'))}
              className="cs-btn-primary"
              style={{ height: '32px', padding: '0 14px', fontSize: '12.5px' }}
            >
              Share
            </button>

            {openMenu === 'share' && (
              <div
                className="cs-popover"
                style={{
                  position: 'absolute',
                  top: '40px',
                  right: 0,
                  width: '320px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                  zIndex: 200
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>
                    Share workspace
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                    Collaborators signed in with Google can join via link.
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    readOnly
                    value={window.location.href}
                    className="cs-input"
                    style={{ flex: 1, height: '34px', padding: '0 10px', fontSize: '12px', fontFamily: 'monospace' }}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                  />
                  <button
                    onClick={handleCopyInvite}
                    className="cs-btn-primary"
                    style={{ height: '34px', minWidth: '84px', padding: '0 12px', fontSize: '12px' }}
                  >
                    {copied ? 'Copied' : 'Copy link'}
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '8px', borderTop: '1px solid var(--border)' }}>
                  <span style={{ fontSize: '12.5px', color: 'var(--muted)' }}>Link access</span>
                  <select
                    value={shareAccess}
                    onChange={(e) => setShareAccess(e.target.value as 'edit' | 'view')}
                    className="cs-input"
                    style={{ height: '30px', padding: '0 8px', fontSize: '12px', backgroundColor: 'var(--raised)' }}
                  >
                    <option value="edit">Can edit</option>
                    <option value="view">Signed-in users</option>
                  </select>
                </div>

                {activeUsers.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
                      Active now ({activeUsers.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                      {activeUsers.map((u) => (
                        <div key={u.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <Avatar name={u.name} picture={u.picture} size={24} showStatusDot={true} />
                            <span style={{ fontSize: '12.5px', color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {u.name}
                            </span>
                          </div>
                          {u.activeFile && (
                            <span style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace', flexShrink: 0 }}>
                              {u.activeFile}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {showRoomControls && (onDownloadZip || onPushGithub) && (
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setOpenMenu(prev => (prev === 'more' ? null : 'more'))}
              title="More workspace actions"
              className="cs-btn-secondary"
              style={{ width: '32px', height: '32px', padding: 0, fontSize: '15px' }}
            >
              ⋯
            </button>

            {openMenu === 'more' && (
              <div
                className="cs-popover"
                style={{
                  position: 'absolute',
                  top: '40px',
                  right: 0,
                  width: '190px',
                  padding: '6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                  zIndex: 200
                }}
              >
                {onPushGithub && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onPushGithub();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <GithubMark />
                    <span>Push to GitHub</span>
                  </button>
                )}
                {onDownloadZip && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onDownloadZip();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M8 2v8" />
                      <path d="M4.5 7L8 10.5 11.5 7" />
                      <path d="M2.5 12.5v1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1" />
                    </svg>
                    <span>Export ZIP</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    navigate('/');
                  }}
                  className="cs-nav-item"
                  style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                >
                  <span>All Workspaces</span>
                </button>
              </div>
            )}
          </div>
        )}

        {user && (
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setOpenMenu(prev => (prev === 'profile' ? null : 'profile'))}
              title="Account menu"
              className="cs-btn-secondary"
              style={{
                height: '32px',
                padding: '0 10px 0 4px',
                borderRadius: '999px',
                gap: '8px'
              }}
            >
              <Avatar name={user.name} picture={user.picture} size={24} />
              <span className="cs-hide-mobile" style={{ fontSize: '12.5px', fontWeight: 500 }}>
                {user.name}
              </span>
              <span style={{ fontSize: '10px', color: 'var(--muted)' }}>▾</span>
            </button>

            {openMenu === 'profile' && (
              <div
                className="cs-popover"
                style={{
                  position: 'absolute',
                  top: '40px',
                  right: 0,
                  width: '250px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  zIndex: 200
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingBottom: '10px', borderBottom: '1px solid var(--border)' }}>
                  <Avatar name={user.name} picture={user.picture} size={32} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {user.name}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {user.email}
                    </div>
                  </div>
                </div>

                {(onConnectGithub || onDisconnectGithub) && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingBottom: '10px', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--text)' }}>
                      <GithubMark />
                      <span>{githubConnected ? `@${githubUsername}` : 'GitHub not linked'}</span>
                    </div>
                    {githubConnected && onDisconnectGithub ? (
                      <button
                        onClick={() => {
                          setOpenMenu(null);
                          onDisconnectGithub();
                        }}
                        className="cs-btn-danger-outline"
                        style={{ height: '26px', padding: '0 8px', fontSize: '11.5px' }}
                      >
                        Disconnect
                      </button>
                    ) : onConnectGithub ? (
                      <button
                        onClick={() => {
                          setOpenMenu(null);
                          onConnectGithub();
                        }}
                        className="cs-btn-secondary"
                        style={{ height: '26px', padding: '0 8px', fontSize: '11.5px' }}
                      >
                        Connect
                      </button>
                    ) : null}
                  </div>
                )}

                {onLogout && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onLogout();
                    }}
                    className="cs-nav-item cs-btn-danger"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', color: 'var(--muted)' }}
                  >
                    Sign out
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
