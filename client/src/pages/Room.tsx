import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import JSZip from 'jszip';
import { Navbar } from '../components/Navbar';
import { Sidebar } from '../components/Sidebar';
import type { FileItem } from '../components/Sidebar';
import { Editor } from '../components/Editor';
import { useAuth } from '../context/AuthContext';

export interface ActiveUser {
  id: string;
  name: string;
  color: string;
  picture?: string;
}

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3003';

export const Room = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, logout } = useAuth();

  const [files, setFiles] = useState<FileItem[]>([]);
  const [roomTitle, setRoomTitle] = useState<string>('Workspace');
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>('');
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string>('');
  const [roomError, setRoomError] = useState<string>('');

  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [typingByFile, setTypingByFile] = useState<Record<string, string[]>>({});
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');

  const socketRef = useRef<WebSocket | null>(null);
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastTypingEmitRef = useRef<number>(0);
  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  useEffect(() => {
    if (isAuthLoading) return;
    if (!user || !token) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    const fetchRoomData = async () => {
      try {
        const response = await fetch(`${API_URL}/api/room/${roomId}`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        });
        if (response.status === 401) {
          logout();
          return;
        }
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load workspace');
        }
        setRoomError('');
        setRoomTitle(data.name || 'Workspace');
        const loadedFiles: FileItem[] = data.files || [];
        setFiles(loadedFiles);
        const firstFile = loadedFiles.find((f) => f.type !== 'folder');
        if (firstFile) {
          setOpenTabIds([firstFile.id]);
          setActiveFileId(firstFile.id);
        } else {
          setOpenTabIds([]);
          setActiveFileId('');
        }
      } catch (error) {
        console.error("Failed to fetch room data:", error);
        setRoomError(error instanceof Error ? error.message : 'Failed to load workspace');
      } finally {
        setIsLoading(false);
      }
    };

    fetchRoomData();

    const ws = new WebSocket(WS_URL);
    socketRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'join',
        roomId,
        userName: user.name,
        userPicture: user.picture || ''
      }));
    };

    ws.onerror = (error) => {
      console.error("WebSocket Error:", error);
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);

      if (data.type === 'code_change') {
        setFiles(prev => prev.map(file => {
          if (file.id === data.fileId) {
            return { ...file, content: data.content };
          }
          return file;
        }));
      } else if (data.type === 'room_users') {
        setActiveUsers(data.users);
      } else if (data.type === 'files_sync') {
        const synced: FileItem[] = data.files || [];
        setFiles(synced);
        const validIds = new Set(synced.filter((f) => f.type !== 'folder').map((f) => f.id));
        setOpenTabIds(prev => prev.filter((id) => validIds.has(id)));
      } else if (data.type === 'file_saved') {
        setSaveStatus('saved');
      } else if (data.type === 'user_typing') {
        const targetFileId: string = data.fileId;
        const typerName: string = data.userName || 'Someone';
        if (!targetFileId) return;

        setTypingByFile(prev => {
          const current = prev[targetFileId] || [];
          if (current.includes(typerName)) return prev;
          return { ...prev, [targetFileId]: [...current, typerName] };
        });

        const timerKey = `${targetFileId}:${typerName}`;
        if (typingTimersRef.current[timerKey]) {
          clearTimeout(typingTimersRef.current[timerKey]);
        }
        typingTimersRef.current[timerKey] = setTimeout(() => {
          setTypingByFile(prev => {
            const current = prev[targetFileId] || [];
            const next = current.filter((n) => n !== typerName);
            if (next.length === 0) {
              const updated = { ...prev };
              delete updated[targetFileId];
              return updated;
            }
            return { ...prev, [targetFileId]: next };
          });
          delete typingTimersRef.current[timerKey];
        }, 1500);
      }
    };

    return () => {
      Object.values(typingTimersRef.current).forEach(clearTimeout);
      typingTimersRef.current = {};
      ws.close();
    };
  }, [roomId, user, token, isAuthLoading]);

  const openableFilesMap = new Map(
    files.filter((f) => f.type !== 'folder').map((f) => [f.id, f])
  );
  const openTabs = openTabIds
    .map((id) => openableFilesMap.get(id))
    .filter((f): f is FileItem => Boolean(f));

  const activeFile = openTabs.find((f) => f.id === activeFileId) || null;

  useEffect(() => {
    if (activeFileId && !openableFilesMap.has(activeFileId)) {
      setActiveFileId(openTabs[0]?.id || '');
    }
  }, [files, activeFileId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!activeFile || !socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) return;
        setSaveStatus('saving');
        socketRef.current.send(JSON.stringify({
          type: 'save_file',
          roomId,
          fileId: activeFile.id,
          content: activeFile.content
        }));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFile, roomId]);

  const handleSelectFile = (id: string) => {
    setOpenTabIds(prev => (prev.includes(id) ? prev : [...prev, id]));
    setActiveFileId(id);
  };

  const handleCloseTab = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = openTabIds.indexOf(id);
    const nextTabs = openTabIds.filter((tabId) => tabId !== id);
    setOpenTabIds(nextTabs);

    if (activeFileId === id) {
      const fallbackId = nextTabs[idx] || nextTabs[idx - 1] || '';
      setActiveFileId(fallbackId);
    }
  };

  const handleCreateItem = async (name: string, type: 'file' | 'folder') => {
    if (!token) return;
    const res = await fetch(`${API_URL}/api/room/${roomId}/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ name, type })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to create item');
    }
    setFiles(data.files || []);
    if (type === 'file' && data.item?.id) {
      setOpenTabIds(prev => (prev.includes(data.item.id) ? prev : [...prev, data.item.id]));
      setActiveFileId(data.item.id);
    }
  };

  const handleDeleteItem = async (fileId: string) => {
    if (!token) return;
    const res = await fetch(`${API_URL}/api/room/${roomId}/files/${fileId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (res.ok) {
      const updatedFiles: FileItem[] = data.files || [];
      setFiles(updatedFiles);
      const validIds = new Set(updatedFiles.filter((f) => f.type !== 'folder').map((f) => f.id));
      const remainingTabs = openTabIds.filter((id) => validIds.has(id));
      setOpenTabIds(remainingTabs);
      if (activeFileId && !validIds.has(activeFileId)) {
        setActiveFileId(remainingTabs[0] || '');
      }
    }
  };

  const handleRenameItem = async (fileId: string, newName: string) => {
    if (!token) return;
    const res = await fetch(`${API_URL}/api/room/${roomId}/files/${fileId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ name: newName })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to rename item');
    }
    setFiles(data.files || []);
  };

  const handleDownloadZip = async () => {
    const zip = new JSZip();
    for (const item of files) {
      if (item.type === 'folder') {
        zip.folder(item.name);
      } else {
        zip.file(item.name, item.content || '');
      }
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = roomTitle.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace';
    link.href = url;
    link.download = `${safeName}.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  if (isAuthLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#09090b', color: '#71717a', fontSize: '13px' }}>
        Loading workspace...
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#09090b', color: '#fafafa', padding: '20px' }}>
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          backgroundColor: '#0c0c0e',
          padding: '32px',
          borderRadius: '10px',
          border: '1px solid #222226',
          width: '100%',
          maxWidth: '360px',
          gap: '16px',
          textAlign: 'center'
        }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Sign in required</h2>
          <p style={{ margin: 0, fontSize: '13px', color: '#a1a1aa' }}>
            Sign in with Google to access this workspace.
          </p>

          {hasGoogleClientId ? (
            <div style={{ display: 'flex', justifyContent: 'center', width: '100%', paddingTop: '4px' }}>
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
    );
  }

  if (roomError) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#09090b', color: '#fafafa', gap: '14px', padding: '20px', textAlign: 'center' }}>
        <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Unable to open workspace</h2>
        <p style={{ margin: 0, color: '#a1a1aa', fontSize: '13px' }}>{roomError}</p>
        <button
          onClick={() => navigate('/')}
          className="cs-btn-primary"
          style={{ padding: '8px 16px', fontSize: '13px' }}
        >
          Back to Workspaces
        </button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#09090b', color: '#71717a', fontSize: '13px' }}>
        Loading workspace...
      </div>
    );
  }

  const handleCodeChange = (newContent: string) => {
    if (!activeFile) return;

    setSaveStatus('saving');
    setFiles(prev => prev.map(file => {
      if (file.id === activeFile.id) {
        return { ...file, content: newContent };
      }
      return file;
    }));

    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'code_change',
        roomId,
        fileId: activeFile.id,
        content: newContent
      }));

      const now = Date.now();
      if (now - lastTypingEmitRef.current > 400) {
        lastTypingEmitRef.current = now;
        socketRef.current.send(JSON.stringify({
          type: 'typing',
          roomId,
          fileId: activeFile.id,
          userName: user.name
        }));
      }
    }
  };

  const activeFileTypers = activeFile ? (typingByFile[activeFile.id] || []) : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: '#09090b', color: '#fafafa', overflow: 'hidden' }}>
      <Navbar
        roomName={activeFile ? `${roomTitle} / ${activeFile.name}` : roomTitle}
        activeUsers={activeUsers}
        showShare={true}
        showDashboardLink={true}
        user={user}
        onDownloadZip={handleDownloadZip}
        onLogout={handleLogout}
      />

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <Sidebar
          files={files}
          activeFileId={activeFile?.id || ''}
          typingByFile={typingByFile}
          onSelectFile={handleSelectFile}
          onCreateItem={handleCreateItem}
          onRenameItem={handleRenameItem}
          onDeleteItem={handleDeleteItem}
          isOpen={isSidebarOpen}
          onToggle={() => setIsSidebarOpen(prev => !prev)}
        />

        <main style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: '#09090b' }}>
          <div style={{
            height: '36px',
            minHeight: '36px',
            display: 'flex',
            alignItems: 'center',
            backgroundColor: '#0c0c0e',
            borderBottom: '1px solid #222226',
            overflowX: 'auto'
          }}>
            {openTabs.map((file) => {
              const isActive = activeFile?.id === file.id;
              const baseName = file.name.split('/').pop() || file.name;
              const tabTypers = typingByFile[file.id] || [];
              return (
                <div
                  key={file.id}
                  onClick={() => setActiveFileId(file.id)}
                  title={tabTypers.length > 0 ? `${file.name} (${tabTypers.join(', ')} typing...)` : file.name}
                  className={`cs-tab ${isActive ? 'cs-tab-active' : ''}`}
                  style={{
                    height: '100%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '0 10px 0 14px',
                    borderRight: '1px solid #222226',
                    borderTop: isActive ? '1px solid #fafafa' : '1px solid transparent',
                    backgroundColor: isActive ? '#09090b' : 'transparent',
                    color: isActive ? '#fafafa' : '#71717a',
                    fontSize: '12px',
                    fontWeight: isActive ? 500 : 400,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    userSelect: 'none'
                  }}
                >
                  {tabTypers.length > 0 && (
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#22c55e', flexShrink: 0 }} />
                  )}
                  <span>{baseName}</span>
                  <button
                    onClick={(e) => handleCloseTab(file.id, e)}
                    title="Close tab"
                    className="cs-tab-close"
                    style={{
                      width: '16px',
                      height: '16px',
                      border: 'none',
                      borderRadius: '3px',
                      backgroundColor: 'transparent',
                      color: 'inherit',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '13px',
                      lineHeight: 1,
                      cursor: 'pointer',
                      padding: 0
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>

          {activeFile ? (
            <Editor
              language={activeFile.language}
              code={activeFile.content}
              onCodeChange={handleCodeChange}
            />
          ) : (
            <div style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              color: '#71717a',
              textAlign: 'center',
              padding: '24px'
            }}>
              <div style={{ fontSize: '14px', fontWeight: 500, color: '#e4e4e7' }}>
                {files.some((f) => f.type !== 'folder') ? 'No file open' : 'Workspace is empty'}
              </div>
              <div style={{ fontSize: '12.5px', maxWidth: '320px' }}>
                {files.some((f) => f.type !== 'folder')
                  ? 'Select a file from the Explorer to start editing.'
                  : 'Use the New File or New Folder icons in the Explorer to get started.'}
              </div>
            </div>
          )}
        </main>
      </div>

      <footer style={{
        height: '24px',
        minHeight: '24px',
        backgroundColor: '#0c0c0e',
        borderTop: '1px solid #222226',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 14px',
        fontSize: '11px',
        color: '#71717a'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: saveStatus === 'saving' ? '#eab308' : '#22c55e' }} />
            {saveStatus === 'saving' ? 'Saving...' : 'Saved'}
          </span>
          <span>{activeUsers.length} {activeUsers.length === 1 ? 'collaborator' : 'collaborators'}</span>
          {activeFileTypers.length > 0 && (
            <span style={{ color: '#22c55e' }}>
              {activeFileTypers.join(', ')} {activeFileTypers.length === 1 ? 'is' : 'are'} typing...
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }}>
          <span>{activeFile ? activeFile.language.toUpperCase() : 'NO FILE'}</span>
          <span>UTF-8</span>
          <span>Spaces: 2</span>
        </div>
      </footer>
    </div>
  );
};
