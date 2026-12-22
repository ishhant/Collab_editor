import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import JSZip from 'jszip';
import { Navbar } from '../components/Navbar';
import { Sidebar } from '../components/Sidebar';
import type { FileItem, EditorSettings, GitStatusData } from '../components/Sidebar';
import { Editor } from '../components/Editor';
import { ConfirmModal } from '../components/ConfirmModal';
import { OnboardingTour } from '../components/OnboardingTour';
import type { TourStep } from '../components/OnboardingTour';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { useVoiceChat } from '../hooks/useVoiceChat';

export interface ActiveUser {
  id: string;
  name: string;
  color: string;
  picture?: string;
  activeFile?: string;
  activeFileId?: string;
  activeLine?: number;
  voiceJoined?: boolean;
  isMuted?: boolean;
}

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3003';
const GITHUB_CLIENT_ID = import.meta.env.VITE_GITHUB_CLIENT_ID || '';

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

const renderMarkdownLines = (text: string) => {
  const lines = text.split('\n');
  return lines.map((line, idx) => {
    if (line.startsWith('### ')) {
      return <h3 key={idx} style={{ margin: '14px 0 6px', fontSize: '15px', fontWeight: 600, color: 'var(--text)' }}>{line.slice(4)}</h3>;
    }
    if (line.startsWith('## ')) {
      return <h2 key={idx} style={{ margin: '18px 0 8px', fontSize: '18px', fontWeight: 600, color: 'var(--text)', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>{line.slice(3)}</h2>;
    }
    if (line.startsWith('# ')) {
      return <h1 key={idx} style={{ margin: '0 0 12px', fontSize: '24px', fontWeight: 700, color: 'var(--text)', borderBottom: '1px solid var(--border)', paddingBottom: '6px' }}>{line.slice(2)}</h1>;
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      return <li key={idx} style={{ marginLeft: '20px', color: 'var(--text)', lineHeight: 1.6 }}>{line.slice(2)}</li>;
    }
    if (line.startsWith('```')) {
      return <div key={idx} style={{ height: '1px', backgroundColor: 'var(--border)', margin: '8px 0' }} />;
    }
    if (!line.trim()) {
      return <div key={idx} style={{ height: '10px' }} />;
    }
    return <p key={idx} style={{ margin: '4px 0', color: 'var(--muted)', lineHeight: 1.65, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{line}</p>;
  });
};

const ROOM_TOUR_STEPS: TourStep[] = [
  {
    target: 'tour-explorer',
    title: 'Files, Search & GitHub',
    description: 'Browse and manage workspace files, press Ctrl+P to jump to any file, or switch to Source Control to inspect diffs and push commits.'
  },
  {
    target: 'tour-voice',
    title: 'Live Voice & Follow Speaker',
    description: 'Join muted anytime. Hold Space (or Alt+Space inside the editor) for Push-to-Talk, and enable Follow to jump to whichever teammate is speaking.'
  },
  {
    target: 'tour-share',
    title: 'Share Link & Access Roles',
    description: 'Grant Editor or Viewer permissions, restrict access to invited emails, or regenerate your invite link with one click.'
  },
  {
    target: 'tour-status',
    title: 'Live Sync & Status',
    description: 'Edits sync automatically across collaborators. Check connection status, active teammates, and cursor position here.'
  }
];

export const Room = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, logout } = useAuth();
  const { showToast } = useToast();

  const [files, setFiles] = useState<FileItem[]>([]);
  const [roomTitle, setRoomTitle] = useState<string>('Workspace');
  const [ownerName, setOwnerName] = useState<string>('');
  const [githubRepo, setGithubRepo] = useState<string>('');
  const [githubBranch, setGithubBranch] = useState<string>('');
  const [isOwner, setIsOwner] = useState<boolean>(true);
  const [isAdminView, setIsAdminView] = useState<boolean>(false);
  const [userRole, setUserRole] = useState<'editor' | 'viewer'>('editor');
  const [permissionsLoaded, setPermissionsLoaded] = useState<boolean>(false);
  const [isUpdatingSharing, setIsUpdatingSharing] = useState<boolean>(false);
  const [shareVisibility, setShareVisibility] = useState<'signed-in' | 'invited' | null>(null);
  const [shareRole, setShareRole] = useState<'editor' | 'viewer' | null>(null);
  const [invitedEmails, setInvitedEmails] = useState<string[]>([]);

  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>('');
  const [sidebarPanelOpen, setSidebarPanelOpen] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string>('');
  const [roomError, setRoomError] = useState<string>('');

  const [showPushModal, setShowPushModal] = useState<boolean>(false);
  const [commitMessage, setCommitMessage] = useState<string>('');
  const [isPushing, setIsPushing] = useState<boolean>(false);
  const [pushError, setPushError] = useState<string>('');
  const [pushSuccessUrl, setPushSuccessUrl] = useState<string>('');
  const [gitStatus, setGitStatus] = useState<GitStatusData | null>(null);
  const [gitAuthExpired, setGitAuthExpired] = useState<boolean>(false);
  const [githubConnected, setGithubConnected] = useState<boolean>(false);
  const [githubUsername, setGithubUsername] = useState<string>('');
  const [githubBranches, setGithubBranches] = useState<string[]>([]);
  const [isLoadingGitStatus, setIsLoadingGitStatus] = useState<boolean>(false);
  const [isPullingGithub, setIsPullingGithub] = useState<boolean>(false);

  const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null);
  const [showQuickOpen, setShowQuickOpen] = useState<boolean>(false);
  const [quickOpenQuery, setQuickOpenQuery] = useState<string>('');
  const [quickOpenIndex, setQuickOpenIndex] = useState<number>(0);
  const [showCommandPalette, setShowCommandPalette] = useState<boolean>(false);
  const [commandQuery, setCommandQuery] = useState<string>('');
  const [commandIndex, setCommandIndex] = useState<number>(0);
  const [requestedSidebarTab, setRequestedSidebarTab] = useState<{ tab: 'explorer' | 'search' | 'git' | 'settings'; nonce: number } | null>(null);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [showRoomTour, setShowRoomTour] = useState<boolean>(false);
  const [markdownPreview, setMarkdownPreview] = useState<boolean>(false);
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; fileId: string } | null>(null);

  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [presenceLoaded, setPresenceLoaded] = useState<boolean>(false);
  const [selfId, setSelfId] = useState<string>('');
  const [followSpeaker, setFollowSpeaker] = useState<boolean>(false);
  const [jumpRequest, setJumpRequest] = useState<{ line: number; nonce: number } | null>(null);
  const [typingByFile, setTypingByFile] = useState<Record<string, string[]>>({});
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [editorSettings, setEditorSettings] = useState<EditorSettings>(() => {
    try {
      const saved = localStorage.getItem('cosync_editor_settings');
      if (saved) return { tabSize: 2, theme: 'obsidian', ...JSON.parse(saved) };
    } catch {
    }
    return { fontSize: 14, tabSize: 2, wordWrap: false, lineNumbers: true, theme: 'obsidian' };
  });

  const socketRef = useRef<WebSocket | null>(null);
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastTypingEmitRef = useRef<number>(0);
  const tabMenuRef = useRef<HTMLDivElement | null>(null);
  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  const voice = useVoiceChat(
    socketRef,
    selfId,
    activeUsers,
    useCallback((msg: string) => showToast(msg, 'error'), [showToast])
  );
  const voiceSignalHandlerRef = useRef(voice.handleSignal);
  voiceSignalHandlerRef.current = voice.handleSignal;

  useEffect(() => {
    document.title = user ? `${roomTitle} · CoSync` : 'Sign in · CoSync';
  }, [roomTitle, user]);

  useEffect(() => {
    if (!isAuthLoading && user && token && !isLoading && !roomError) {
      if (!localStorage.getItem('cosync_room_tour_done')) {
        const timer = setTimeout(() => setShowRoomTour(true), 500);
        return () => clearTimeout(timer);
      }
    }
  }, [isAuthLoading, user, token, isLoading, roomError]);

  const handleCloseRoomTour = () => {
    localStorage.setItem('cosync_room_tour_done', 'true');
    setShowRoomTour(false);
  };

  useEffect(() => {
    const closeTabMenu = (e: MouseEvent) => {
      if (tabMenuRef.current && !tabMenuRef.current.contains(e.target as Node)) {
        setTabContextMenu(null);
      }
    };
    document.addEventListener('mousedown', closeTabMenu);
    return () => document.removeEventListener('mousedown', closeTabMenu);
  }, []);

  const handleChangeEditorSettings = (next: EditorSettings) => {
    setEditorSettings(next);
    localStorage.setItem('cosync_editor_settings', JSON.stringify(next));
  };

  const handleConnectGithub = () => {
    if (!GITHUB_CLIENT_ID) {
      showToast('VITE_GITHUB_CLIENT_ID is not configured', 'error');
      return;
    }
    sessionStorage.setItem('github_return_to', `${window.location.pathname}${window.location.search}`);
    const redirectUri = `${window.location.origin}/github/callback`;
    const url = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=repo`;
    window.location.href = url;
  };

  const fetchGitStatus = useCallback(async () => {
    if (!token || !roomId || !githubRepo) return;
    setIsLoadingGitStatus(true);
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/git-status`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.status === 401 || data.needsReconnect) {
        setGitAuthExpired(true);
        setGitStatus(null);
      } else if (res.ok) {
        setGitAuthExpired(false);
        setGitStatus(data);
      }
    } catch {
    } finally {
      setIsLoadingGitStatus(false);
    }
  }, [token, roomId, githubRepo]);

  const fetchGitStatusRef = useRef(fetchGitStatus);
  fetchGitStatusRef.current = fetchGitStatus;

  useEffect(() => {
    if (githubRepo && token && !isLoading && !roomError) {
      fetchGitStatus();
      fetch(`${API_URL}/api/github/branches?repo=${encodeURIComponent(githubRepo)}`, {
        headers: { Authorization: `Bearer ${token}` }
      })
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data.branches)) {
            setGithubBranches(data.branches);
          }
        })
        .catch(() => {
        });
    }
  }, [githubRepo, token, isLoading, roomError, fetchGitStatus]);

  const hasUser = Boolean(user);
  const adminInspectFlag = searchParams.get('adminView') === '1';

  useEffect(() => {
    if (isAuthLoading) return;
    if (!hasUser || !token) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setPermissionsLoaded(false);
    setShareVisibility(null);
    setShareRole(null);
    setPresenceLoaded(false);

    const fetchRoomData = async () => {
      try {
        const querySuffix = adminInspectFlag ? '?adminView=1' : '';
        const [response, ghStatusRes] = await Promise.all([
          fetch(`${API_URL}/api/room/${roomId}${querySuffix}`, {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }),
          fetch(`${API_URL}/api/github/status`, {
            headers: { Authorization: `Bearer ${token}` }
          }).catch(() => null)
        ]);
        if (ghStatusRes && ghStatusRes.ok) {
          const ghData = await ghStatusRes.json().catch(() => null);
          if (ghData) {
            setGithubConnected(Boolean(ghData.connected && !ghData.needsReconnect));
            setGitAuthExpired(Boolean(ghData.needsReconnect));
            setGithubUsername(ghData.githubUsername || '');
          }
        }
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
        setOwnerName(data.ownerName || '');
        setGithubRepo(data.githubRepo || '');
        setGithubBranch(data.githubBranch || '');
        setIsOwner(Boolean(data.isOwner));
        setIsAdminView(Boolean(data.isAdminView));
        setUserRole(data.userRole === 'viewer' ? 'viewer' : 'editor');
        setShareVisibility(data.shareVisibility === 'invited' ? 'invited' : 'signed-in');
        setShareRole(data.shareRole === 'viewer' ? 'viewer' : 'editor');
        setInvitedEmails(Array.isArray(data.invitedEmails) ? data.invitedEmails : []);
        setPermissionsLoaded(true);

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
          token,
          userName: user?.name || 'User',
          userPicture: user?.picture || ''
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

        if (data.type === 'welcome') {
          setSelfId(data.selfId || '');
        } else if (data.type === 'room_error') {
          setRoomError(data.error || 'Workspace not found');
        } else if (data.type === 'voice_signal') {
          voiceSignalHandlerRef.current(data.fromId, data.signal);
        } else if (data.type === 'code_change') {
          setFiles(prev => prev.map(file => {
            if (file.id === data.fileId) {
              return { ...file, content: data.content };
            }
            return file;
          }));
        } else if (data.type === 'room_users') {
          setActiveUsers(Array.isArray(data.users) ? data.users : []);
          setPresenceLoaded(true);
        } else if (data.type === 'files_sync') {
          const synced: FileItem[] = data.files || [];
          setFiles(synced);
          const validIds = new Set(synced.filter((f) => f.type !== 'folder').map((f) => f.id));
          setOpenTabIds(prev => prev.filter((id) => validIds.has(id)));
          fetchGitStatusRef.current?.();
        } else if (data.type === 'file_saved') {
          fetchGitStatusRef.current?.();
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
  }, [roomId, hasUser, token, isAuthLoading]);

  const openableFiles = files.filter((f) => f.type !== 'folder');
  const openableFilesMap = new Map(openableFiles.map((f) => [f.id, f]));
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
    if (activeFile?.language !== 'markdown') {
      setMarkdownPreview(false);
    }
  }, [activeFile?.id, activeFile?.language]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({
          type: 'active_file',
          roomId,
          fileId: activeFile?.id || '',
          fileName: activeFile ? (activeFile.name.split('/').pop() || activeFile.name) : '',
          line: cursorPos.line
        }));
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [activeFile?.id, cursorPos.line, roomId, connectionState]);

  const handleCodeChange = useCallback((newContent: string) => {
    if (!activeFile || userRole !== 'editor') return;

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
  }, [activeFile, userRole, roomId, user?.name]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && !e.shiftKey) {
        e.preventDefault();
        setQuickOpenQuery('');
        setQuickOpenIndex(0);
        setShowQuickOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || (e.shiftKey && e.key.toLowerCase() === 'p'))) {
        e.preventDefault();
        setCommandQuery('');
        setCommandIndex(0);
        setShowCommandPalette(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarPanelOpen(prev => !prev);
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        const target = e.target as HTMLElement | null;
        const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.closest('.cm-editor');
        if (!isInput) {
          e.preventDefault();
          setShowShortcutsModal(prev => !prev);
        }
      } else if (e.key === 'Escape') {
        setShowQuickOpen(false);
        setShowCommandPalette(false);
        setShowShortcutsModal(false);
        setTabContextMenu(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelectFile = useCallback((id: string) => {
    setOpenTabIds(prev => (prev.includes(id) ? prev : [...prev, id]));
    setActiveFileId(id);
  }, []);

  const handleJumpToUser = useCallback((targetUser: ActiveUser) => {
    if (!targetUser.activeFileId) return;
    handleSelectFile(targetUser.activeFileId);
    setJumpRequest({ line: targetUser.activeLine || 1, nonce: Date.now() });
  }, [handleSelectFile]);

  const activeSpeaker = activeUsers.find((u) => u.id !== selfId && voice.speakingUserIds[u.id]) || null;

  useEffect(() => {
    if (!followSpeaker || !activeSpeaker?.activeFileId) return;
    handleSelectFile(activeSpeaker.activeFileId);
    setJumpRequest({ line: activeSpeaker.activeLine || 1, nonce: Date.now() });
  }, [followSpeaker, activeSpeaker?.id, activeSpeaker?.activeFileId, activeSpeaker?.activeLine, handleSelectFile]);

  const handleCloseTab = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const idx = openTabIds.indexOf(id);
    const nextTabs = openTabIds.filter((tabId) => tabId !== id);
    setOpenTabIds(nextTabs);

    if (activeFileId === id) {
      const fallbackId = nextTabs[idx] || nextTabs[idx - 1] || '';
      setActiveFileId(fallbackId);
    }
  };

  const handleCreateItem = async (name: string, type: 'file' | 'folder', content = '') => {
    if (!token || userRole !== 'editor') return;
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
    fetchGitStatus();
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

  const handleBulkReplace = async (updates: Array<{ id: string; content: string }>) => {
    if (!token || userRole !== 'editor') return;
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/files/bulk-replace`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ updates })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to replace');
      setFiles(data.files || []);
      fetchGitStatus();
      showToast(`Updated ${updates.length} ${updates.length === 1 ? 'file' : 'files'}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Replace failed', 'error');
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
      fetchGitStatus();
      showToast(`${target.type === 'folder' ? 'Folder' : 'File'} deleted`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete item', 'error');
    }
  };

  const handleRenameItem = async (fileId: string, newName: string) => {
    if (!token || userRole !== 'editor') return;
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
    fetchGitStatus();
    showToast('Renamed');
  };

  const handleUpdateSharing = async (updates: {
    shareVisibility?: 'signed-in' | 'invited';
    shareRole?: 'editor' | 'viewer';
    invitedEmails?: string[];
  }) => {
    if (!token || !isOwner || !permissionsLoaded || isUpdatingSharing) return;
    setIsUpdatingSharing(true);
    try {
      const res = await fetch(`${API_URL}/api/rooms/${roomId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update sharing');
      const nextVisibility = data.shareVisibility === 'invited' ? 'invited' : 'signed-in';
      const nextRole = data.shareRole === 'viewer' ? 'viewer' : 'editor';
      setShareVisibility(nextVisibility);
      setShareRole(nextRole);
      setInvitedEmails(Array.isArray(data.invitedEmails) ? data.invitedEmails : []);
      if (updates.shareRole !== undefined) {
        showToast(`Link access updated: ${nextRole === 'viewer' ? 'Viewer' : 'Editor'}`);
      } else if (updates.shareVisibility !== undefined) {
        showToast(`Link access updated: ${nextVisibility === 'invited' ? 'Invited only' : 'Anyone with link'}`);
      } else if (updates.invitedEmails !== undefined) {
        showToast('Invited list updated');
      } else {
        showToast('Sharing settings updated');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update sharing', 'error');
    } finally {
      setIsUpdatingSharing(false);
    }
  };

  const handleRegenerateLink = async () => {
    if (!token || !isOwner) return;
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/regenerate-link`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate link');
      showToast('Invite link regenerated');
      navigate(`/workspace/${data.roomId}`, { replace: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to regenerate link', 'error');
    }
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

  const openPushDialog = () => {
    if (!gitStatus || gitStatus.changedCount === 0) {
      showToast('No changes to push', 'info');
      return;
    }
    setShowPushModal(true);
    setPushError('');
    setPushSuccessUrl('');
    setCommitMessage('');
    fetchGitStatus();
  };

  const handlePullGithub = async (targetBranch?: string) => {
    const branchToPull = targetBranch || githubBranch || 'main';
    if (!token || isPullingGithub || userRole !== 'editor') return;
    setIsPullingGithub(true);
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/pull-github`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ branch: branchToPull })
      });
      const data = await res.json();
      if (res.status === 401 || data.needsReconnect) {
        setGitAuthExpired(true);
      }
      if (!res.ok) throw new Error(data.error || 'Failed to pull from GitHub');
      setFiles(data.files || []);
      if (data.branch) setGithubBranch(data.branch);
      await fetchGitStatus();
      showToast(targetBranch ? `Switched to ${data.branch || branchToPull}` : 'Pulled latest changes from GitHub');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Pull failed', 'error');
    } finally {
      setIsPullingGithub(false);
    }
  };

  const handlePushGithub = async () => {
    const trimmedMessage = commitMessage.trim();
    if (!token || isPushing) return;
    if (!gitStatus || gitStatus.changedCount === 0) {
      setPushError('No changes to push');
      return;
    }
    if (!trimmedMessage) {
      setPushError('Commit message is required');
      return;
    }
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
        body: JSON.stringify({ commitMessage: trimmedMessage })
      });
      const data = await res.json();
      if (res.status === 401 || data.needsReconnect) {
        setGitAuthExpired(true);
      }
      if (!res.ok) {
        throw new Error(data.error || 'Failed to push to GitHub');
      }
      setPushSuccessUrl(data.commitUrl || '');
      setCommitMessage('');
      fetchGitStatus();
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
              Sign in to open and collaborate in this workspace.
            </p>

            {hasGoogleClientId ? (
              <div
                className="cs-focus-wrap"
                style={{
                  width: '100%',
                  borderRadius: '10px',
                  overflow: 'hidden',
                  backgroundColor: '#FFFFFF',
                  display: 'flex',
                  justifyContent: 'center'
                }}
              >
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
                  theme="outline"
                  size="large"
                  shape="rectangular"
                  text="continue_with"
                  logo_alignment="center"
                  width="316"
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
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>Workspace not found</h2>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '14px', maxWidth: '400px' }}>{roomError}</p>
          <button
            onClick={() => navigate('/')}
            className="cs-btn-primary"
            style={{ height: '38px', padding: '0 18px', fontSize: '13px', marginTop: '4px' }}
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
          <div className="cs-hide-mobile" style={{ width: '260px', backgroundColor: 'var(--surface)', borderRight: '1px solid var(--border)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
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

  const activeFileTypers = activeFile ? (typingByFile[activeFile.id] || []) : [];

  const getConnectionStatusText = () => {
    if (connectionState === 'reconnecting') return 'Reconnecting...';
    if (connectionState === 'connecting') return 'Connecting...';
    if (isAdminView) return 'Admin view · Read-only';
    if (userRole === 'viewer') return 'Connected · View-only';
    return 'Auto-sync · Connected';
  };

  const getStatusDotColor = () => {
    if (connectionState !== 'connected') return 'var(--warning)';
    return 'var(--success)';
  };

  const hasGitChanges = Boolean(gitStatus && gitStatus.changedCount > 0);
  const onlineLabel = presenceLoaded ? `${activeUsers.length} online` : 'Connecting...';

  const quickOpenFiles = openableFiles.filter((f) =>
    f.name.toLowerCase().includes(quickOpenQuery.trim().toLowerCase())
  );

  const commands = [
    { id: 'quick-open', label: 'Go to File...', shortcut: 'Ctrl+P', icon: 'file', run: () => { setQuickOpenQuery(''); setQuickOpenIndex(0); setShowQuickOpen(true); } },
    { id: 'explorer', label: 'Open Explorer', shortcut: 'Ctrl+B', icon: 'folder', run: () => setRequestedSidebarTab({ tab: 'explorer', nonce: Date.now() }) },
    { id: 'search', label: 'Search Across Files', shortcut: '', icon: 'search', run: () => setRequestedSidebarTab({ tab: 'search', nonce: Date.now() }) },
    { id: 'git', label: 'Open Source Control', shortcut: '', icon: 'git', run: () => setRequestedSidebarTab({ tab: 'git', nonce: Date.now() }) },
    { id: 'settings', label: 'Open Editor Settings', shortcut: '', icon: 'settings', run: () => setRequestedSidebarTab({ tab: 'settings', nonce: Date.now() }) },
    { id: 'toggle-sidebar', label: 'Toggle Sidebar Panel', shortcut: 'Ctrl+B', icon: 'sidebar', run: () => setSidebarPanelOpen(prev => !prev) },
    { id: 'toggle-wrap', label: `Word Wrap: ${editorSettings.wordWrap ? 'Off' : 'On'}`, shortcut: '', icon: 'wrap', run: () => handleChangeEditorSettings({ ...editorSettings, wordWrap: !editorSettings.wordWrap }) },
    { id: 'voice', label: voice.voiceJoined ? (voice.isMuted ? 'Unmute Microphone' : 'Mute Microphone') : 'Join Voice Chat', shortcut: '', icon: 'mic', run: () => (voice.voiceJoined ? voice.toggleMute() : voice.joinVoice()) },
    ...(activeFile?.language === 'markdown' ? [{ id: 'md-preview', label: markdownPreview ? 'Show Markdown Source' : 'Preview Markdown', shortcut: '', icon: 'file', run: () => setMarkdownPreview(prev => !prev) }] : []),
    ...(githubRepo && userRole === 'editor' && hasGitChanges ? [{ id: 'push', label: 'Push to GitHub...', shortcut: '', icon: 'git', run: openPushDialog }] : []),
    { id: 'export', label: 'Export Workspace as ZIP', shortcut: '', icon: 'zip', run: handleDownloadZip },
    { id: 'shortcuts', label: 'Keyboard Shortcuts', shortcut: '?', icon: 'key', run: () => setShowShortcutsModal(true) },
    { id: 'tour', label: 'Workspace Tour', shortcut: '', icon: 'compass', run: () => setShowRoomTour(true) }
  ].filter((cmd) => cmd.label.toLowerCase().includes(commandQuery.trim().toLowerCase()));

  const renderPaletteIcon = (kind: string) => {
    const props = { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'var(--muted)', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, style: { flexShrink: 0 } };
    if (kind === 'search') return <svg {...props}><circle cx="7" cy="7" r="4.5" /><line x1="10.5" y1="10.5" x2="14" y2="14" /></svg>;
    if (kind === 'git') return <svg {...props}><circle cx="11.5" cy="11.5" r="2" /><circle cx="4.5" cy="4.5" r="2" /><path d="M4.5 14V6.5a5 5 0 0 0 5 5" /></svg>;
    if (kind === 'folder') return <svg {...props}><path d="M2 4a1 1 0 0 1 1-1h3l1.2 1.4H13a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4Z" /></svg>;
    if (kind === 'mic') return <svg {...props}><rect x="6" y="2" width="4" height="7" rx="2" /><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0" /><line x1="8" y1="12" x2="8" y2="14.5" /></svg>;
    if (kind === 'settings') return <svg {...props}><circle cx="8" cy="8" r="2.2" /><path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1" /></svg>;
    if (kind === 'zip') return <svg {...props}><path d="M8 2.5v7" /><polyline points="5.5 7 8 9.5 10.5 7" /><path d="M3 11.5v1.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.5" /></svg>;
    return <svg {...props}><path d="M9.5 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5L9.5 1.5Z" /><path d="M9.5 1.5V5H13" /></svg>;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)', overflow: 'hidden' }}>
      <Navbar
        roomTitle={roomTitle}
        activeUsers={activeUsers}
        speakingUserIds={voice.speakingUserIds}
        showRoomControls={true}
        isOwner={isOwner}
        isAdminView={isAdminView}
        userRole={userRole}
        permissionsLoaded={permissionsLoaded}
        isUpdatingSharing={isUpdatingSharing}
        shareVisibility={shareVisibility}
        shareRole={shareRole}
        invitedEmails={invitedEmails}
        onlineLabel={onlineLabel}
        onUpdateSharing={handleUpdateSharing}
        onRegenerateLink={handleRegenerateLink}
        voiceJoined={voice.voiceJoined}
        isMuted={voice.isMuted}
        pttActive={voice.pttActive}
        connectionQuality={voice.connectionQuality}
        followSpeaker={followSpeaker}
        onJoinVoice={voice.joinVoice}
        onLeaveVoice={voice.leaveVoice}
        onToggleMute={voice.toggleMute}
        onToggleFollowSpeaker={() => setFollowSpeaker(prev => !prev)}
        onJumpToUser={handleJumpToUser}
        user={user}
        githubConnected={githubConnected}
        githubExpired={gitAuthExpired}
        githubUsername={githubUsername}
        onConnectGithub={handleConnectGithub}
        onDownloadZip={handleDownloadZip}
        onOpenShortcuts={() => setShowShortcutsModal(true)}
        onOpenCommandPalette={() => {
          setCommandQuery('');
          setCommandIndex(0);
          setShowCommandPalette(true);
        }}
        onOpenTour={() => setShowRoomTour(true)}
        onLogout={handleLogout}
      />

      {isAdminView && (
        <div style={{
          padding: '8px 18px',
          backgroundColor: 'var(--accent-soft)',
          borderBottom: '1px solid rgba(99, 102, 241, 0.35)',
          color: '#E0E7FF',
          fontSize: '12.5px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px'
        }}>
          <span>
            Viewing as administrator (read-only) — Owned by {ownerName || 'another user'}. This inspection is recorded in the admin audit log.
          </span>
          <button
            onClick={() => navigate('/admin/workspaces')}
            className="cs-btn-secondary"
            style={{ height: '26px', padding: '0 10px', fontSize: '12px' }}
          >
            ← Back to Admin Console
          </button>
        </div>
      )}

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <Sidebar
          files={files}
          activeFileId={activeFile?.id || ''}
          typingByFile={typingByFile}
          userRole={userRole}
          panelOpen={sidebarPanelOpen}
          onTogglePanel={(next) => setSidebarPanelOpen(prev => (next !== undefined ? next : !prev))}
          githubRepo={githubRepo}
          githubBranch={githubBranch}
          githubBranches={githubBranches}
          gitAuthExpired={gitAuthExpired}
          onReconnectGithub={handleConnectGithub}
          requestedTab={requestedSidebarTab}
          gitStatus={gitStatus}
          isLoadingGitStatus={isLoadingGitStatus}
          onRefreshGitStatus={fetchGitStatus}
          onPullGithub={() => handlePullGithub()}
          onSwitchBranch={(branch) => handlePullGithub(branch)}
          isPullingGithub={isPullingGithub}
          editorSettings={editorSettings}
          onChangeEditorSettings={handleChangeEditorSettings}
          onOpenPushModal={githubRepo ? openPushDialog : undefined}
          onOpenShortcuts={() => setShowShortcutsModal(true)}
          onSelectFile={handleSelectFile}
          onCreateItem={handleCreateItem}
          onRenameItem={handleRenameItem}
          onDuplicateItem={handleDuplicateItem}
          onBulkReplace={handleBulkReplace}
          onRequestDeleteItem={setDeleteTarget}
        />

        <main style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--bg)' }}>
          <div style={{
            height: '38px',
            minHeight: '38px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--surface)',
            borderBottom: '1px solid var(--border)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', height: '100%', overflowX: 'auto', flex: 1 }}>
              {openTabs.map((file) => {
                const isActive = activeFile?.id === file.id;
                const baseName = file.name.split('/').pop() || file.name;
                const tabTypers = typingByFile[file.id] || [];

                return (
                  <div
                    key={file.id}
                    onClick={() => setActiveFileId(file.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setTabContextMenu({ x: e.clientX, y: e.clientY, fileId: file.id });
                    }}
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

            {activeFile && activeFile.language === 'markdown' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 10px', flexShrink: 0 }}>
                <button
                  onClick={() => setMarkdownPreview(prev => !prev)}
                  className="cs-btn-secondary"
                  style={{ height: '26px', padding: '0 10px', fontSize: '11.5px' }}
                >
                  {markdownPreview ? 'Code' : 'Preview'}
                </button>
              </div>
            )}
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {activeFile ? (
              markdownPreview && activeFile.language === 'markdown' ? (
                <div style={{ flex: 1, overflowY: 'auto', padding: '28px 36px', maxWidth: '820px', width: '100%' }}>
                  {renderMarkdownLines(activeFile.content || '')}
                </div>
              ) : (
                <Editor
                  language={activeFile.language}
                  code={activeFile.content}
                  fontSize={editorSettings.fontSize}
                  tabSize={editorSettings.tabSize}
                  wordWrap={editorSettings.wordWrap}
                  lineNumbers={editorSettings.lineNumbers}
                  theme={editorSettings.theme || 'obsidian'}
                  readOnly={userRole === 'viewer'}
                  highlightLine={
                    activeSpeaker && activeSpeaker.activeFileId === activeFile.id
                      ? (activeSpeaker.activeLine || 1)
                      : null
                  }
                  jumpRequest={jumpRequest}
                  onCodeChange={handleCodeChange}
                  onCursorChange={setCursorPos}
                />
              )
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
                    ? 'Select a file from the Explorer or press Ctrl+P to jump to a file.'
                    : 'Use the New File or New Folder icons in the Explorer to get started.'}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      <footer data-tour="tour-status" style={{
        height: '28px',
        minHeight: '28px',
        backgroundColor: 'var(--surface)',
        borderTop: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 14px',
        fontSize: '12.5px',
        color: 'var(--muted)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: getStatusDotColor() }} />
            {getConnectionStatusText()}
          </span>
          {githubRepo && (
            <span className="cs-hide-mobile" style={{ fontFamily: 'monospace' }}>
              {githubBranch || 'main'}
            </span>
          )}
          <span aria-live="polite">
            {onlineLabel}
          </span>
          {activeFileTypers.length > 0 && (
            <span style={{ color: 'var(--success)', fontWeight: 500 }}>
              {activeFileTypers.join(', ')} typing...
            </span>
          )}
          {activeSpeaker && (
            <button
              onClick={() => handleJumpToUser(activeSpeaker)}
              title="Click to jump to speaker's cursor"
              style={{
                border: 'none',
                background: 'var(--success-soft)',
                color: 'var(--success)',
                borderRadius: '4px',
                padding: '1px 7px',
                fontSize: '11.5px',
                fontWeight: 500,
                cursor: 'pointer'
              }}
            >
              {activeSpeaker.name} speaking{activeSpeaker.activeFile ? ` · ${activeSpeaker.activeFile}:${activeSpeaker.activeLine || 1}` : ''}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace', fontSize: '11.5px' }}>
          {activeFile && (
            <span>Ln {cursorPos.line}, Col {cursorPos.col}</span>
          )}
          <span>{getLanguageLabel(activeFile)}</span>
          <span className="cs-hide-mobile">Spaces: {editorSettings.tabSize}</span>
          <span className="cs-hide-mobile">UTF-8</span>
          <button
            onClick={() => setShowShortcutsModal(true)}
            title="Keyboard shortcuts (?)"
            className="cs-btn-ghost cs-hide-mobile"
            style={{ height: '20px', padding: '0 6px', fontSize: '11px' }}
          >
            ?
          </button>
        </div>
      </footer>

      {tabContextMenu && (
        <div
          ref={tabMenuRef}
          className="cs-popover"
          style={{
            position: 'fixed',
            top: `${tabContextMenu.y}px`,
            left: `${tabContextMenu.x}px`,
            width: '170px',
            padding: '6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            zIndex: 1400
          }}
        >
          <button
            onClick={() => {
              const id = tabContextMenu.fileId;
              setTabContextMenu(null);
              handleCloseTab(id);
            }}
            className="cs-nav-item"
            style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
          >
            Close
          </button>
          <button
            onClick={() => {
              const id = tabContextMenu.fileId;
              setTabContextMenu(null);
              setOpenTabIds([id]);
              setActiveFileId(id);
            }}
            className="cs-nav-item"
            style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
          >
            Close Others
          </button>
          <button
            onClick={() => {
              setTabContextMenu(null);
              setOpenTabIds([]);
              setActiveFileId('');
            }}
            className="cs-nav-item"
            style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
          >
            Close All
          </button>
          <button
            onClick={() => {
              const file = openableFilesMap.get(tabContextMenu.fileId);
              setTabContextMenu(null);
              if (file) {
                navigator.clipboard.writeText(file.name);
                showToast('Path copied');
              }
            }}
            className="cs-nav-item"
            style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
          >
            Copy Path
          </button>
        </div>
      )}

      {showQuickOpen && (
        <div
          onClick={() => setShowQuickOpen(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0, 0, 0, 0.55)', display: 'flex', justifyContent: 'center', paddingTop: '80px', zIndex: 1300 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '480px', height: 'fit-content', maxHeight: '400px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}
          >
            <input
              autoFocus
              type="text"
              placeholder="Search files by name (Ctrl+P)..."
              value={quickOpenQuery}
              onChange={(e) => {
                setQuickOpenQuery(e.target.value);
                setQuickOpenIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && quickOpenFiles.length > 0) {
                  e.preventDefault();
                  setQuickOpenIndex((prev) => (prev + 1) % quickOpenFiles.length);
                } else if (e.key === 'ArrowUp' && quickOpenFiles.length > 0) {
                  e.preventDefault();
                  setQuickOpenIndex((prev) => (prev - 1 + quickOpenFiles.length) % quickOpenFiles.length);
                } else if (e.key === 'Enter' && quickOpenFiles.length > 0) {
                  const chosen = quickOpenFiles[Math.min(quickOpenIndex, quickOpenFiles.length - 1)];
                  handleSelectFile(chosen.id);
                  setShowQuickOpen(false);
                }
              }}
              className="cs-input"
              style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13.5px' }}
            />
            <div style={{ overflowY: 'auto', maxHeight: '280px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {quickOpenFiles.length === 0 ? (
                <div style={{ padding: '14px', textAlign: 'center', color: 'var(--muted)', fontSize: '12.5px' }}>
                  No matching files
                </div>
              ) : (
                quickOpenFiles.map((f, idx) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      handleSelectFile(f.id);
                      setShowQuickOpen(false);
                    }}
                    className="cs-nav-item"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      textAlign: 'left',
                      fontSize: '13px',
                      fontFamily: 'monospace',
                      backgroundColor: idx === Math.min(quickOpenIndex, quickOpenFiles.length - 1) ? 'var(--raised)' : 'transparent',
                      color: idx === Math.min(quickOpenIndex, quickOpenFiles.length - 1) ? 'var(--text)' : 'var(--muted)'
                    }}
                  >
                    {f.name}
                  </button>
                ))
              )}
            </div>
            <div style={{
              padding: '6px 4px 2px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '11.5px',
              color: 'var(--muted)'
            }}>
              <span>↑↓ navigate · Enter open</span>
              <span>Esc close</span>
            </div>
          </div>
        </div>
      )}

      {showCommandPalette && (
        <div
          onClick={() => setShowCommandPalette(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0, 0, 0, 0.55)', display: 'flex', justifyContent: 'center', paddingTop: '80px', zIndex: 1300 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '500px', height: 'fit-content', maxHeight: '420px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}
          >
            <input
              autoFocus
              type="text"
              placeholder="Type a command (Ctrl+K)..."
              value={commandQuery}
              onChange={(e) => {
                setCommandQuery(e.target.value);
                setCommandIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && commands.length > 0) {
                  e.preventDefault();
                  setCommandIndex((prev) => (prev + 1) % commands.length);
                } else if (e.key === 'ArrowUp' && commands.length > 0) {
                  e.preventDefault();
                  setCommandIndex((prev) => (prev - 1 + commands.length) % commands.length);
                } else if (e.key === 'Enter' && commands.length > 0) {
                  const chosen = commands[Math.min(commandIndex, commands.length - 1)];
                  setShowCommandPalette(false);
                  chosen.run();
                }
              }}
              className="cs-input"
              style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13.5px' }}
            />
            <div style={{ overflowY: 'auto', maxHeight: '285px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {commands.length === 0 ? (
                <div style={{ padding: '14px', textAlign: 'center', color: 'var(--muted)', fontSize: '12.5px' }}>
                  No matching commands
                </div>
              ) : (
                commands.map((cmd, idx) => (
                  <button
                    key={cmd.id}
                    onClick={() => {
                      setShowCommandPalette(false);
                      cmd.run();
                    }}
                    className="cs-nav-item"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '13px',
                      backgroundColor: idx === Math.min(commandIndex, commands.length - 1) ? 'var(--raised)' : 'transparent',
                      color: idx === Math.min(commandIndex, commands.length - 1) ? 'var(--text)' : 'var(--muted)'
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
                      {renderPaletteIcon(cmd.icon)}
                      <span>{cmd.label}</span>
                    </span>
                    {cmd.shortcut && (
                      <span style={{ fontSize: '11.5px', color: 'var(--muted)', fontFamily: 'monospace' }}>{cmd.shortcut}</span>
                    )}
                  </button>
                ))
              )}
            </div>
            <div style={{
              padding: '6px 4px 2px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '11.5px',
              color: 'var(--muted)'
            }}>
              <span>↑↓ navigate · Enter open</span>
              <span>Esc close</span>
            </div>
          </div>
        </div>
      )}

      {showShortcutsModal && (
        <div
          onClick={() => setShowShortcutsModal(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0, 0, 0, 0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 1300 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '400px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>Keyboard Shortcuts</h3>
              <button onClick={() => setShowShortcutsModal(false)} className="cs-btn-ghost" style={{ width: '28px', height: '28px', padding: 0 }}>×</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
              {[
                ['Quick File Finder', 'Ctrl + P'],
                ['Command Palette', 'Ctrl + K'],
                ['Toggle Sidebar', 'Ctrl + B'],
                ['Find in File', 'Ctrl + F'],
                ['Push to Talk (outside editor)', 'Hold Space'],
                ['Push to Talk (anywhere)', 'Hold Alt + Space'],
                ['Show Shortcuts', '?']
              ].map(([label, keys]) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--muted)' }}>{label}</span>
                  <span style={{ fontFamily: 'monospace', fontSize: '12px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', padding: '2px 8px', borderRadius: '4px' }}>{keys}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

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
              maxWidth: '520px',
              maxHeight: '85vh',
              overflowY: 'auto',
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

            {gitStatus?.remoteBehind && (
              <div style={{ padding: '10px 12px', borderRadius: '6px', backgroundColor: 'rgba(251, 191, 36, 0.1)', border: '1px solid rgba(251, 191, 36, 0.35)', fontSize: '12.5px', color: 'var(--warning)' }}>
                Remote branch is ahead. Pushing may overwrite changes on modified files.
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Changed files {gitStatus ? `(${gitStatus.changedCount})` : ''}
              </span>
              {isLoadingGitStatus ? (
                <div className="cs-skeleton" style={{ height: '64px', width: '100%' }} />
              ) : !gitStatus || gitStatus.changedFiles.length === 0 ? (
                <div style={{ fontSize: '12.5px', color: 'var(--muted)', padding: '10px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '6px' }}>
                  No changes
                </div>
              ) : (
                <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '6px', padding: '10px' }}>
                  {gitStatus.changedFiles.map((cf) => (
                    <div key={cf.path} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', fontFamily: 'monospace' }}>
                        <span style={{ color: 'var(--text)' }}>{cf.path}</span>
                        <span style={{ display: 'flex', gap: '8px' }}>
                          <span style={{ color: 'var(--success)' }}>+{cf.additions}</span>
                          <span style={{ color: 'var(--danger)' }}>-{cf.deletions}</span>
                        </span>
                      </div>
                      {cf.diffPreview.length > 0 && (
                        <pre style={{ margin: 0, padding: '6px 8px', backgroundColor: 'var(--surface)', borderRadius: '4px', fontSize: '11px', overflowX: 'auto', color: 'var(--muted)' }}>
                          {cf.diffPreview.map((line, i) => (
                            <div key={i} style={{ color: line.startsWith('+') ? 'var(--success)' : line.startsWith('-') ? 'var(--danger)' : 'var(--muted)' }}>
                              {line}
                            </div>
                          ))}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="push-commit-msg" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                Commit message
              </label>
              <input
                id="push-commit-msg"
                autoFocus
                type="text"
                placeholder="Required commit message (e.g. Fix auth check)"
                value={commitMessage}
                disabled={isPushing || !hasGitChanges}
                onChange={(e) => {
                  setCommitMessage(e.target.value);
                  if (pushError === 'Commit message is required') setPushError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && hasGitChanges && commitMessage.trim()) handlePushGithub();
                  if (e.key === 'Escape') setShowPushModal(false);
                }}
                className="cs-input"
                style={{ width: '100%', height: '40px', padding: '0 12px', fontSize: '13.5px' }}
              />
              {hasGitChanges && !commitMessage.trim() && (
                <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                  Commit message is required before pushing.
                </span>
              )}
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
                disabled={isPushing || isLoadingGitStatus || !hasGitChanges || !commitMessage.trim()}
                title={!hasGitChanges ? 'No changes to push' : !commitMessage.trim() ? 'Commit message is required' : 'Push commit to GitHub'}
                className="cs-btn-primary"
                style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
              >
                {isPushing ? 'Pushing...' : 'Push commit'}
              </button>
            </div>
          </div>
        </div>
      )}

      <OnboardingTour
        open={showRoomTour}
        steps={ROOM_TOUR_STEPS}
        onFinish={handleCloseRoomTour}
        onSkip={handleCloseRoomTour}
      />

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
