import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';
import { Navbar } from '../components/Navbar';

interface WorkspaceSummary {
  roomId: string;
  name: string;
  fileCount: number;
  updatedAt: string;
}

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

export const Home = () => {
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, logout } = useAuth();

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [joinInput, setJoinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [authError, setAuthError] = useState('');

  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  const maxWorkspaces = 2;
  const isLimitReached = workspaces.length >= maxWorkspaces;

  useEffect(() => {
    if (!user || !token) {
      setWorkspaces([]);
      return;
    }

    const fetchWorkspaces = async () => {
      setIsLoadingRooms(true);
      setErrorMsg('');
      try {
        const res = await fetch(`${API_URL}/api/rooms`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 401) {
          logout();
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load workspaces');
        }
        setWorkspaces(data.rooms || []);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load workspaces');
      } finally {
        setIsLoadingRooms(false);
      }
    };

    fetchWorkspaces();
  }, [user, token]);

  const handleCreateWorkspace = async () => {
    if (!token || isCreating || isLimitReached) return;
    setIsCreating(true);
    setErrorMsg('');

    try {
      const res = await fetch(`${API_URL}/api/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: workspaceName.trim() || 'Untitled Workspace' })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create workspace');
      }

      setWorkspaces(prev => [data.room, ...prev]);
      setWorkspaceName('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create workspace');
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteWorkspace = async (roomId: string, name: string) => {
    if (!token) return;
    const confirmed = window.confirm(`Delete "${name}"? This cannot be undone.`);
    if (!confirmed) return;

    setErrorMsg('');
    try {
      const res = await fetch(`${API_URL}/api/rooms/${roomId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete workspace');
      }
      setWorkspaces(prev => prev.filter(w => w.roomId !== roomId));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete workspace');
    }
  };

  const handleCopyLink = (roomId: string) => {
    const shareUrl = `${window.location.origin}/room/${roomId}`;
    navigator.clipboard.writeText(shareUrl);
    setCopiedId(roomId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const startRename = (ws: WorkspaceSummary) => {
    setEditingRoomId(ws.roomId);
    setEditingName(ws.name);
    setErrorMsg('');
  };

  const handleRenameWorkspace = async (roomId: string) => {
    if (!token) return;
    const trimmed = editingName.trim();
    if (!trimmed) {
      setEditingRoomId(null);
      return;
    }

    setErrorMsg('');
    try {
      const res = await fetch(`${API_URL}/api/rooms/${roomId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: trimmed })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to rename workspace');
      }
      setWorkspaces(prev => prev.map(w => (w.roomId === roomId ? data.room : w)));
      setEditingRoomId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rename workspace');
    }
  };

  const handleJoinRoom = () => {
    const raw = joinInput.trim();
    if (!raw) return;

    const match = raw.match(/\/room\/([^/?#]+)/);
    const targetId = match ? match[1] : raw;
    navigate(`/room/${targetId}`);
  };

  const formatDate = (isoString: string) => {
    try {
      return new Date(isoString).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric'
      });
    } catch {
      return '';
    }
  };

  return (
    <div style={{
      height: '100vh',
      width: '100vw',
      display: 'flex',
      flexDirection: 'column',
      backgroundColor: '#09090b',
      color: '#fafafa',
      overflow: 'hidden'
    }}>
      <Navbar
        roomName={user ? 'Workspaces' : 'Sign in'}
        user={user}
        onLogout={user ? logout : undefined}
      />

      {isAuthLoading ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#71717a', fontSize: '13px' }}>
          Loading...
        </div>
      ) : !user ? (
        <div style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px'
        }}>
          <div style={{
            width: '100%',
            maxWidth: '380px',
            backgroundColor: '#0c0c0e',
            border: '1px solid #222226',
            borderRadius: '10px',
            padding: '32px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: '20px'
          }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              backgroundColor: '#fafafa',
              color: '#09090b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '18px',
              fontWeight: 800
            }}>
              C
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 600, letterSpacing: '-0.3px' }}>
                Sign in to CoSync
              </h1>
              <p style={{ margin: 0, fontSize: '13px', color: '#a1a1aa', lineHeight: 1.5 }}>
                Real-time collaborative code editor. Create workspaces and share invite links.
              </p>
            </div>

            {hasGoogleClientId ? (
              <div style={{ width: '100%', display: 'flex', justifyContent: 'center', paddingTop: '4px' }}>
                <GoogleLogin
                  onSuccess={async (credentialResponse) => {
                    if (credentialResponse.credential) {
                      try {
                        setAuthError('');
                        await loginWithGoogle(credentialResponse.credential);
                      } catch (err) {
                        setAuthError(err instanceof Error ? err.message : 'Login failed');
                      }
                    }
                  }}
                  onError={() => setAuthError('Google Sign-In failed')}
                  theme="filled_black"
                  shape="rectangular"
                  text="continue_with"
                />
              </div>
            ) : (
              <div style={{ fontSize: '12px', color: '#a1a1aa' }}>
                Missing VITE_GOOGLE_CLIENT_ID
              </div>
            )}

            {authError && (
              <div style={{ color: '#f87171', fontSize: '12px' }}>
                {authError}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          <aside style={{
            width: '248px',
            minWidth: '248px',
            backgroundColor: '#0c0c0e',
            borderRight: '1px solid #222226',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '16px 12px',
            overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div style={{ padding: '0 6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#71717a', letterSpacing: '0.5px' }}>
                    WORKSPACES
                  </span>
                  <span style={{ fontSize: '11px', fontWeight: 500, color: '#a1a1aa' }}>
                    {workspaces.length} / {maxWorkspaces}
                  </span>
                </div>
                <div style={{ width: '100%', height: '3px', backgroundColor: '#18181b', borderRadius: '999px', overflow: 'hidden' }}>
                  <div style={{
                    width: `${(workspaces.length / maxWorkspaces) * 100}%`,
                    height: '100%',
                    backgroundColor: isLimitReached ? '#a1a1aa' : '#fafafa',
                    transition: 'width 0.2s ease'
                  }} />
                </div>
              </div>

              <div>
                <div style={{ padding: '0 6px', fontSize: '11px', fontWeight: 600, color: '#71717a', letterSpacing: '0.5px', marginBottom: '6px' }}>
                  RECENT
                </div>
                {workspaces.length === 0 ? (
                  <div style={{ padding: '6px', fontSize: '12px', color: '#52525b' }}>
                    No workspaces yet
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    {workspaces.map((ws) => (
                      <button
                        key={ws.roomId}
                        onClick={() => navigate(`/room/${ws.roomId}`)}
                        className="cs-nav-item"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          width: '100%',
                          padding: '7px 8px',
                          fontSize: '13px',
                          fontWeight: 500,
                          textAlign: 'left'
                        }}
                      >
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ws.name}
                        </span>
                        <span style={{ fontSize: '11px', color: '#52525b', fontFamily: 'monospace' }}>
                          →
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ padding: '0 6px' }}>
                <div style={{ fontSize: '11px', fontWeight: 600, color: '#71717a', letterSpacing: '0.5px', marginBottom: '8px' }}>
                  JOIN ROOM
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <input
                    type="text"
                    placeholder="Paste link or room ID"
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
                    className="cs-input"
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      fontSize: '12px'
                    }}
                  />
                  <button
                    onClick={handleJoinRoom}
                    className="cs-btn-secondary"
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      fontSize: '12px'
                    }}
                  >
                    Join
                  </button>
                </div>
              </div>
            </div>

            <div style={{
              padding: '12px 6px 0',
              borderTop: '1px solid #222226',
              fontSize: '11px',
              color: '#52525b'
            }}>
              CoSync Editor
            </div>
          </aside>

          <main style={{
            flex: 1,
            overflowY: 'auto',
            padding: '32px 40px',
            display: 'flex',
            flexDirection: 'column',
            gap: '24px'
          }}>
            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '16px',
              paddingBottom: '20px',
              borderBottom: '1px solid #222226'
            }}>
              <div>
                <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 600, letterSpacing: '-0.3px' }}>
                  Workspaces
                </h1>
                <p style={{ margin: '4px 0 0', color: '#71717a', fontSize: '13px' }}>
                  Create up to 2 persistent workspaces and share invite links.
                </p>
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input
                  type="text"
                  placeholder={isLimitReached ? 'Limit reached (2/2)' : 'Workspace name...'}
                  value={workspaceName}
                  disabled={isLimitReached || isCreating}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreateWorkspace()}
                  className="cs-input"
                  style={{
                    width: '220px',
                    padding: '8px 12px',
                    fontSize: '13px',
                    opacity: isLimitReached ? 0.5 : 1
                  }}
                />
                <button
                  onClick={handleCreateWorkspace}
                  disabled={isLimitReached || isCreating}
                  className="cs-btn-primary"
                  style={{
                    padding: '8px 14px',
                    fontSize: '13px'
                  }}
                >
                  {isCreating ? 'Creating...' : 'New workspace'}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div style={{
                backgroundColor: 'rgba(248, 113, 113, 0.08)',
                border: '1px solid rgba(248, 113, 113, 0.25)',
                color: '#f87171',
                padding: '10px 14px',
                borderRadius: '6px',
                fontSize: '13px'
              }}>
                {errorMsg}
              </div>
            )}

            {isLoadingRooms ? (
              <div style={{ color: '#71717a', padding: '40px 0', textAlign: 'center', fontSize: '13px' }}>
                Loading workspaces...
              </div>
            ) : workspaces.length === 0 ? (
              <div style={{
                backgroundColor: '#0c0c0e',
                border: '1px dashed #27272a',
                borderRadius: '8px',
                padding: '48px 24px',
                textAlign: 'center',
                color: '#71717a'
              }}>
                <div style={{ fontSize: '14px', fontWeight: 500, color: '#e4e4e7', marginBottom: '4px' }}>
                  No workspaces yet
                </div>
                <div style={{ fontSize: '13px' }}>
                  Enter a name above and click New workspace to get started.
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {workspaces.map((ws) => (
                  <div
                    key={ws.roomId}
                    className="cs-row"
                    style={{
                      padding: '16px 20px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '16px'
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '200px', flex: 1 }}>
                      {editingRoomId === ws.roomId ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', maxWidth: '340px' }}>
                          <input
                            autoFocus
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleRenameWorkspace(ws.roomId);
                              if (e.key === 'Escape') setEditingRoomId(null);
                            }}
                            className="cs-input"
                            style={{ flex: 1, padding: '5px 8px', fontSize: '13px' }}
                          />
                          <button
                            onClick={() => handleRenameWorkspace(ws.roomId)}
                            className="cs-btn-primary"
                            style={{ padding: '5px 10px', fontSize: '12px' }}
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingRoomId(null)}
                            className="cs-btn-secondary"
                            style={{ padding: '5px 10px', fontSize: '12px' }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span style={{ fontSize: '14px', fontWeight: 600, color: '#fafafa' }}>
                            {ws.name}
                          </span>
                          <span style={{
                            fontSize: '11px',
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                            color: '#71717a'
                          }}>
                            {ws.roomId.slice(0, 8)}
                          </span>
                        </div>
                      )}
                      <div style={{ fontSize: '12px', color: '#71717a' }}>
                        {ws.fileCount} files {ws.updatedAt ? `· Updated ${formatDate(ws.updatedAt)}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        onClick={() => startRename(ws)}
                        className="cs-btn-ghost"
                        style={{ padding: '6px 10px', fontSize: '12px' }}
                      >
                        Rename
                      </button>
                      <button
                        onClick={() => handleCopyLink(ws.roomId)}
                        className="cs-btn-secondary"
                        style={{ padding: '6px 12px', fontSize: '12px' }}
                      >
                        {copiedId === ws.roomId ? 'Copied' : 'Copy link'}
                      </button>
                      <button
                        onClick={() => navigate(`/room/${ws.roomId}`)}
                        className="cs-btn-primary"
                        style={{ padding: '6px 14px', fontSize: '12px' }}
                      >
                        Open
                      </button>
                      <button
                        onClick={() => handleDeleteWorkspace(ws.roomId, ws.name)}
                        className="cs-btn-ghost cs-btn-danger"
                        style={{ padding: '6px 10px', fontSize: '12px', color: '#71717a' }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
};
