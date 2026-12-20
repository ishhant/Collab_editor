import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import JSZip from 'jszip';
import { Navbar } from '../components/Navbar';
import { Sidebar } from '../components/Sidebar';
import type { FileItem, EditorSettings } from '../components/Sidebar';
import { Editor } from '../components/Editor';
import { ConfirmModal } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';

export interface ActiveUser {
  id: string;
  name: string;
  color: string;
  picture?: string;
  activeFile?: string;
}

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3003';

const getLanguageLabel = (file: FileItem | null) => {
  if (!file) return 'No File';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'jsx' || file.language === 'javascriptreact') return 'JavaScript React';
  if (ext === 'tsx' || file.language === 'typescriptreact') return 'TypeScript React';
  if (ext === 'ts' || file.language === 'typescript') return 'TypeScript';
  if (ext === 'js' || file.language === 'javascript') return 'JavaScript';
  if (ext === 'py' || file.language === 'python') return 'Python';
  if (ext === 'css' || ext === 'scss' || file.language === 'css') return 'CSS';
  if (ext === 'html' || ext === 'htm' || file.language === 'html') return 'HTML';
  if (ext === 'json' || file.language === 'json') return 'JSON';
  if (ext === 'md' || file.language === 'markdown') return 'Markdown';
  return 'Plain Text';
};

export const Room = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, logout } = useAuth();
  const { showToast } = useToast();

  const [files, setFiles] = useState<FileItem[]>([]);
  const [roomTitle, setRoomTitle] = useState<string>('Workspace');
  const [githubRepo, setGithubRepo] = useState<string>('');
  const [githubBranch, setGithubBranch] = useState<string>('');
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string>('');
  const [roomError, setRoomError] = useState<string>('');

  const [showPushModal, setShowPushModal] = useState<boolean>(false);
  const [commitMessage, setCommitMessage] = useState<string>('');
  const [isPushing, setIsPushing] = useState<boolean>(false);
  const [pushError, setPushError] = useState<string>('');
  const [pushSuccessUrl, setPushSuccessUrl] = useState<string>('');
  const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null);

  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [typingByFile, setTypingByFile] = useState<Record<string, string[]>>({});
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number>(Date.now());
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [editorSettings, setEditorSettings] = useState<EditorSettings>(() => {
    try {
      const saved = localStorage.getItem('cosync_editor_settings');
      if (saved) return JSON.parse(saved);
    } catch {
    }
    return { fontSize: 14, wordWrap: false, lineNumbers: true };
  });

  const socketRef = useRef<WebSocket | null>(null);
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastTypingEmitRef = useRef<number>(0);
  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  useEffect(() => {
    document.title = user ? `${roomTitle} · CoSync` : 'Sign in · CoSync';
  }, [roomTitle, user]);

  const handleChangeEditorSettings = (next: EditorSettings) => {
    setEditorSettings(next);
    localStorage.setItem('cosync_editor_settings', JSON.stringify(next));
  };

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
        setGithubRepo(data.githubRepo || '');
        setGithubBranch(data.githubBranch || '');

        const loadedFiles: FileItem[] = data.files || [];
        setFiles(loadedFiles);

        const validFileIds = new Set(loadedFiles.filter((f) => f.type !== 'folder').map((f) => f.id));
        let restoredTabs: string[] = [];
        let restoredActive = '';

        try {
          const savedTabsRaw = localStorage.getItem(`cosync_tabs_${roomId}`);
          const savedActive = localStorage.getItem(`cosync_active_${roomId}`) || '';
          if (savedTabsRaw) {
            const parsed: string[] = JSON.parse(savedTabsRaw);
            restoredTabs = parsed.filter((id) => validFileIds.has(id));
          }
          if (savedActive && validFileIds.has(savedActive)) {
            restoredActive = savedActive;
          }
        } catch {
        }

        if (restoredTabs.length === 0) {
          const firstFile = loadedFiles.find((f) => f.type !== 'folder');
          if (firstFile) {
            restoredTabs = [firstFile.id];
            restoredActive = firstFile.id;
          }
        } else if (!restoredActive || !restoredTabs.includes(restoredActive)) {
          restoredActive = restoredTabs[0];
        }

        setOpenTabIds(restoredTabs);
        setActiveFileId(restoredActive);
      } catch (error) {
        console.error("Failed to fetch room data:", error);
        setRoomError(error instanceof Error ? error.message : 'Failed to load workspace');
      } finally {
        setIsLoading(false);
      }
    };

    fetchRoomData();

    let isUnmounted = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connectWebSocket = () => {
      if (isUnmounted) return;
      setConnectionState(socketRef.current ? 'reconnecting' : 'connecting');

      const ws = new WebSocket(WS_URL);
      socketRef.current = ws;

      ws.onopen = () => {
        if (isUnmounted) {
          ws.close();
          return;
        }
        setConnectionState('connected');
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

      ws.onclose = () => {
        if (isUnmounted) return;
        setConnectionState('reconnecting');
        reconnectTimer = setTimeout(connectWebSocket, 2500);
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
          setLastSavedAt(Date.now());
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
    };

    connectWebSocket();

    return () => {
      isUnmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      Object.values(typingTimersRef.current).forEach(clearTimeout);
      typingTimersRef.current = {};
      socketRef.current?.close();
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
    if (!roomId || isLoading) return;
    localStorage.setItem(`cosync_tabs_${roomId}`, JSON.stringify(openTabIds));
    localStorage.setItem(`cosync_active_${roomId}`, activeFileId);
  }, [roomId, openTabIds, activeFileId, isLoading]);

  useEffect(() => {
    if (activeFileId && !openableFilesMap.has(activeFileId)) {
      setActiveFileId(openTabs[0]?.id || '');
    }
  }, [files, activeFileId]);

  useEffect(() => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'active_file',
        roomId,
        fileName: activeFile ? (activeFile.name.split('/').pop() || activeFile.name) : ''
      }));
    }
  }, [activeFile?.id, roomId, connectionState]);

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

  const handleCreateItem = async (name: string, type: 'file' | 'folder', content = '') => {
    if (!token) return;
    const res = await fetch(`${API_URL}/api/room/${roomId}/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ name, type, content })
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
    showToast(`${type === 'folder' ? 'Folder' : 'File'} created`);
  };

  const handleDuplicateItem = async (file: FileItem) => {
    const parts = file.name.split('/');
    const baseName = parts[parts.length - 1];
    const dir = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : '';
    const dotIdx = baseName.lastIndexOf('.');
    const copyBase = dotIdx > 0
      ? `${baseName.slice(0, dotIdx)}-copy${baseName.slice(dotIdx)}`
      : `${baseName}-copy`;

    try {
      await handleCreateItem(`${dir}${copyBase}`, 'file', file.content || '');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to duplicate file', 'error');
    }
  };

  const confirmDeleteItem = async () => {
    if (!token || !deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);

    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/files/${target.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete item');
      }
      const updatedFiles: FileItem[] = data.files || [];
      setFiles(updatedFiles);
      const validIds = new Set(updatedFiles.filter((f) => f.type !== 'folder').map((f) => f.id));
      const remainingTabs = openTabIds.filter((id) => validIds.has(id));
      setOpenTabIds(remainingTabs);
      if (activeFileId && !validIds.has(activeFileId)) {
        setActiveFileId(remainingTabs[0] || '');
      }
      showToast(`${target.type === 'folder' ? 'Folder' : 'File'} deleted`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete item', 'error');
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
    showToast('Renamed');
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
    showToast(`Exported ${safeName}.zip`);
  };

  const handlePushGithub = async () => {
    if (!token || isPushing) return;
    setIsPushing(true);
    setPushError('');
    setPushSuccessUrl('');

    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/push-github`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ commitMessage: commitMessage.trim() || 'Update from CoSync' })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to push to GitHub');
      }
      setPushSuccessUrl(data.commitUrl || '');
      setCommitMessage('');
      showToast('Pushed commit to GitHub');
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Failed to push to GitHub');
    } finally {
      setIsPushing(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  if (!isAuthLoading && (!user || !token)) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
        <Navbar />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div
            className="cs-modal"
            style={{
              width: '100%',
              maxWidth: '380px',
              padding: '32px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '16px',
              textAlign: 'center'
            }}
          >
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Sign in required</h2>
            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--muted)' }}>
              Sign in with Google to open and collaborate in this workspace.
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
              <div style={{ fontSize: '12.5px', color: 'var(--warning)' }}>
                Missing VITE_GOOGLE_CLIENT_ID
              </div>
            )}

            {authError && (
              <div style={{ color: 'var(--danger)', fontSize: '12.5px' }}>
                {authError}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (roomError) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
        <Navbar user={user} onLogout={handleLogout} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '14px', padding: '20px', textAlign: 'center' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Unable to open workspace</h2>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '13.5px' }}>{roomError}</p>
          <button
            onClick={() => navigate('/')}
            className="cs-btn-primary"
            style={{ height: '38px', padding: '0 18px', fontSize: '13px' }}
          >
            Back to Workspaces
          </button>
        </div>
      </div>
    );
  }

  if (isAuthLoading || isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', overflow: 'hidden' }}>
        <div style={{ height: '52px', backgroundColor: 'var(--surface)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px' }}>
          <div className="cs-skeleton" style={{ width: '200px', height: '20px' }} />
          <div style={{ display: 'flex', gap: '8px' }}>
            <div className="cs-skeleton" style={{ width: '70px', height: '30px' }} />
            <div className="cs-skeleton" style={{ width: '110px', height: '30px', borderRadius: '999px' }} />
          </div>
        </div>
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          <div style={{ width: '48px', backgroundColor: 'var(--surface)', borderRight: '1px solid var(--border)', padding: '12px 6px', display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
            <div className="cs-skeleton" style={{ width: '32px', height: '32px' }} />
            <div className="cs-skeleton" style={{ width: '32px', height: '32px' }} />
            <div className="cs-skeleton" style={{ width: '32px', height: '32px' }} />
          </div>
          <div className="cs-hide-mobile" style={{ width: '252px', backgroundColor: 'var(--surface)', borderRight: '1px solid var(--border)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="cs-skeleton" style={{ width: '120px', height: '14px' }} />
            <div className="cs-skeleton" style={{ width: '100%', height: '24px' }} />
            <div className="cs-skeleton" style={{ width: '85%', height: '24px' }} />
            <div className="cs-skeleton" style={{ width: '92%', height: '24px' }} />
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div style={{ height: '38px', backgroundColor: 'var(--surface)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', padding: '0 12px', gap: '8px' }}>
              <div className="cs-skeleton" style={{ width: '110px', height: '22px' }} />
              <div className="cs-skeleton" style={{ width: '100px', height: '22px' }} />
            </div>
            <div style={{ flex: 1, padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="cs-skeleton" style={{ width: '48%', height: '16px' }} />
              <div className="cs-skeleton" style={{ width: '65%', height: '16px' }} />
              <div className="cs-skeleton" style={{ width: '35%', height: '16px' }} />
              <div className="cs-skeleton" style={{ width: '58%', height: '16px' }} />
            </div>
          </div>
        </div>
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
          userName: user?.name || 'Someone'
        }));
      }
    }
  };

  const activeFileTypers = activeFile ? (typingByFile[activeFile.id] || []) : [];

  const getSavedStatusText = () => {
    if (connectionState === 'reconnecting') return 'Reconnecting...';
    if (connectionState === 'connecting') return 'Connecting...';
    if (saveStatus === 'saving') return 'Saving...';
    const secs = Math.floor((Date.now() - lastSavedAt) / 1000);
    if (secs < 10) return 'Saved to cloud · just now';
    return 'Saved to cloud';
  };

  const getStatusDotColor = () => {
    if (connectionState !== 'connected') return 'var(--warning)';
    if (saveStatus === 'saving') return 'var(--warning)';
    return 'var(--success)';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)', overflow: 'hidden' }}>
      <Navbar
        roomTitle={roomTitle}
        githubBranch={githubBranch}
        activeUsers={activeUsers}
        showRoomControls={true}
        user={user}
        onDownloadZip={handleDownloadZip}
        onPushGithub={githubRepo ? () => {
          setShowPushModal(true);
          setPushError('');
          setPushSuccessUrl('');
        } : undefined}
        onLogout={handleLogout}
      />

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <Sidebar
          files={files}
          activeFileId={activeFile?.id || ''}
          typingByFile={typingByFile}
          githubRepo={githubRepo}
          githubBranch={githubBranch}
          editorSettings={editorSettings}
          onChangeEditorSettings={handleChangeEditorSettings}
          onOpenPushModal={githubRepo ? () => {
            setShowPushModal(true);
            setPushError('');
            setPushSuccessUrl('');
          } : undefined}
          onSelectFile={handleSelectFile}
          onCreateItem={handleCreateItem}
          onRenameItem={handleRenameItem}
          onDuplicateItem={handleDuplicateItem}
          onRequestDeleteItem={setDeleteTarget}
        />

        <main style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--bg)' }}>
          <div style={{
            height: '38px',
            minHeight: '38px',
            display: 'flex',
            alignItems: 'center',
            backgroundColor: 'var(--surface)',
            borderBottom: '1px solid var(--border)',
            overflowX: 'auto'
          }}>
            {openTabs.map((file) => {
              const isActive = activeFile?.id === file.id;
              const baseName = file.name.split('/').pop() || file.name;
              const tabTypers = typingByFile[file.id] || [];
              const isDirtyTab = isActive && saveStatus === 'saving';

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
                    padding: '0 8px 0 14px',
                    borderRight: '1px solid var(--border)',
                    borderBottom: isActive ? '2px solid var(--accent)' : '2px solid transparent',
                    backgroundColor: isActive ? 'var(--bg)' : 'transparent',
                    color: isActive ? 'var(--text)' : 'var(--muted)',
                    fontSize: '12.5px',
                    fontWeight: isActive ? 500 : 400,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    userSelect: 'none'
                  }}
                >
                  {tabTypers.length > 0 && (
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--success)', flexShrink: 0 }} />
                  )}
                  <span>{baseName}</span>
                  {isDirtyTab && (
                    <span title="Unsaved changes" style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--warning)', flexShrink: 0 }} />
                  )}
                  <button
                    onClick={(e) => handleCloseTab(file.id, e)}
                    title="Close tab"
                    aria-label={`Close ${baseName}`}
                    className="cs-tab-close"
                    style={{
                      width: '20px',
                      height: '20px',
                      border: 'none',
                      borderRadius: '4px',
                      backgroundColor: 'transparent',
                      color: 'inherit',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '14px',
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
              fontSize={editorSettings.fontSize}
              wordWrap={editorSettings.wordWrap}
              lineNumbers={editorSettings.lineNumbers}
              onCodeChange={handleCodeChange}
              onCursorChange={setCursorPos}
            />
          ) : (
            <div style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              color: 'var(--muted)',
              textAlign: 'center',
              padding: '24px'
            }}>
              <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text)' }}>
                {files.some((f) => f.type !== 'folder') ? 'No file open' : 'Workspace is empty'}
              </div>
              <div style={{ fontSize: '13px', maxWidth: '340px' }}>
                {files.some((f) => f.type !== 'folder')
                  ? 'Select a file from the Explorer to start editing.'
                  : 'Use the New File or New Folder icons in the Explorer to get started.'}
              </div>
            </div>
          )}
        </main>
      </div>

      <footer style={{
        height: '26px',
        minHeight: '26px',
        backgroundColor: 'var(--surface)',
        borderTop: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 14px',
        fontSize: '12px',
        color: 'var(--muted)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: getStatusDotColor() }} />
            {getSavedStatusText()}
          </span>
          {githubRepo && (
            <span className="cs-hide-mobile" style={{ fontFamily: 'monospace' }}>
              {githubBranch || 'main'}
            </span>
          )}
          <span className="cs-hide-mobile">
            {activeUsers.length} {activeUsers.length === 1 ? 'online' : 'online'}
          </span>
          {activeFileTypers.length > 0 && (
            <span style={{ color: 'var(--success)', fontWeight: 500 }}>
              {activeFileTypers.join(', ')} typing...
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace', fontSize: '11.5px' }}>
          {activeFile && (
            <span>Ln {cursorPos.line}, Col {cursorPos.col}</span>
          )}
          <span>{getLanguageLabel(activeFile)}</span>
          <span className="cs-hide-mobile">UTF-8</span>
        </div>
      </footer>

      {showPushModal && (
        <div
          onClick={() => setShowPushModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: '20px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{
              width: '100%',
              maxWidth: '430px',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px'
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text)' }}>
                Push to GitHub
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--muted)', fontFamily: 'monospace' }}>
                {githubRepo} ({githubBranch || 'main'})
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="push-commit-msg" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                Commit message
              </label>
              <input
                id="push-commit-msg"
                autoFocus
                type="text"
                placeholder="e.g. Update logic"
                value={commitMessage}
                disabled={isPushing}
                onChange={(e) => setCommitMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handlePushGithub();
                  if (e.key === 'Escape') setShowPushModal(false);
                }}
                className="cs-input"
                style={{ width: '100%', height: '40px', padding: '0 12px', fontSize: '13.5px' }}
              />
            </div>

            {pushError && (
              <div style={{ fontSize: '12.5px', color: 'var(--danger)' }}>{pushError}</div>
            )}

            {pushSuccessUrl && (
              <div style={{
                padding: '10px 12px',
                borderRadius: '6px',
                backgroundColor: 'var(--success-soft)',
                border: '1px solid rgba(52, 211, 153, 0.3)',
                fontSize: '12.5px',
                color: 'var(--success)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}>
                <span>Pushed successfully</span>
                <a
                  href={pushSuccessUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--text)', textDecoration: 'underline', fontWeight: 500 }}
                >
                  View commit →
                </a>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                onClick={() => setShowPushModal(false)}
                className="cs-btn-secondary"
                style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
              >
                Close
              </button>
              <button
                onClick={handlePushGithub}
                disabled={isPushing}
                className="cs-btn-primary"
                style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
              >
                {isPushing ? 'Pushing...' : 'Push commit'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.type === 'folder' ? 'folder' : 'file'}`}
        description={`Are you sure you want to delete "${deleteTarget?.name || ''}"?${deleteTarget?.type === 'folder' ? ' All files inside this folder will also be removed.' : ''}`}
        confirmLabel="Delete"
        onConfirm={confirmDeleteItem}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
