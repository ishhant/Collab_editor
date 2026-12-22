import { useState, useEffect, useRef } from 'react';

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
  theme?: 'obsidian' | 'midnight' | 'contrast';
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

const FilesActivityIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
  </svg>
);

const SearchActivityIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

const GitActivityIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="18" cy="18" r="3" />
    <circle cx="6" cy="6" r="3" />
    <path d="M6 21V9a9 9 0 0 0 9 9" />
  </svg>
);

const SettingsActivityIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const NewFileIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.5 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5L9.5 1.5Z" />
    <path d="M9.5 1.5V5H13" />
    <path d="M8 7.5v4" />
    <path d="M6 9.5h4" />
  </svg>
);

const NewFolderIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 3.5a1 1 0 0 1 1-1h3.2l1.3 1.5H13a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.5Z" />
    <path d="M8 7v3.5" />
    <path d="M6.25 8.75h3.5" />
  </svg>
);

const FolderIcon = ({ open }: { open: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
    {open ? (
      <path d="M2 4a1 1 0 0 1 1-1h3.1l1.2 1.4H13a1 1 0 0 1 1 1V7H4.2L2.3 12.5A1 1 0 0 1 2 11.8V4Zm2.2 3h9.8l-1.5 5.3a1 1 0 0 1-.96.7H2.8L4.2 7Z" />
    ) : (
      <path d="M2 4a1 1 0 0 1 1-1h3.1l1.2 1.4H13a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4Z" />
    )}
  </svg>
);

const RenameIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11.5 2.5a1.4 1.4 0 0 1 2 2L5.5 12.5 2.5 13.5l1-3 8-8Z" />
  </svg>
);

const TrashIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 4.5h10" />
    <path d="M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5" />
    <path d="M4.5 4.5l.7 8.5a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.7-8.5" />
  </svg>
);

const getFileColor = (fileName: string, lang: string) => {
  const lower = fileName.toLowerCase();
  const ext = lower.split('.').pop() || '';
  if (lower.endsWith('.env') || lower.startsWith('.env')) return '#FBBF24';
  if (ext === 'jsx' || ext === 'tsx' || ext === 'ts') return '#38BDF8';
  if (ext === 'js' || lang === 'javascript') return '#FACC15';
  if (ext === 'py' || lang === 'python') return '#60A5FA';
  if (ext === 'css' || ext === 'scss' || lang === 'css') return '#C084FC';
  if (ext === 'html' || ext === 'htm' || lang === 'html') return '#FB923C';
  if (ext === 'json' || lang === 'json') return '#34D399';
  return '#A3AEC2';
};

const FileTypeIcon = ({ color }: { color: string }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M9.5 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5L9.5 1.5Z" />
    <path d="M9.5 1.5V5H13" />
    <path d="M5.5 8.5h5" />
    <path d="M5.5 11h3.5" />
  </svg>
);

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
  onRequestDeleteItem
}: SidebarProps) => {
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
              backgroundColor: isSelected ? 'var(--raised)' : 'transparent',
              color: 'var(--text)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: '10px', color: 'var(--muted)', width: '10px', textAlign: 'center', flexShrink: 0 }}>
                {isCollapsed ? '▸' : '▾'}
              </span>
              <span style={{ display: 'inline-flex', color: 'var(--muted)', flexShrink: 0 }}>
                <FolderIcon open={!isCollapsed} />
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
                  style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 }}
                >
                  {node.name}
                </span>
              )}
            </div>

            {isEditor && (
              <div className="cs-tree-actions" style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    startCreate('file', node.fullPath);
                  }}
                  title={`New file in ${node.name}`}
                  className="cs-btn-ghost"
                  style={{ width: '24px', height: '24px', padding: 0, color: 'var(--muted)' }}
                >
                  <NewFileIcon />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    startCreate('folder', node.fullPath);
                  }}
                  title={`New folder in ${node.name}`}
                  className="cs-btn-ghost"
                  style={{ width: '24px', height: '24px', padding: 0, color: 'var(--muted)' }}
                >
                  <NewFolderIcon />
                </button>
                {node.file && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequestDeleteItem(node.file!);
                    }}
                    title="Delete folder"
                    className="cs-btn-ghost cs-btn-danger"
                    style={{ width: '24px', height: '24px', padding: 0, color: 'var(--muted)' }}
                  >
                    <TrashIcon />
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
          backgroundColor: isActive ? 'var(--raised)' : 'transparent',
          color: isActive ? 'var(--text)' : 'var(--muted)',
          fontSize: '13px',
          fontWeight: isActive ? 500 : 400
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
          <FileTypeIcon color={fileColor} />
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
              style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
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
                backgroundColor: 'var(--success)',
                flexShrink: 0
              }}
            />
          )}
        </div>

        {isEditor && (
          <div className="cs-tree-actions" style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                startRename(file.id, file.name, 'file');
              }}
              title="Rename file"
              className="cs-btn-ghost"
              style={{ width: '24px', height: '24px', padding: 0, color: 'var(--muted)' }}
            >
              <RenameIcon />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRequestDeleteItem(file);
              }}
              title="Delete file"
              className="cs-btn-ghost cs-btn-danger"
              style={{ width: '24px', height: '24px', padding: 0, color: 'var(--muted)' }}
            >
              <TrashIcon />
            </button>
          </div>
        )}
      </div>
    );
  };

  const activityItems: Array<{ id: ActivityTab; shortLabel: string; label: string; icon: React.ReactNode }> = [
    { id: 'explorer', shortLabel: 'Files', label: 'Explorer (Ctrl+B)', icon: <FilesActivityIcon /> },
    { id: 'search', shortLabel: 'Search', label: 'Search in files', icon: <SearchActivityIcon /> },
    { id: 'git', shortLabel: 'Git', label: 'Source Control (GitHub)', icon: <GitActivityIcon /> },
    { id: 'settings', shortLabel: 'Prefs', label: 'Editor Settings', icon: <SettingsActivityIcon /> }
  ];

  return (
    <div data-tour="tour-explorer" style={{ display: 'flex', height: '100%', flexShrink: 0, userSelect: 'none' }}>
      <div style={{
        width: '56px',
        minWidth: '56px',
        backgroundColor: 'var(--surface)',
        borderRight: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        paddingTop: '10px',
        gap: '8px'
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
                width: '44px',
                height: '44px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: active ? 'var(--raised)' : 'transparent',
                color: active ? 'var(--text)' : 'var(--muted)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                cursor: 'pointer',
                transition: 'color 0.15s ease, background-color 0.15s ease'
              }}
            >
              {active && (
                <span style={{
                  position: 'absolute',
                  left: '-6px',
                  top: '8px',
                  bottom: '8px',
                  width: '2px',
                  backgroundColor: 'var(--accent)',
                  borderRadius: '2px'
                }} />
              )}
              {item.icon}
              <span style={{ fontSize: '9.5px', fontWeight: 500, letterSpacing: '0.1px', lineHeight: 1 }}>
                {item.shortLabel}
              </span>
              {item.id === 'git' && gitAuthExpired && (
                <span style={{
                  position: 'absolute',
                  top: '5px',
                  right: '6px',
                  width: '7px',
                  height: '7px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--warning)'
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
          backgroundColor: 'var(--surface)',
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
                color: 'var(--muted)',
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.6px',
                textTransform: 'uppercase'
              }}>
                <span>Explorer</span>
                {isEditor && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                    <button
                      onClick={() => startCreate('file')}
                      title={selectedFolder ? `New File in ${selectedFolder}` : 'New File'}
                      className="cs-btn-ghost"
                      style={{ width: '32px', height: '32px', padding: 0 }}
                    >
                      <NewFileIcon />
                    </button>
                    <button
                      onClick={() => startCreate('folder')}
                      title={selectedFolder ? `New Folder in ${selectedFolder}` : 'New Folder'}
                      className="cs-btn-ghost"
                      style={{ width: '32px', height: '32px', padding: 0 }}
                    >
                      <NewFolderIcon />
                    </button>
                  </div>
                )}
              </div>

              {creatingType && (
                <div style={{ padding: '10px', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--raised)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace' }}>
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
                      borderColor: (liveCreateDupError || createError) ? 'var(--danger)' : undefined
                    }}
                  />
                  {(liveCreateDupError || createError) && (
                    <div style={{ fontSize: '11.5px', color: 'var(--danger)' }}>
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
                <div style={{ padding: '6px 10px', backgroundColor: 'var(--danger-soft)', borderBottom: '1px solid var(--border)', fontSize: '11.5px', color: 'var(--danger)' }}>
                  {renameError}
                </div>
              )}

              <div
                onClick={() => setSelectedFolder('')}
                onContextMenu={(e) => openContextMenu(e, null)}
                style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', padding: '6px', gap: '1px' }}
              >
                {tree.length === 0 && !creatingType ? (
                  <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '12.5px', color: 'var(--muted)', lineHeight: 1.5 }}>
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
                color: 'var(--muted)',
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.6px',
                textTransform: 'uppercase'
              }}>
                <span>Search</span>
                {searchTerm && !searchAnalysis.regexError && (
                  <span style={{ fontSize: '11px', fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>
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
                      backgroundColor: matchCase ? 'var(--accent-soft)' : 'var(--bg)',
                      color: matchCase ? 'var(--text)' : 'var(--muted)',
                      fontSize: '11px',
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
                      backgroundColor: wholeWord ? 'var(--accent-soft)' : 'var(--bg)',
                      color: wholeWord ? 'var(--text)' : 'var(--muted)',
                      fontSize: '11px',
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
                      backgroundColor: useRegex ? 'var(--accent-soft)' : 'var(--bg)',
                      color: useRegex ? 'var(--text)' : 'var(--muted)',
                      fontSize: '11px',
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
                      style={{ height: '32px', padding: '0 10px', fontSize: '11.5px', flexShrink: 0 }}
                    >
                      Replace
                    </button>
                  </div>
                )}

                {searchAnalysis.regexError && (
                  <div style={{ fontSize: '11.5px', color: 'var(--danger)' }}>{searchAnalysis.regexError}</div>
                )}
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {!searchTerm ? (
                  <div style={{ padding: '16px 8px', fontSize: '12.5px', color: 'var(--muted)' }}>
                    Search across all files in this workspace.
                  </div>
                ) : searchAnalysis.matches.length === 0 && !searchAnalysis.regexError ? (
                  <div style={{ padding: '16px 8px', fontSize: '12.5px', color: 'var(--muted)' }}>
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
                        <span style={{ color: 'var(--muted)', fontFamily: 'monospace', flexShrink: 0 }}>
                          :{match.lineNum}
                        </span>
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--muted)', fontFamily: 'monospace', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
                color: 'var(--muted)',
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.6px',
                textTransform: 'uppercase'
              }}>
                <span>Source Control</span>
                {githubRepo && (
                  <button
                    onClick={onRefreshGitStatus}
                    disabled={isLoadingGitStatus}
                    title="Refresh git status"
                    className="cs-btn-ghost"
                    style={{ height: '26px', padding: '0 8px', fontSize: '11.5px' }}
                  >
                    {isLoadingGitStatus ? '...' : 'Refresh'}
                  </button>
                )}
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {!githubRepo ? (
                  <div style={{ fontSize: '12.5px', color: 'var(--muted)', lineHeight: 1.5 }}>
                    This workspace is not linked to a GitHub repository. Import a repo from the Dashboard to push and pull commits.
                  </div>
                ) : (
                  <>
                    <div className="cs-card" style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text)', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {githubRepo}
                        </span>
                        <a
                          href={`https://github.com/${githubRepo}/tree/${encodeURIComponent(githubBranch || 'main')}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: '11px', color: 'var(--accent)', textDecoration: 'none', flexShrink: 0 }}
                        >
                          Open ↗
                        </a>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '12px', color: 'var(--muted)' }}>
                        <span>Branch</span>
                        {isEditor && onSwitchBranch && githubBranches.length > 0 ? (
                          <select
                            aria-label="Switch branch"
                            value={githubBranch || 'main'}
                            disabled={isPullingGithub}
                            onChange={(e) => onSwitchBranch(e.target.value)}
                            className="cs-select"
                            style={{ height: '28px', fontSize: '12px', fontFamily: 'monospace', maxWidth: '150px', flex: 1 }}
                          >
                            {(githubBranches.includes(githubBranch || 'main')
                              ? githubBranches
                              : [githubBranch || 'main', ...githubBranches]
                            ).map((b) => (
                              <option key={b} value={b}>{b}</option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ color: 'var(--text)', fontFamily: 'monospace' }}>{githubBranch || 'main'}</span>
                        )}
                      </div>
                    </div>

                    {gitAuthExpired && (
                      <div style={{
                        padding: '10px',
                        borderRadius: '6px',
                        backgroundColor: 'var(--warning-soft)',
                        border: '1px solid rgba(251, 191, 36, 0.35)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        fontSize: '12px',
                        color: 'var(--warning)',
                        lineHeight: 1.45
                      }}>
                        <span>GitHub authorization expired — Push and Pull are paused until you reconnect.</span>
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
                      <div style={{
                        padding: '10px',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(251, 191, 36, 0.1)',
                        border: '1px solid rgba(251, 191, 36, 0.35)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        fontSize: '12px',
                        color: 'var(--warning)'
                      }}>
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
                          const canPush = !gitAuthExpired && !isLoadingGitStatus && Boolean(gitStatus && gitStatus.changedCount > 0);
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
                      <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
                        Changes ({gitStatus?.changedCount || 0})
                      </div>
                      {isLoadingGitStatus ? (
                        <div className="cs-skeleton" style={{ height: '48px', width: '100%' }} />
                      ) : !gitStatus || gitStatus.changedFiles.length === 0 ? (
                        <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Working tree clean</div>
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
                                  color: cf.status === 'added' ? 'var(--success)' : 'var(--warning)',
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
                        <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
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
                              <div style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace' }}>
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
                color: 'var(--muted)',
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.6px',
                textTransform: 'uppercase'
              }}>
                Editor Settings
              </div>
              <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="editor-theme" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                    Color theme
                  </label>
                  <select
                    id="editor-theme"
                    value={editorSettings.theme || 'obsidian'}
                    onChange={(e) => onChangeEditorSettings({ ...editorSettings, theme: e.target.value as 'obsidian' | 'midnight' | 'contrast' })}
                    className="cs-select"
                    style={{ height: '36px', fontSize: '13px' }}
                  >
                    <option value="obsidian">Obsidian Dark</option>
                    <option value="midnight">GitHub Midnight</option>
                    <option value="contrast">High Contrast</option>
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="editor-font-size" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                    Font size
                  </label>
                  <select
                    id="editor-font-size"
                    value={editorSettings.fontSize}
                    onChange={(e) => onChangeEditorSettings({ ...editorSettings, fontSize: Number(e.target.value) })}
                    className="cs-select"
                    style={{ height: '36px', fontSize: '13px' }}
                  >
                    <option value={12}>12px (Compact)</option>
                    <option value={14}>14px (Default)</option>
                    <option value={16}>16px (Large)</option>
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="editor-tab-size" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                    Tab size
                  </label>
                  <select
                    id="editor-tab-size"
                    value={editorSettings.tabSize}
                    onChange={(e) => onChangeEditorSettings({ ...editorSettings, tabSize: Number(e.target.value) })}
                    className="cs-select"
                    style={{ height: '36px', fontSize: '13px' }}
                  >
                    <option value={2}>2 spaces</option>
                    <option value={4}>4 spaces</option>
                  </select>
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
                  <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--muted)' }}>
                    Live preview
                  </span>
                  <div style={{
                    borderRadius: '8px',
                    border: '1px solid var(--border)',
                    backgroundColor: editorSettings.theme === 'midnight' ? '#0D1117' : editorSettings.theme === 'contrast' ? '#07090C' : '#0B0D10',
                    padding: '10px 12px',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    fontSize: `${editorSettings.fontSize}px`,
                    lineHeight: 1.55,
                    color: 'var(--text)',
                    whiteSpace: editorSettings.wordWrap ? 'pre-wrap' : 'pre',
                    overflowX: 'auto'
                  }}>
                    <div>
                      {editorSettings.lineNumbers && <span style={{ color: '#64748B', marginRight: '10px' }}>1</span>}
                      <span style={{ color: '#818CF8' }}>function</span> sync() {'{'}
                    </div>
                    <div>
                      {editorSettings.lineNumbers && <span style={{ color: '#64748B', marginRight: '10px' }}>2</span>}
                      {' '.repeat(editorSettings.tabSize)}
                      <span style={{ color: '#34D399' }}>return</span> <span style={{ color: '#FACC15' }}>"live"</span>;
                    </div>
                    <div>
                      {editorSettings.lineNumbers && <span style={{ color: '#64748B', marginRight: '10px' }}>3</span>}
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
            width: '184px',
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
                style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
              >
                New File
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
                style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
              >
                New Folder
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
                style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
              >
                Copy Path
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
                    style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
                  >
                    Rename
                  </button>
                  {contextMenu.targetNode.type === 'file' && (
                    <button
                      onClick={() => {
                        const file = contextMenu.targetNode!.file!;
                        setContextMenu(null);
                        onDuplicateItem(file);
                      }}
                      className="cs-nav-item"
                      style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
                    >
                      Duplicate
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const file = contextMenu.targetNode!.file!;
                      setContextMenu(null);
                      onRequestDeleteItem(file);
                    }}
                    className="cs-nav-item cs-btn-danger"
                    style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left', color: 'var(--danger)' }}
                  >
                    Delete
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
