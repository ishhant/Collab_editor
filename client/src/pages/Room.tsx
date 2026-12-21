import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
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
    title: 'Cloud Sync & Live Runner',
    description: 'Edits save and broadcast automatically in real time. Check live collaborators, cursor position, or open the Run panel for HTML/JS previews.'
  }
];

export const Room = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, logout } = useAuth();
  const { showToast } = useToast();

  const [files, setFiles] = useState<FileItem[]>([]);
  const [roomTitle, setRoomTitle] = useState<string>('Workspace');
  const [githubRepo, setGithubRepo] = useState<string>('');
  const [githubBranch, setGithubBranch] = useState<string>('');
  const [isOwner, setIsOwner] = useState<boolean>(true);
  const [userRole, setUserRole] = useState<'editor' | 'viewer'>('editor');
  const [shareVisibility, setShareVisibility] = useState<'signed-in' | 'invited'>('signed-in');
  const [shareRole, setShareRole] = useState<'editor' | 'viewer'>('editor');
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
  const [isLoadingGitStatus, setIsLoadingGitStatus] = useState<boolean>(false);
  const [isPullingGithub, setIsPullingGithub] = useState<boolean>(false);

  const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null);
  const [showQuickOpen, setShowQuickOpen] = useState<boolean>(false);
  const [quickOpenQuery, setQuickOpenQuery] = useState<string>('');
  const [showCommandPalette, setShowCommandPalette] = useState<boolean>(false);
  const [commandQuery, setCommandQuery] = useState<string>('');
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [showRoomTour, setShowRoomTour] = useState<boolean>(false);
  const [markdownPreview, setMarkdownPreview] = useState<boolean>(false);
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; fileId: string } | null>(null);

  const [showConsole, setShowConsole] = useState<boolean>(false);
  const [consoleLogs, setConsoleLogs] = useState<Array<{ level: 'log' | 'warn' | 'error'; text: string }>>([]);
  const [previewHtmlDoc, setPreviewHtmlDoc] = useState<string>('');
  const [runFrameKey, setRunFrameKey] = useState<number>(0);

  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [selfId, setSelfId] = useState<string>('');
  const [followSpeaker, setFollowSpeaker] = useState<boolean>(false);
  const [jumpRequest, setJumpRequest] = useState<{ line: number; nonce: number } | null>(null);
  const [typingByFile, setTypingByFile] = useState<Record<string, string[]>>({});
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number>(Date.now());
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [editorSettings, setEditorSettings] = useState<EditorSettings>(() => {
    try {
      const saved = localStorage.getItem('cosync_editor_settings');
      if (saved) return { tabSize: 2, ...JSON.parse(saved) };
    } catch {
    }
    return { fontSize: 14, tabSize: 2, wordWrap: false, lineNumbers: true };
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

  useEffect(() => {
    const onRunnerMessage = (e: MessageEvent) => {
      if (e.data?.source === 'cosync-runner') {
        setConsoleLogs(prev => [...prev, { level: e.data.level || 'log', text: String(e.data.text ?? '') }]);
      }
    };
    window.addEventListener('message', onRunnerMessage);
    return () => window.removeEventListener('message', onRunnerMessage);
  }, []);

  const handleChangeEditorSettings = (next: EditorSettings) => {
    setEditorSettings(next);
    localStorage.setItem('cosync_editor_settings', JSON.stringify(next));
  };

  const fetchGitStatus = useCallback(async () => {
    if (!token || !roomId || !githubRepo) return;
    setIsLoadingGitStatus(true);
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/git-status`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        setGitStatus(data);
        setCommitMessage((prev) => {
          if (prev.trim()) return prev;
          const count = data.changedCount || 0;
          return count > 0 ? `Update ${count} ${count === 1 ? 'file' : 'files'} from CoSync` : 'Update from CoSync';
        });
      }
    } catch {
    } finally {
      setIsLoadingGitStatus(false);
    }
  }, [token, roomId, githubRepo]);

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
        setIsOwner(Boolean(data.isOwner));
        setUserRole(data.userRole === 'viewer' ? 'viewer' : 'editor');
        setShareVisibility(data.shareVisibility === 'invited' ? 'invited' : 'signed-in');
        setShareRole(data.shareRole === 'viewer' ? 'viewer' : 'editor');
        setInvitedEmails(Array.isArray(data.invitedEmails) ? data.invitedEmails : []);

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

        if (data.type === 'welcome') {
          setSelfId(data.selfId || '');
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
  }, [activeFile, userRole, roomId, user?.name]);

  const handleFormatDocument = useCallback(() => {
    if (!activeFile || userRole !== 'editor') return;
    const content = activeFile.content || '';
    if (activeFile.language === 'json') {
      try {
        const formatted = `${JSON.stringify(JSON.parse(content), null, editorSettings.tabSize)}\n`;
        handleCodeChange(formatted);
        showToast('Formatted JSON');
      } catch {
        showToast('Invalid JSON syntax', 'error');
      }
      return;
    }

    const lines = content.split('\n').map((l) => l.replace(/\s+$/g, ''));
    const formatted = `${lines.join('\n').replace(/\n+$/, '')}\n`;
    handleCodeChange(formatted);
    showToast('Document formatted');
  }, [activeFile, userRole, editorSettings.tabSize, handleCodeChange, showToast]);

  const handleRunActiveFile = useCallback(() => {
    if (!activeFile) return;
    setShowConsole(true);

    if (activeFile.language === 'html') {
      const cssContent = files.filter((f) => f.language === 'css').map((f) => f.content).join('\n');
      const doc = `<!doctype html><html><head><style>${cssContent}</style></head><body>${activeFile.content}</body></html>`;
      setPreviewHtmlDoc(doc);
      setConsoleLogs([]);
      setRunFrameKey(prev => prev + 1);
      return;
    }

    if (activeFile.language === 'javascript' || activeFile.language === 'javascriptreact') {
      setConsoleLogs([]);
      const runnerDoc = `<!doctype html><html><body><script>
        const send = (level, args) => {
          const text = args.map(a => {
            try { return typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a); }
            catch { return String(a); }
          }).join(' ');
          parent.postMessage({ source: 'cosync-runner', level, text }, '*');
        };
        console.log = (...a) => send('log', a);
        console.warn = (...a) => send('warn', a);
        console.error = (...a) => send('error', a);
        window.onerror = (msg) => send('error', [msg]);
        try {
          ${activeFile.content}
        } catch (err) {
          send('error', [err && err.message ? err.message : String(err)]);
        }
      </script></body></html>`;
      setPreviewHtmlDoc(runnerDoc);
      setRunFrameKey(prev => prev + 1);
    }
  }, [activeFile, files]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (userRole === 'viewer') return;
        if (saveStatus === 'saved') {
          showToast('Already saved ✓');
          return;
        }
        if (!activeFile || !socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) return;
        socketRef.current.send(JSON.stringify({
          type: 'save_file',
          roomId,
          fileId: activeFile.id,
          content: activeFile.content
        }));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && !e.shiftKey) {
        e.preventDefault();
        setQuickOpenQuery('');
        setShowQuickOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || (e.shiftKey && e.key.toLowerCase() === 'p'))) {
        e.preventDefault();
        setCommandQuery('');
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
  }, [activeFile, roomId, saveStatus, userRole, showToast]);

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
    showToast('Renamed');
  };

  const handleUpdateSharing = async (updates: {
    shareVisibility?: 'signed-in' | 'invited';
    shareRole?: 'editor' | 'viewer';
    invitedEmails?: string[];
  }) => {
    if (!token || !isOwner) return;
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
      setShareVisibility(data.shareVisibility || 'signed-in');
      setShareRole(data.shareRole || 'editor');
      setInvitedEmails(data.invitedEmails || []);
      showToast('Sharing settings updated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update sharing', 'error');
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
      navigate(`/room/${data.roomId}`, { replace: true });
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
    setShowPushModal(true);
    setPushError('');
    setPushSuccessUrl('');
    setCommitMessage('');
    fetchGitStatus();
  };

  const handlePullGithub = async () => {
    if (!token || isPullingGithub || userRole !== 'editor') return;
    setIsPullingGithub(true);
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/pull-github`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ branch: githubBranch || 'main' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to pull from GitHub');
      setFiles(data.files || []);
      await fetchGitStatus();
      showToast('Pulled latest changes from GitHub');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Pull failed', 'error');
    } finally {
      setIsPullingGithub(false);
    }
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

  const getSavedStatusText = () => {
    if (connectionState === 'reconnecting') return 'Reconnecting...';
    if (connectionState === 'connecting') return 'Connecting...';
    if (userRole === 'viewer') return 'View only · Synced';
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

  const canRunActiveFile = Boolean(
    activeFile &&
    (activeFile.language === 'javascript' || activeFile.language === 'javascriptreact' || activeFile.language === 'html')
  );

  const quickOpenFiles = openableFiles.filter((f) =>
    f.name.toLowerCase().includes(quickOpenQuery.trim().toLowerCase())
  );

  const commands = [
    { id: 'quick-open', label: 'Go to File...', shortcut: 'Ctrl+P', run: () => { setQuickOpenQuery(''); setShowQuickOpen(true); } },
    { id: 'toggle-sidebar', label: 'Toggle Sidebar Panel', shortcut: 'Ctrl+B', run: () => setSidebarPanelOpen(prev => !prev) },
    { id: 'toggle-wrap', label: `Word Wrap: ${editorSettings.wordWrap ? 'Off' : 'On'}`, shortcut: '', run: () => handleChangeEditorSettings({ ...editorSettings, wordWrap: !editorSettings.wordWrap }) },
    ...(userRole === 'editor' && activeFile ? [{ id: 'format', label: 'Format Document', shortcut: '', run: handleFormatDocument }] : []),
    ...(canRunActiveFile ? [{ id: 'run', label: 'Run / Preview File', shortcut: '', run: handleRunActiveFile }] : []),
    ...(activeFile?.language === 'markdown' ? [{ id: 'md-preview', label: markdownPreview ? 'Show Markdown Source' : 'Preview Markdown', shortcut: '', run: () => setMarkdownPreview(prev => !prev) }] : []),
    ...(githubRepo && userRole === 'editor' ? [{ id: 'push', label: 'Push to GitHub...', shortcut: '', run: openPushDialog }] : []),
    { id: 'export', label: 'Export Workspace as ZIP', shortcut: '', run: handleDownloadZip },
    { id: 'shortcuts', label: 'Keyboard Shortcuts', shortcut: '?', run: () => setShowShortcutsModal(true) },
    { id: 'tour', label: 'Workspace Tour', shortcut: '', run: () => setShowRoomTour(true) }
  ].filter((cmd) => cmd.label.toLowerCase().includes(commandQuery.trim().toLowerCase()));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)', overflow: 'hidden' }}>
      <Navbar
        roomTitle={roomTitle}
        githubBranch={githubBranch}
        activeUsers={activeUsers}
        speakingUserIds={voice.speakingUserIds}
        showRoomControls={true}
        isOwner={isOwner}
        userRole={userRole}
        shareVisibility={shareVisibility}
        shareRole={shareRole}
        invitedEmails={invitedEmails}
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
        onDownloadZip={handleDownloadZip}
        onPushGithub={githubRepo ? openPushDialog : undefined}
        onOpenShortcuts={() => setShowShortcutsModal(true)}
        onOpenCommandPalette={() => {
          setCommandQuery('');
          setShowCommandPalette(true);
        }}
        onOpenTour={() => setShowRoomTour(true)}
        onLogout={handleLogout}
      />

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
          gitStatus={gitStatus}
          isLoadingGitStatus={isLoadingGitStatus}
          onRefreshGitStatus={fetchGitStatus}
          onPullGithub={handlePullGithub}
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
                const isDirtyTab = isActive && saveStatus === 'saving';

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

            {activeFile && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 10px', flexShrink: 0 }}>
                {activeFile.language === 'markdown' && (
                  <button
                    onClick={() => setMarkdownPreview(prev => !prev)}
                    className="cs-btn-secondary"
                    style={{ height: '26px', padding: '0 10px', fontSize: '11.5px' }}
                  >
                    {markdownPreview ? 'Code' : 'Preview'}
                  </button>
                )}
                {userRole === 'editor' && (
                  <button
                    onClick={handleFormatDocument}
                    title="Format document"
                    className="cs-btn-ghost cs-hide-mobile"
                    style={{ height: '26px', padding: '0 8px', fontSize: '11.5px' }}
                  >
                    Format
                  </button>
                )}
                {canRunActiveFile && (
                  <button
                    onClick={handleRunActiveFile}
                    title="Run in sandboxed browser console"
                    className="cs-btn-primary"
                    style={{ height: '26px', padding: '0 10px', fontSize: '11.5px' }}
                  >
                    ▶ Run
                  </button>
                )}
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

            {showConsole && (
              <div style={{
                height: '200px',
                minHeight: '200px',
                borderTop: '1px solid var(--border)',
                backgroundColor: 'var(--surface)',
                display: 'flex',
                flexDirection: 'column'
              }}>
                <div style={{
                  height: '32px',
                  padding: '0 12px',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: 'var(--muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px'
                }}>
                  <span>{activeFile?.language === 'html' ? 'Live HTML Preview' : 'Console Output'}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      onClick={() => setConsoleLogs([])}
                      className="cs-btn-ghost"
                      style={{ height: '22px', padding: '0 8px', fontSize: '11px', textTransform: 'none' }}
                    >
                      Clear
                    </button>
                    <button
                      onClick={() => setShowConsole(false)}
                      className="cs-btn-ghost"
                      style={{ width: '22px', height: '22px', padding: 0, fontSize: '14px' }}
                    >
                      ×
                    </button>
                  </div>
                </div>

                {activeFile?.language === 'html' ? (
                  <iframe
                    key={runFrameKey}
                    title="HTML Preview"
                    sandbox="allow-scripts"
                    srcDoc={previewHtmlDoc}
                    style={{ flex: 1, border: 'none', backgroundColor: '#ffffff' }}
                  />
                ) : (
                  <>
                    <iframe
                      key={runFrameKey}
                      title="JS Runner"
                      sandbox="allow-scripts"
                      srcDoc={previewHtmlDoc}
                      style={{ display: 'none' }}
                    />
                    <div style={{ flex: 1, overflowY: 'auto', padding: '10px 14px', fontFamily: 'monospace', fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {consoleLogs.length === 0 ? (
                        <span style={{ color: 'var(--muted)' }}>No console output yet.</span>
                      ) : (
                        consoleLogs.map((entry, idx) => (
                          <div
                            key={idx}
                            style={{
                              color: entry.level === 'error' ? 'var(--danger)' : entry.level === 'warn' ? 'var(--warning)' : 'var(--text)',
                              whiteSpace: 'pre-wrap'
                            }}
                          >
                            {entry.text}
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      <footer data-tour="tour-status" style={{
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
            {activeUsers.length} online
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
              onChange={(e) => setQuickOpenQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && quickOpenFiles.length > 0) {
                  handleSelectFile(quickOpenFiles[0].id);
                  setShowQuickOpen(false);
                }
              }}
              className="cs-input"
              style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13.5px' }}
            />
            <div style={{ overflowY: 'auto', maxHeight: '310px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {quickOpenFiles.length === 0 ? (
                <div style={{ padding: '14px', textAlign: 'center', color: 'var(--muted)', fontSize: '12.5px' }}>
                  No matching files
                </div>
              ) : (
                quickOpenFiles.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      handleSelectFile(f.id);
                      setShowQuickOpen(false);
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '8px 10px', textAlign: 'left', fontSize: '13px', fontFamily: 'monospace' }}
                  >
                    {f.name}
                  </button>
                ))
              )}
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
            style={{ width: '100%', maxWidth: '480px', height: 'fit-content', maxHeight: '400px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}
          >
            <input
              autoFocus
              type="text"
              placeholder="Type a command (Ctrl+K)..."
              value={commandQuery}
              onChange={(e) => setCommandQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && commands.length > 0) {
                  setShowCommandPalette(false);
                  commands[0].run();
                }
              }}
              className="cs-input"
              style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13.5px' }}
            />
            <div style={{ overflowY: 'auto', maxHeight: '310px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {commands.map((cmd) => (
                <button
                  key={cmd.id}
                  onClick={() => {
                    setShowCommandPalette(false);
                    cmd.run();
                  }}
                  className="cs-nav-item"
                  style={{ width: '100%', padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px' }}
                >
                  <span>{cmd.label}</span>
                  {cmd.shortcut && (
                    <span style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace' }}>{cmd.shortcut}</span>
                  )}
                </button>
              ))}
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
                ['Save File', 'Ctrl + S'],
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
                Remote branch has newer commits since your import. Pushing may overwrite remote changes on modified files.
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
                  No local file changes detected compared to remote branch.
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
