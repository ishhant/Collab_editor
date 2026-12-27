import { useState, useEffect, useRef } from 'react';
import { CustomSelect } from './CustomSelect';
import { ThemeModeToggle } from './ThemeModeToggle';
import { useTheme } from '../context/ThemeContext';
import type { EditorThemeId } from './Editor';
import {
  FileIcon,
  SearchIcon,
  GitBranchIcon,
  SettingsIcon,
  FilePlusIcon,
  FolderPlusIcon,
  FolderIcon,
  EditIcon,
  TrashIcon,
  CopyIcon,
  ChevronRightIcon,
  ChevronDownIcon,
  ArrowUpRightIcon,
  LinkIcon,
  RefreshIcon,
  PauseIcon,
  PlayIcon,
  CloseIcon
} from './Icons';

export interface LocalBridgeState {
  supported: boolean;
  connected: boolean;
  folderName: string;
  watching: boolean;
  twoWay: boolean;
  syncing: boolean;
  syncedCount: number;
  skippedCount: number;
  lastSyncedAt: string;
  lastChangeLabel: string;
  error: string;
}

export interface FileItem {
  id: string;
  name: string;
  type?: 'file' | 'folder';
  language: string;
  content: string;
}

export interface EditorSettings {
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  lineNumbers: boolean;
  theme?: EditorThemeId;
  themeVersion?: number;
}

export interface GitChangedFile {
  path: string;
  status: 'added' | 'modified';
  additions: number;
  deletions: number;
  diffPreview: string[];
}

export interface GitCommitSummary {
  sha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface GitStatusData {
  repo: string;
  branch: string;
  remoteHeadSha: string;
  remoteBehind: boolean;
  changedCount: number;
  changedFiles: GitChangedFile[];
  commits: GitCommitSummary[];
}

type ActivityTab = 'explorer' | 'search' | 'git' | 'settings';

interface SidebarProps {
  files: FileItem[];
  activeFileId: string;
  typingByFile?: Record<string, string[]>;
  userRole: 'editor' | 'viewer';
  panelOpen: boolean;
  onTogglePanel: (next?: boolean) => void;
  githubRepo?: string;
  githubBranch?: string;
  githubBranches?: string[];
  gitAuthExpired?: boolean;
  onReconnectGithub?: () => void;
  requestedTab?: { tab: ActivityTab; nonce: number } | null;
  gitStatus: GitStatusData | null;
  isLoadingGitStatus: boolean;
  onRefreshGitStatus: () => void;
  onPullGithub: () => void;
  onSwitchBranch?: (branch: string) => void;
  isPullingGithub: boolean;
  editorSettings: EditorSettings;
  onChangeEditorSettings: (next: EditorSettings) => void;
  onOpenPushModal?: () => void;
  onOpenShortcuts: () => void;
  onSelectFile: (id: string) => void;
  onCreateItem: (name: string, type: 'file' | 'folder', content?: string) => Promise<void>;
  onRenameItem: (id: string, newName: string) => Promise<void>;
  onDuplicateItem: (file: FileItem) => Promise<void>;
  onBulkReplace: (updates: Array<{ id: string; content: string }>) => Promise<void>;
  onRequestDeleteItem: (item: FileItem) => void;
  localBridge?: LocalBridgeState;
  onConnectLocalBridge?: () => void;
  onSyncLocalBridgeNow?: () => void;
  onToggleLocalBridgeWatching?: () => void;
  onToggleLocalBridgeTwoWay?: () => void;
  onDisconnectLocalBridge?: () => void;
}

interface TreeNode {
  id: string;
  name: string;
  fullPath: string;
  type: 'file' | 'folder';
  file?: FileItem;
  children: TreeNode[];
}

interface ContextMenuState {
  x: number;
  y: number;
  targetNode: TreeNode | null;
}

const getFileColor = (fileName: string, lang: string) => {
  const lower = fileName.toLowerCase();
  const ext = lower.split('.').pop() || '';
  if (lower.endsWith('.env') || lower.startsWith('.env')) return '#D97706';
  if (ext === 'jsx' || ext === 'tsx' || ext === 'ts') return '#0284C7';
  if (ext === 'js' || lang === 'javascript') return '#CA8A04';
  if (ext === 'py' || lang === 'python') return '#2563EB';
  if (ext === 'css' || ext === 'scss' || lang === 'css') return '#0D9488';
  if (ext === 'html' || ext === 'htm' || lang === 'html') return '#EA580C';
  if (ext === 'json' || lang === 'json') return '#16A34A';
  return 'var(--text-muted)';
};

const escapeRegExp = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildTree = (items: FileItem[]): TreeNode[] => {
  const root: TreeNode[] = [];
  const folderMap = new Map<string, TreeNode>();

  const sorted = [...items].sort((a, b) => {
    const aDepth = a.name.split('/').length;
    const bDepth = b.name.split('/').length;
    if (aDepth !== bDepth) return aDepth - bDepth;
    return a.name.localeCompare(b.name);
  });

  const ensureFolder = (folderPath: string, item?: FileItem): TreeNode => {
    const existing = folderMap.get(folderPath);
    if (existing) {
      if (item && !existing.file) {
        existing.id = item.id;
        existing.file = item;
      }
      return existing;
    }

    const parts = folderPath.split('/');
    const baseName = parts[parts.length - 1];
    const node: TreeNode = {
      id: item?.id || `virtual-${folderPath}`,
      name: baseName,
      fullPath: folderPath,
      type: 'folder',
      file: item,
      children: []
    };
    folderMap.set(folderPath, node);

    if (parts.length === 1) {
      root.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parentNode = ensureFolder(parentPath);
      parentNode.children.push(node);
    }
    return node;
  };

  for (const item of sorted) {
    if (item.type === 'folder') {
      ensureFolder(item.name, item);
    }
  }

  for (const item of sorted) {
    if (item.type !== 'folder') {
      const parts = item.name.split('/');
      const baseName = parts[parts.length - 1];
      const fileNode: TreeNode = {
        id: item.id,
        name: baseName,
        fullPath: item.name,
        type: 'file',
        file: item,
        children: []
      };

      if (parts.length === 1) {
        root.push(fileNode);
      } else {
        const parentPath = parts.slice(0, -1).join('/');
        const parentNode = ensureFolder(parentPath);
        parentNode.children.push(fileNode);
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children.length > 0) sortNodes(n.children);
    }
  };

  sortNodes(root);
  return root;
};

export const Sidebar = ({
  files,
  activeFileId,
  typingByFile = {},
  userRole,
  panelOpen,
  onTogglePanel,
  githubRepo = '',
  githubBranch = '',
  githubBranches = [],
  gitAuthExpired = false,
  onReconnectGithub,
  requestedTab = null,
  gitStatus,
  isLoadingGitStatus,
  onRefreshGitStatus,
  onPullGithub,
  onSwitchBranch,
  isPullingGithub,
  editorSettings,
  onChangeEditorSettings,
  onOpenPushModal,
  onOpenShortcuts,
  onSelectFile,
  onCreateItem,
  onRenameItem,
  onDuplicateItem,
  onBulkReplace,
  onRequestDeleteItem,
  localBridge,
  onConnectLocalBridge,
  onSyncLocalBridgeNow,
  onToggleLocalBridgeWatching,
  onToggleLocalBridgeTwoWay,
  onDisconnectLocalBridge
}: SidebarProps) => {
  const { resolvedTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<ActivityTab>('explorer');

  const [creatingType, setCreatingType] = useState<'file' | 'folder' | null>(null);
  const [parentFolder, setParentFolder] = useState<string>('');
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [newName, setNewName] = useState<string>('');
  const [createError, setCreateError] = useState<string>('');

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingType, setRenamingType] = useState<'file' | 'folder'>('file');
  const [renamingPrefix, setRenamingPrefix] = useState<string>('');
  const [renamingValue, setRenamingValue] = useState<string>('');
  const [renameError, setRenameError] = useState<string>('');

  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [replaceTerm, setReplaceTerm] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab.tab);
      onTogglePanel(true);
      if (requestedTab.tab === 'git' && githubRepo) {
        onRefreshGitStatus();
      }
    }
  }, [requestedTab]);

  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const isEditor = userRole === 'editor';

  useEffect(() => {
    const closeMenu = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', closeMenu);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', closeMenu);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const handleActivityClick = (tab: ActivityTab) => {
    if (activeTab === tab) {
      onTogglePanel();
    } else {
      setActiveTab(tab);
      onTogglePanel(true);
      if (tab === 'git' && githubRepo) {
        onRefreshGitStatus();
      }
    }
  };

  const getDuplicateWarning = (fullPath: string, itemType: 'file' | 'folder', excludeId?: string) => {
    if (!fullPath) return '';
    const exists = files.some(
      (f) => f.id !== excludeId && (f.type === 'folder' ? 'folder' : 'file') === itemType && f.name.toLowerCase() === fullPath.toLowerCase()
    );
    return exists ? `A ${itemType} named "${fullPath}" already exists` : '';
  };

  const startCreate = (type: 'file' | 'folder', folderPath?: string) => {
    if (!isEditor) return;
    const targetFolder = folderPath !== undefined ? folderPath : selectedFolder;
    setActiveTab('explorer');
    onTogglePanel(true);
    setCreatingType(type);
    setParentFolder(targetFolder);
    setNewName('');
    setCreateError('');
    if (targetFolder) {
      setCollapsedFolders(prev => ({ ...prev, [targetFolder]: false }));
    }
  };

  const liveCreatePath = (() => {
    const trimmed = newName.trim().replace(/^\/+|\/+$/g, '');
    if (!trimmed) return '';
    return parentFolder ? `${parentFolder}/${trimmed}` : trimmed;
  })();

  const liveCreateDupError = creatingType && liveCreatePath
    ? getDuplicateWarning(liveCreatePath, creatingType)
    : '';

  const handleSubmitCreate = async () => {
    if (!creatingType || !liveCreatePath) return;
    const dupErr = getDuplicateWarning(liveCreatePath, creatingType);
    if (dupErr) {
      setCreateError(dupErr);
      return;
    }

    try {
      setCreateError('');
      await onCreateItem(liveCreatePath, creatingType);
      if (creatingType === 'folder') {
        setSelectedFolder(liveCreatePath);
      }
      setCreatingType(null);
      setParentFolder('');
      setNewName('');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create');
    }
  };

  const toggleFolder = (folderPath: string) => {
    setSelectedFolder(folderPath);
    setCollapsedFolders(prev => ({ ...prev, [folderPath]: !prev[folderPath] }));
  };

  const startRename = (id: string, fullPath: string, itemType: 'file' | 'folder') => {
    if (!isEditor) return;
    const parts = fullPath.split('/');
    const base = parts[parts.length - 1];
    const prefix = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : '';
    setRenamingId(id);
    setRenamingType(itemType);
    setRenamingPrefix(prefix);
    setRenamingValue(base);
    setRenameError('');
  };

  const submitRename = async () => {
    if (!renamingId) return;
    const trimmed = renamingValue.trim().replace(/^\/+|\/+$/g, '');
    if (!trimmed) {
      setRenamingId(null);
      setRenameError('');
      return;
    }
    const nextFullPath = `${renamingPrefix}${trimmed}`;
    const dupErr = getDuplicateWarning(nextFullPath, renamingType, renamingId);
    if (dupErr) {
      setRenameError(dupErr);
      return;
    }
    try {
      setRenameError('');
      await onRenameItem(renamingId, nextFullPath);
      setRenamingId(null);
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Failed to rename');
    }
  };

  const openContextMenu = (e: React.MouseEvent, targetNode: TreeNode | null) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 200);
    const y = Math.min(e.clientY, window.innerHeight - 230);
    setContextMenu({ x, y, targetNode });
  };

  const tree = buildTree(files);

  const searchAnalysis = (() => {
    const query = searchTerm;
    if (!query) return { matches: [], fileCount: 0, regexError: '' };

    let regex: RegExp;
    try {
      const pattern = useRegex ? query : escapeRegExp(query);
      const finalPattern = wholeWord ? `\\b${pattern}\\b` : pattern;
      regex = new RegExp(finalPattern, matchCase ? 'g' : 'gi');
    } catch {
      return { matches: [], fileCount: 0, regexError: 'Invalid regular expression' };
    }

    const matches: Array<{ file: FileItem; lineNum: number; preview: string }> = [];
    const matchedFileIds = new Set<string>();

    for (const file of files) {
      if (file.type === 'folder') continue;
      const lines = (file.content || '').split('\n');
      lines.forEach((line, idx) => {
        regex.lastIndex = 0;
        if (regex.test(line)) {
          matchedFileIds.add(file.id);
          matches.push({ file, lineNum: idx + 1, preview: line.trim() });
        }
      });
    }

    return { matches, fileCount: matchedFileIds.size, regexError: '' };
  })();

  const handleReplaceAll = async () => {
    if (!isEditor || !searchTerm || searchAnalysis.regexError || searchAnalysis.matches.length === 0) return;

    const pattern = useRegex ? searchTerm : escapeRegExp(searchTerm);
    const finalPattern = wholeWord ? `\\b${pattern}\\b` : pattern;
    const regex = new RegExp(finalPattern, matchCase ? 'g' : 'gi');

    const updates: Array<{ id: string; content: string }> = [];
    for (const file of files) {
      if (file.type === 'folder') continue;
      const current = file.content || '';
      regex.lastIndex = 0;
      if (regex.test(current)) {
        regex.lastIndex = 0;
        updates.push({ id: file.id, content: current.replace(regex, replaceTerm) });
      }
    }

    if (updates.length > 0) {
      await onBulkReplace(updates);
    }
  };

  const renderNode = (node: TreeNode) => {
    if (node.type === 'folder') {
      const isCollapsed = Boolean(collapsedFolders[node.fullPath]);
      const isSelected = selectedFolder === node.fullPath;

      return (
        <div key={node.fullPath} style={{ display: 'flex', flexDirection: 'column' }}>
          <div
            onClick={(e) => {
              e.stopPropagation();
              toggleFolder(node.fullPath);
            }}
            onContextMenu={(e) => openContextMenu(e, node)}
            title={node.fullPath}
            className="cs-nav-item cs-tree-row"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              height: '28px',
              padding: '0 6px 0 8px',
              fontSize: '13px',
              backgroundColor: isSelected ? 'var(--surface-hover)' : 'transparent',
              border: isSelected ? '1px solid var(--border)' : '1px solid transparent',
              color: 'var(--text)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, flex: 1 }}>
              <span style={{ display: 'inline-flex', color: 'var(--text-muted)', flexShrink: 0 }}>
                {isCollapsed ? <ChevronRightIcon size={13} /> : <ChevronDownIcon size={13} />}
              </span>
              <span style={{ display: 'inline-flex', color: 'var(--text-secondary)', flexShrink: 0 }}>
                <FolderIcon size={15} />
              </span>
              {node.file && renamingId === node.file.id ? (
                <input
                  autoFocus
                  type="text"
                  value={renamingValue}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    setRenamingValue(e.target.value);
                    setRenameError('');
                  }}
                  onBlur={submitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitRename();
                    if (e.key === 'Escape') {
                      setRenamingId(null);
                      setRenameError('');
                    }
                  }}
                  className="cs-input"
                  style={{ flex: 1, minWidth: 0, height: '22px', padding: '0 6px', fontSize: '12px', fontFamily: 'monospace' }}
                />
              ) : (
                <span
                  onDoubleClick={(e) => {
                    if (node.file && isEditor) {
                      e.stopPropagation();
                      startRename(node.file.id, node.fullPath, 'folder');
                    }
                  }}
                  title={node.fullPath}
                  style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 }}
                >
                  {node.name}
                </span>
              )}
            </div>

            {isEditor && (
              <div className="cs-tree-actions" style={{ alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    startCreate('file', node.fullPath);
                  }}
                  title={`New file in ${node.name}`}
                  className="cs-btn-ghost"
                  style={{ width: '24px', height: '24px', padding: 0 }}
                >
                  <FilePlusIcon size={14} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    startCreate('folder', node.fullPath);
                  }}
                  title={`New folder in ${node.name}`}
                  className="cs-btn-ghost"
                  style={{ width: '24px', height: '24px', padding: 0 }}
                >
                  <FolderPlusIcon size={14} />
                </button>
                {node.file && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequestDeleteItem(node.file!);
                    }}
                    title="Delete folder"
                    className="cs-btn-ghost cs-btn-danger"
                    style={{ width: '24px', height: '24px', padding: 0 }}
                  >
                    <TrashIcon size={14} />
                  </button>
                )}
              </div>
            )}
          </div>

          {!isCollapsed && node.children.length > 0 && (
            <div style={{ marginLeft: '14px', borderLeft: '1px solid var(--border)', paddingLeft: '4px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
              {node.children.map((child) => renderNode(child))}
            </div>
          )}
        </div>
      );
    }

    const file = node.file!;
    const isActive = file.id === activeFileId;
    const fileColor = getFileColor(file.name, file.language);
    const fileTypers = typingByFile[file.id] || [];

    return (
      <div
        key={file.id}
        onClick={(e) => {
          e.stopPropagation();
          const parts = file.name.split('/');
          setSelectedFolder(parts.length > 1 ? parts.slice(0, -1).join('/') : '');
          onSelectFile(file.id);
        }}
        onContextMenu={(e) => openContextMenu(e, node)}
        title={file.name}
        className="cs-nav-item cs-tree-row"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: '28px',
          padding: '0 6px 0 8px',
          backgroundColor: isActive ? 'var(--surface)' : 'transparent',
          border: isActive ? '1px solid var(--border)' : '1px solid transparent',
          color: isActive ? 'var(--text)' : 'var(--text-secondary)',
          fontSize: '13px',
          fontWeight: isActive ? 500 : 400
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, flex: 1 }}>
          <FileIcon size={15} color={fileColor} />
          {renamingId === file.id ? (
            <input
              autoFocus
              type="text"
              value={renamingValue}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                setRenamingValue(e.target.value);
                setRenameError('');
              }}
              onBlur={submitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitRename();
                if (e.key === 'Escape') {
                  setRenamingId(null);
                  setRenameError('');
                }
              }}
              className="cs-input"
              style={{ flex: 1, minWidth: 0, height: '22px', padding: '0 6px', fontSize: '12px', fontFamily: 'monospace' }}
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                if (isEditor) {
                  e.stopPropagation();
                  startRename(file.id, file.name, 'file');
                }
              }}
              title={file.name}
              style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 400 }}
            >
              {node.name}
            </span>
          )}
          {fileTypers.length > 0 && (
            <span
              title={`${fileTypers.join(', ')} typing...`}
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                backgroundColor: 'var(--success-dot)',
                flexShrink: 0
              }}
            />
          )}
        </div>

        {isEditor && (
          <div className="cs-tree-actions" style={{ alignItems: 'center', gap: '2px', flexShrink: 0 }}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                startRename(file.id, file.name, 'file');
              }}
              title="Rename file"
              className="cs-btn-ghost"
              style={{ width: '24px', height: '24px', padding: 0 }}
            >
              <EditIcon size={14} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRequestDeleteItem(file);
              }}
              title="Delete file"
              className="cs-btn-ghost cs-btn-danger"
              style={{ width: '24px', height: '24px', padding: 0 }}
            >
              <TrashIcon size={14} />
            </button>
          </div>
        )}
      </div>
    );
  };

  const activityItems: Array<{ id: ActivityTab; label: string; icon: React.ReactNode }> = [
    { id: 'explorer', label: 'Explorer (Ctrl+B)', icon: <FileIcon size={17} /> },
    { id: 'search', label: 'Search', icon: <SearchIcon size={17} /> },
    { id: 'git', label: 'Source Control', icon: <GitBranchIcon size={17} /> },
    { id: 'settings', label: 'Settings', icon: <SettingsIcon size={17} /> }
  ];

  const rawTheme = editorSettings.theme || 'auto';
  const previewTheme = rawTheme === 'auto' ? (resolvedTheme === 'dark' ? 'obsidian' : 'light') : rawTheme;
  const previewIsDark = previewTheme !== 'light';
  const previewBg = previewTheme === 'light' ? '#FFFFFF' : previewTheme === 'midnight' ? '#0D1117' : previewTheme === 'contrast' ? '#050506' : '#0A0A0B';

  return (
    <div data-tour="tour-explorer" style={{ display: 'flex', height: '100%', flexShrink: 0, userSelect: 'none' }}>
      <div style={{
        width: '48px',
        minWidth: '48px',
        backgroundColor: 'var(--chrome)',
        borderRight: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        paddingTop: '10px',
        gap: '6px'
      }}>
        {activityItems.map((item) => {
          const active = panelOpen && activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleActivityClick(item.id)}
              title={item.label}
              aria-label={item.label}
              style={{
                position: 'relative',
                width: '36px',
                height: '36px',
                borderRadius: '6px',
                border: active ? '1px solid var(--border)' : '1px solid transparent',
                backgroundColor: active ? 'var(--surface)' : 'transparent',
                color: active ? 'var(--text)' : 'var(--text-muted)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'color 0.15s ease, background-color 0.15s ease'
              }}
            >
              {item.icon}
              {item.id === 'git' && gitAuthExpired && (
                <span style={{
                  position: 'absolute',
                  top: '5px',
                  right: '5px',
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--warning-dot)'
                }} />
              )}
            </button>
          );
        })}
      </div>

      {panelOpen && (
        <aside style={{
          width: '260px',
          minWidth: '260px',
          backgroundColor: 'var(--surface-muted)',
          borderRight: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}>
          {activeTab === 'explorer' && (
            <>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                height: '38px',
                minHeight: '38px',
                padding: '0 8px 0 14px',
                borderBottom: '1px solid var(--border)',
                color: 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                letterSpacing: '0.4px',
                textTransform: 'uppercase'
              }}>
                <span>Explorer</span>
                {isEditor && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                    {onConnectLocalBridge && (
                      <button
                        onClick={onConnectLocalBridge}
                        title={localBridge?.connected ? `Local bridge: ${localBridge.folderName}` : 'Connect local folder'}
                        aria-label="Connect local folder"
                        className="cs-btn-ghost"
                        style={{ width: '28px', height: '28px', padding: 0, color: localBridge?.connected ? 'var(--accent)' : undefined }}
                      >
                        <LinkIcon size={14} />
                      </button>
                    )}
                    <button
                      onClick={() => startCreate('file')}
                      title={selectedFolder ? `New File in ${selectedFolder}` : 'New File'}
                      className="cs-btn-ghost"
                      style={{ width: '28px', height: '28px', padding: 0 }}
                    >
                      <FilePlusIcon size={15} />
                    </button>
                    <button
                      onClick={() => startCreate('folder')}
                      title={selectedFolder ? `New Folder in ${selectedFolder}` : 'New Folder'}
                      className="cs-btn-ghost"
                      style={{ width: '28px', height: '28px', padding: 0 }}
                    >
                      <FolderPlusIcon size={15} />
                    </button>
                  </div>
                )}
              </div>

              {isEditor && localBridge?.connected && (
                <div style={{
                  padding: '8px 10px',
                  borderBottom: '1px solid var(--border)',
                  backgroundColor: 'var(--surface)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                      <span
                        className="cs-status-dot"
                        style={{ backgroundColor: localBridge.watching ? 'var(--success-dot)' : 'var(--warning-dot)' }}
                      />
                      <span
                        title={localBridge.folderName}
                        style={{
                          fontSize: '12px',
                          fontWeight: 500,
                          color: 'var(--text)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                      >
                        {localBridge.folderName}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => onSyncLocalBridgeNow?.()}
                        disabled={localBridge.syncing}
                        title="Sync local folder now"
                        aria-label="Sync local folder now"
                        className="cs-btn-ghost"
                        style={{ width: '24px', height: '24px', padding: 0 }}
                      >
                        <RefreshIcon size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLocalBridgeWatching?.()}
                        title={localBridge.watching ? 'Pause watching' : 'Resume watching'}
                        aria-label={localBridge.watching ? 'Pause watching' : 'Resume watching'}
                        className="cs-btn-ghost"
                        style={{ width: '24px', height: '24px', padding: 0 }}
                      >
                        {localBridge.watching ? <PauseIcon size={12} /> : <PlayIcon size={12} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDisconnectLocalBridge?.()}
                        title="Disconnect local folder"
                        aria-label="Disconnect local folder"
                        className="cs-btn-ghost"
                        style={{ width: '24px', height: '24px', padding: 0 }}
                      >
                        <CloseIcon size={13} />
                      </button>
                    </div>
                  </div>

                  <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                    {localBridge.syncedCount} {localBridge.syncedCount === 1 ? 'file' : 'files'}
                    {localBridge.skippedCount > 0 ? ` · ${localBridge.skippedCount} skipped` : ''}
                    {localBridge.syncing ? ' · Syncing...' : localBridge.lastSyncedAt ? ` · ${localBridge.lastSyncedAt}` : ''}
                  </div>

                  {localBridge.lastChangeLabel && (
                    <div
                      title={localBridge.lastChangeLabel}
                      style={{
                        fontSize: '11px',
                        color: 'var(--text-muted)',
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {localBridge.lastChangeLabel}
                    </div>
                  )}

                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '7px',
                    fontSize: '11.5px',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    userSelect: 'none'
                  }}>
                    <input
                      type="checkbox"
                      checked={localBridge.twoWay}
                      onChange={() => onToggleLocalBridgeTwoWay?.()}
                      className="cs-checkbox"
                    />
                    <span>Two-way sync (save edits to PC)</span>
                  </label>

                  {localBridge.error && (
                    <div className="cs-callout-danger" style={{ padding: '6px 8px', borderRadius: '6px', fontSize: '11.5px' }}>
                      {localBridge.error}
                    </div>
                  )}
                </div>
              )}

              {creatingType && (
                <div style={{ padding: '10px', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                    {parentFolder ? `${parentFolder}/` : 'root/'}
                  </div>
                  <input
                    autoFocus
                    type="text"
                    placeholder={creatingType === 'folder' ? 'folder-name' : 'file.js'}
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      setCreateError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSubmitCreate();
                      if (e.key === 'Escape') {
                        setCreatingType(null);
                        setParentFolder('');
                        setCreateError('');
                      }
                    }}
                    className="cs-input"
                    style={{
                      width: '100%',
                      height: '32px',
                      padding: '0 8px',
                      fontSize: '12.5px',
                      fontFamily: 'monospace',
                      borderColor: (liveCreateDupError || createError) ? 'var(--danger-dot)' : undefined
                    }}
                  />
                  {(liveCreateDupError || createError) && (
                    <div style={{ fontSize: '12px', color: 'var(--danger-text)' }}>
                      {liveCreateDupError || createError}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      onClick={handleSubmitCreate}
                      disabled={!liveCreatePath || Boolean(liveCreateDupError)}
                      className="cs-btn-primary"
                      style={{ flex: 1, height: '28px', fontSize: '12px' }}
                    >
                      Create
                    </button>
                    <button
                      onClick={() => {
                        setCreatingType(null);
                        setParentFolder('');
                        setCreateError('');
                      }}
                      className="cs-btn-secondary"
                      style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {renameError && (
                <div className="cs-callout-danger" style={{ padding: '6px 10px', borderLeft: 'none', borderRight: 'none', fontSize: '12px' }}>
                  {renameError}
                </div>
              )}

              <div
                onClick={() => setSelectedFolder('')}
                onContextMenu={(e) => openContextMenu(e, null)}
                style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', padding: '6px', gap: '1px' }}
              >
                {tree.length === 0 && !creatingType ? (
                  <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '12.5px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                    No files yet.{isEditor ? ' Right-click or use the icons above to create a file or folder.' : ''}
                  </div>
                ) : (
                  tree.map((node) => renderNode(node))
                )}
              </div>
            </>
          )}

          {activeTab === 'search' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div style={{
                height: '38px',
                minHeight: '38px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 14px',
                borderBottom: '1px solid var(--border)',
                color: 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                letterSpacing: '0.4px',
                textTransform: 'uppercase'
              }}>
                <span>Search</span>
                {searchTerm && !searchAnalysis.regexError && (
                  <span style={{ fontSize: '12px', fontWeight: 500, textTransform: 'none', letterSpacing: 0, color: 'var(--text-muted)' }}>
                    {searchAnalysis.matches.length} in {searchAnalysis.fileCount} files
                  </span>
                )}
              </div>

              <div style={{ padding: '10px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <input
                    autoFocus
                    type="text"
                    placeholder="Search..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="cs-input"
                    style={{ flex: 1, minWidth: 0, height: '32px', padding: '0 10px', fontSize: '12.5px' }}
                  />
                  <button
                    onClick={() => setMatchCase(prev => !prev)}
                    title="Match Case"
                    style={{
                      width: '28px',
                      height: '32px',
                      borderRadius: '5px',
                      border: `1px solid ${matchCase ? 'var(--accent)' : 'var(--border)'}`,
                      backgroundColor: matchCase ? 'var(--accent-soft)' : 'var(--surface)',
                      color: matchCase ? 'var(--accent)' : 'var(--text-secondary)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    Aa
                  </button>
                  <button
                    onClick={() => setWholeWord(prev => !prev)}
                    title="Match Whole Word"
                    style={{
                      width: '28px',
                      height: '32px',
                      borderRadius: '5px',
                      border: `1px solid ${wholeWord ? 'var(--accent)' : 'var(--border)'}`,
                      backgroundColor: wholeWord ? 'var(--accent-soft)' : 'var(--surface)',
                      color: wholeWord ? 'var(--accent)' : 'var(--text-secondary)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    ab
                  </button>
                  <button
                    onClick={() => setUseRegex(prev => !prev)}
                    title="Use Regular Expression"
                    style={{
                      width: '28px',
                      height: '32px',
                      borderRadius: '5px',
                      border: `1px solid ${useRegex ? 'var(--accent)' : 'var(--border)'}`,
                      backgroundColor: useRegex ? 'var(--accent-soft)' : 'var(--surface)',
                      color: useRegex ? 'var(--accent)' : 'var(--text-secondary)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    .*
                  </button>
                </div>

                {isEditor && (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type="text"
                      placeholder="Replace across files..."
                      value={replaceTerm}
                      onChange={(e) => setReplaceTerm(e.target.value)}
                      className="cs-input"
                      style={{ flex: 1, minWidth: 0, height: '32px', padding: '0 10px', fontSize: '12.5px' }}
                    />
                    <button
                      onClick={handleReplaceAll}
                      disabled={!searchTerm || Boolean(searchAnalysis.regexError) || searchAnalysis.matches.length === 0}
                      title="Replace all occurrences"
                      className="cs-btn-secondary"
                      style={{ height: '32px', padding: '0 10px', fontSize: '12px', flexShrink: 0 }}
                    >
                      Replace
                    </button>
                  </div>
                )}

                {searchAnalysis.regexError && (
                  <div style={{ fontSize: '12px', color: 'var(--danger-text)' }}>{searchAnalysis.regexError}</div>
                )}
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {!searchTerm ? (
                  <div style={{ padding: '16px 8px', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    Search across all files in this workspace.
                  </div>
                ) : searchAnalysis.matches.length === 0 && !searchAnalysis.regexError ? (
                  <div style={{ padding: '16px 8px', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    No results found.
                  </div>
                ) : (
                  searchAnalysis.matches.slice(0, 100).map((match, idx) => (
                    <button
                      key={`${match.file.id}-${match.lineNum}-${idx}`}
                      title={match.file.name}
                      onClick={() => onSelectFile(match.file.id)}
                      className="cs-nav-item"
                      style={{
                        width: '100%',
                        padding: '7px 8px',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text)', fontWeight: 500 }}>
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {match.file.name}
                        </span>
                        <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace', flexShrink: 0 }}>
                          :{match.lineNum}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {match.preview}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'git' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div style={{
                height: '38px',
                minHeight: '38px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 8px 0 14px',
                borderBottom: '1px solid var(--border)',
                color: 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                letterSpacing: '0.4px',
                textTransform: 'uppercase'
              }}>
                <span>Source Control</span>
                {githubRepo && (
                  <button
                    onClick={onRefreshGitStatus}
                    disabled={isLoadingGitStatus}
                    title="Refresh git status"
                    className="cs-btn-ghost"
                    style={{ height: '26px', padding: '0 8px', fontSize: '12px' }}
                  >
                    {isLoadingGitStatus ? '...' : 'Refresh'}
                  </button>
                )}
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {!githubRepo ? (
                  <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    This workspace is not linked to a GitHub repository. Import a repo from the Dashboard to push and pull commits.
                  </div>
                ) : (
                  <>
                    <div className="cs-card" style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text)', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {githubRepo}
                        </span>
                        <a
                          href={`https://github.com/${githubRepo}/tree/${encodeURIComponent(githubBranch || 'main')}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: '12px', color: 'var(--accent)', textDecoration: 'none', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: '2px', fontWeight: 500 }}
                        >
                          <span>Open</span>
                          <ArrowUpRightIcon size={12} color="var(--accent)" />
                        </a>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                        <span>Branch</span>
                        {isEditor && onSwitchBranch && githubBranches.length > 0 ? (
                          <CustomSelect
                            ariaLabel="Switch branch"
                            value={githubBranch || 'main'}
                            disabled={isPullingGithub}
                            onChange={(val) => onSwitchBranch(val)}
                            menuAlign="right"
                            style={{ height: '28px', fontSize: '12px', fontFamily: 'monospace', width: '140px' }}
                            options={(githubBranches.includes(githubBranch || 'main')
                              ? githubBranches
                              : [githubBranch || 'main', ...githubBranches]
                            ).map((b) => ({ value: b, label: b }))}
                          />
                        ) : (
                          <span style={{ color: 'var(--text)', fontFamily: 'monospace' }}>{githubBranch || 'main'}</span>
                        )}
                      </div>
                    </div>

                    {gitAuthExpired && (
                      <div
                        className="cs-callout-warning"
                        style={{
                          padding: '10px',
                          borderRadius: '6px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          fontSize: '12px',
                          lineHeight: 1.45
                        }}
                      >
                        <span>GitHub authorization expired. Reconnect to push or pull commits.</span>
                        {onReconnectGithub && (
                          <button
                            onClick={onReconnectGithub}
                            className="cs-btn-primary"
                            style={{ height: '30px', fontSize: '12px' }}
                          >
                            Reconnect GitHub
                          </button>
                        )}
                      </div>
                    )}

                    {gitStatus?.remoteBehind && !gitAuthExpired && (
                      <div
                        className="cs-callout-warning"
                        style={{
                          padding: '10px',
                          borderRadius: '6px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          fontSize: '12px'
                        }}
                      >
                        <span>Remote branch has newer commits.</span>
                        {isEditor && (
                          <button
                            onClick={onPullGithub}
                            disabled={isPullingGithub}
                            className="cs-btn-secondary"
                            style={{ height: '30px', fontSize: '12px' }}
                          >
                            {isPullingGithub ? 'Pulling...' : 'Pull latest'}
                          </button>
                        )}
                      </div>
                    )}

                    {isEditor && (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        {onOpenPushModal && (() => {
                          const canPush = !gitAuthExpired && Boolean(gitStatus && gitStatus.changedCount > 0);
                          return (
                            <button
                              onClick={onOpenPushModal}
                              disabled={!canPush}
                              title={gitAuthExpired ? 'Reconnect GitHub first' : canPush ? 'Push changes to GitHub' : 'No changes to push'}
                              className="cs-btn-primary"
                              style={{ flex: 1, height: '34px', fontSize: '12.5px' }}
                            >
                              Push{gitStatus && gitStatus.changedCount > 0 ? ` (${gitStatus.changedCount})` : ''}
                            </button>
                          );
                        })()}
                        <button
                          onClick={onPullGithub}
                          disabled={gitAuthExpired || isPullingGithub}
                          title={gitAuthExpired ? 'Reconnect GitHub first' : 'Pull latest from GitHub'}
                          className="cs-btn-secondary"
                          style={{ height: '34px', padding: '0 12px', fontSize: '12.5px' }}
                        >
                          {isPullingGithub ? '...' : 'Pull'}
                        </button>
                      </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                        Changes ({gitStatus?.changedCount || 0})
                      </div>
                      {isLoadingGitStatus && !gitStatus ? (
                        <div className="cs-skeleton" style={{ height: '48px', width: '100%' }} />
                      ) : !gitStatus || gitStatus.changedFiles.length === 0 ? (
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Working tree clean</div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          {gitStatus.changedFiles.map((cf) => {
                            const matched = files.find((f) => f.name === cf.path);
                            return (
                              <button
                                key={cf.path}
                                title={cf.path}
                                onClick={() => {
                                  if (matched) onSelectFile(matched.id);
                                }}
                                className="cs-nav-item"
                                style={{
                                  width: '100%',
                                  padding: '5px 8px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  fontSize: '12px',
                                  fontFamily: 'monospace'
                                }}
                              >
                                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text)' }}>
                                  {cf.path}
                                </span>
                                <span style={{
                                  fontWeight: 700,
                                  color: cf.status === 'added' ? 'var(--success-text)' : 'var(--warning-text)',
                                  flexShrink: 0
                                }}>
                                  {cf.status === 'added' ? 'A' : 'M'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {gitStatus && gitStatus.commits.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '8px', borderTop: '1px solid var(--border)' }}>
                        <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                          Recent commits
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {gitStatus.commits.map((c) => (
                            <a
                              key={c.sha}
                              href={c.url}
                              target="_blank"
                              rel="noreferrer"
                              className="cs-nav-item"
                              style={{ padding: '6px 8px', textDecoration: 'none', display: 'flex', flexDirection: 'column', gap: '2px' }}
                            >
                              <div style={{ fontSize: '12px', color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {c.message}
                              </div>
                              <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                                {c.sha} · {c.author}
                              </div>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div style={{
                height: '38px',
                minHeight: '38px',
                display: 'flex',
                alignItems: 'center',
                padding: '0 14px',
                borderBottom: '1px solid var(--border)',
                color: 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                letterSpacing: '0.4px',
                textTransform: 'uppercase'
              }}>
                Settings
              </div>
              <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                    Appearance
                  </span>
                  <ThemeModeToggle compact />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="editor-theme" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                    Editor theme
                  </label>
                  <CustomSelect
                    id="editor-theme"
                    ariaLabel="Editor theme"
                    value={rawTheme}
                    onChange={(val) => onChangeEditorSettings({ ...editorSettings, theme: val as EditorThemeId, themeVersion: 3 })}
                    style={{ height: '34px', fontSize: '13px', width: '100%' }}
                    options={[
                      { value: 'auto', label: 'Match appearance' },
                      { value: 'obsidian', label: 'Obsidian Dark' },
                      { value: 'midnight', label: 'GitHub Midnight' },
                      { value: 'contrast', label: 'High Contrast Dark' },
                      { value: 'light', label: 'GitHub Light' }
                    ]}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="editor-font-size" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                    Font size
                  </label>
                  <CustomSelect
                    id="editor-font-size"
                    ariaLabel="Font size"
                    value={String(editorSettings.fontSize)}
                    onChange={(val) => onChangeEditorSettings({ ...editorSettings, fontSize: Number(val) })}
                    style={{ height: '34px', fontSize: '13px', width: '100%' }}
                    options={[
                      { value: '12', label: '12px (Compact)' },
                      { value: '14', label: '14px (Default)' },
                      { value: '16', label: '16px (Large)' }
                    ]}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="editor-tab-size" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                    Tab size
                  </label>
                  <CustomSelect
                    id="editor-tab-size"
                    ariaLabel="Tab size"
                    value={String(editorSettings.tabSize)}
                    onChange={(val) => onChangeEditorSettings({ ...editorSettings, tabSize: Number(val) })}
                    style={{ height: '34px', fontSize: '13px', width: '100%' }}
                    options={[
                      { value: '2', label: '2 spaces' },
                      { value: '4', label: '4 spaces' }
                    ]}
                  />
                </div>

                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', fontSize: '13px', color: 'var(--text)' }}>
                  <span>Word wrap</span>
                  <input
                    type="checkbox"
                    className="cs-switch"
                    checked={editorSettings.wordWrap}
                    onChange={(e) => onChangeEditorSettings({ ...editorSettings, wordWrap: e.target.checked })}
                  />
                </label>

                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', fontSize: '13px', color: 'var(--text)' }}>
                  <span>Line numbers</span>
                  <input
                    type="checkbox"
                    className="cs-switch"
                    checked={editorSettings.lineNumbers}
                    onChange={(e) => onChangeEditorSettings({ ...editorSettings, lineNumbers: e.target.checked })}
                  />
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                    Preview
                  </span>
                  <div style={{
                    borderRadius: '6px',
                    border: '1px solid var(--border)',
                    backgroundColor: previewBg,
                    padding: '10px 12px',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    fontSize: `${editorSettings.fontSize}px`,
                    lineHeight: 1.55,
                    color: previewIsDark ? '#E7EBF2' : '#1F2328',
                    whiteSpace: editorSettings.wordWrap ? 'pre-wrap' : 'pre',
                    overflowX: 'auto'
                  }}>
                    <div>
                      {editorSettings.lineNumbers && <span style={{ color: previewIsDark ? '#64748B' : '#737373', marginRight: '10px' }}>1</span>}
                      <span style={{ color: previewIsDark ? '#FF7B72' : '#CF222E' }}>function</span> <span style={{ color: previewIsDark ? '#79C0FF' : '#953800' }}>sync</span>() {'{'}
                    </div>
                    <div>
                      {editorSettings.lineNumbers && <span style={{ color: previewIsDark ? '#64748B' : '#737373', marginRight: '10px' }}>2</span>}
                      {' '.repeat(editorSettings.tabSize)}
                      <span style={{ color: previewIsDark ? '#FF7B72' : '#CF222E' }}>return</span> <span style={{ color: previewIsDark ? '#A5D6FF' : '#0A3069' }}>"live"</span>;
                    </div>
                    <div>
                      {editorSettings.lineNumbers && <span style={{ color: previewIsDark ? '#64748B' : '#737373', marginRight: '10px' }}>3</span>}
                      {'}'}
                    </div>
                  </div>
                </div>

                <button
                  onClick={onOpenShortcuts}
                  className="cs-btn-secondary"
                  style={{ height: '34px', fontSize: '12.5px', marginTop: '2px' }}
                >
                  Keyboard shortcuts (?)
                </button>
              </div>
            </div>
          )}
        </aside>
      )}

      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="cs-popover"
          style={{
            position: 'fixed',
            top: `${contextMenu.y}px`,
            left: `${contextMenu.x}px`,
            width: '188px',
            padding: '6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            zIndex: 1400
          }}
        >
          {isEditor && (
            <>
              <button
                onClick={() => {
                  const target = contextMenu.targetNode;
                  const folderPath = target?.type === 'folder'
                    ? target.fullPath
                    : target?.fullPath.includes('/')
                      ? target.fullPath.split('/').slice(0, -1).join('/')
                      : '';
                  setContextMenu(null);
                  startCreate('file', folderPath);
                }}
                className="cs-nav-item"
                style={{ width: '100%', padding: '7px 8px', fontSize: '12.5px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <FilePlusIcon size={14} color="var(--text-muted)" />
                <span>New File</span>
              </button>
              <button
                onClick={() => {
                  const target = contextMenu.targetNode;
                  const folderPath = target?.type === 'folder'
                    ? target.fullPath
                    : target?.fullPath.includes('/')
                      ? target.fullPath.split('/').slice(0, -1).join('/')
                      : '';
                  setContextMenu(null);
                  startCreate('folder', folderPath);
                }}
                className="cs-nav-item"
                style={{ width: '100%', padding: '7px 8px', fontSize: '12.5px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <FolderPlusIcon size={14} color="var(--text-muted)" />
                <span>New Folder</span>
              </button>
            </>
          )}

          {contextMenu.targetNode?.file && (
            <>
              {isEditor && <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />}
              <button
                onClick={() => {
                  const path = contextMenu.targetNode!.fullPath;
                  setContextMenu(null);
                  navigator.clipboard.writeText(path);
                }}
                className="cs-nav-item"
                style={{ width: '100%', padding: '7px 8px', fontSize: '12.5px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <CopyIcon size={14} color="var(--text-muted)" />
                <span>Copy Path</span>
              </button>
              {isEditor && (
                <>
                  <button
                    onClick={() => {
                      const node = contextMenu.targetNode!;
                      setContextMenu(null);
                      startRename(node.file!.id, node.fullPath, node.type);
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '12.5px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <EditIcon size={14} color="var(--text-muted)" />
                    <span>Rename</span>
                  </button>
                  {contextMenu.targetNode.type === 'file' && (
                    <button
                      onClick={() => {
                        const file = contextMenu.targetNode!.file!;
                        setContextMenu(null);
                        onDuplicateItem(file);
                      }}
                      className="cs-nav-item"
                      style={{ width: '100%', padding: '7px 8px', fontSize: '12.5px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                    >
                      <CopyIcon size={14} color="var(--text-muted)" />
                      <span>Duplicate</span>
                    </button>
                  )}
                  <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />
                  <button
                    onClick={() => {
                      const file = contextMenu.targetNode!.file!;
                      setContextMenu(null);
                      onRequestDeleteItem(file);
                    }}
                    className="cs-nav-item cs-btn-danger"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '12.5px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <TrashIcon size={14} color="currentColor" />
                    <span>Delete</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
