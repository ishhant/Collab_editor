import { useState } from 'react';

export interface FileItem {
  id: string;
  name: string;
  type?: 'file' | 'folder';
  language: string;
  content: string;
}

interface SidebarProps {
  files: FileItem[];
  activeFileId: string;
  typingByFile?: Record<string, string[]>;
  onSelectFile: (id: string) => void;
  onCreateItem: (name: string, type: 'file' | 'folder') => Promise<void>;
  onRenameItem: (id: string, newName: string) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  isOpen: boolean;
  onToggle: () => void;
}

interface TreeNode {
  id: string;
  name: string;
  fullPath: string;
  type: 'file' | 'folder';
  file?: FileItem;
  children: TreeNode[];
}

const NewFileIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.5 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5L9.5 1.5Z" />
    <path d="M9.5 1.5V5H13" />
    <path d="M8 7.5v4" />
    <path d="M6 9.5h4" />
  </svg>
);

const NewFolderIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 3.5a1 1 0 0 1 1-1h3.2l1.3 1.5H13a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.5Z" />
    <path d="M8 7v3.5" />
    <path d="M6.25 8.75h3.5" />
  </svg>
);

const CollapseIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
    <path d="M6 2.5v11" />
  </svg>
);

const FolderIcon = ({ open }: { open: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
    {open ? (
      <path d="M2 4a1 1 0 0 1 1-1h3.1l1.2 1.4H13a1 1 0 0 1 1 1V7H4.2L2.3 12.5A1 1 0 0 1 2 11.8V4Zm2.2 3h9.8l-1.5 5.3a1 1 0 0 1-.96.7H2.8L4.2 7Z" />
    ) : (
      <path d="M2 4a1 1 0 0 1 1-1h3.1l1.2 1.4H13a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4Z" />
    )}
  </svg>
);

const FileIcon = ({ color }: { color: string }) => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.5 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5L9.5 1.5Z" />
    <path d="M9.5 1.5V5H13" />
  </svg>
);

const TrashIcon = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 4.5h10" />
    <path d="M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5" />
    <path d="M4.5 4.5l.7 8.5a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.7-8.5" />
  </svg>
);

const RenameIcon = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11.5 2.5a1.4 1.4 0 0 1 2 2L5.5 12.5 2.5 13.5l1-3 8-8Z" />
  </svg>
);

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
  onSelectFile,
  onCreateItem,
  onRenameItem,
  onDeleteItem,
  isOpen,
  onToggle
}: SidebarProps) => {
  const [creatingType, setCreatingType] = useState<'file' | 'folder' | null>(null);
  const [parentFolder, setParentFolder] = useState<string>('');
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [newName, setNewName] = useState<string>('');
  const [createError, setCreateError] = useState<string>('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingPrefix, setRenamingPrefix] = useState<string>('');
  const [renamingValue, setRenamingValue] = useState<string>('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});

  const getFileAccent = (lang: string) => {
    switch (lang) {
      case 'javascript': return '#eab308';
      case 'python': return '#60a5fa';
      case 'html': return '#f97316';
      case 'css': return '#c084fc';
      case 'json': return '#4ade80';
      default: return '#71717a';
    }
  };

  const startCreate = (type: 'file' | 'folder', folderPath?: string) => {
    const targetFolder = folderPath !== undefined ? folderPath : selectedFolder;
    setCreatingType(type);
    setParentFolder(targetFolder);
    setNewName('');
    setCreateError('');
    if (targetFolder) {
      setCollapsedFolders(prev => ({ ...prev, [targetFolder]: false }));
    }
  };

  const handleSubmitCreate = async () => {
    if (!creatingType) return;
    const trimmed = newName.trim().replace(/^\/+|\/+$/g, '');
    if (!trimmed) {
      setCreatingType(null);
      setParentFolder('');
      return;
    }

    const fullPath = parentFolder ? `${parentFolder}/${trimmed}` : trimmed;
    try {
      setCreateError('');
      await onCreateItem(fullPath, creatingType);
      if (creatingType === 'folder') {
        setSelectedFolder(fullPath);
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

  const startRename = (id: string, fullPath: string) => {
    const parts = fullPath.split('/');
    const base = parts[parts.length - 1];
    const prefix = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : '';
    setRenamingId(id);
    setRenamingPrefix(prefix);
    setRenamingValue(base);
    setCreateError('');
  };

  const submitRename = async () => {
    if (!renamingId) return;
    const trimmed = renamingValue.trim().replace(/^\/+|\/+$/g, '');
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    const nextFullPath = `${renamingPrefix}${trimmed}`;
    try {
      await onRenameItem(renamingId, nextFullPath);
      setRenamingId(null);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to rename');
      setRenamingId(null);
    }
  };

  if (!isOpen) {
    return (
      <div style={{
        width: '42px',
        backgroundColor: '#0c0c0e',
        borderRight: '1px solid #222226',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        paddingTop: '7px'
      }}>
        <button
          onClick={onToggle}
          title="Open Explorer"
          className="cs-btn-ghost"
          style={{
            width: '28px',
            height: '28px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0
          }}
        >
          <CollapseIcon />
        </button>
      </div>
    );
  }

  const tree = buildTree(files);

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
            className="cs-nav-item cs-tree-row"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              height: '28px',
              padding: '0 6px 0 8px',
              fontSize: '13px',
              backgroundColor: isSelected ? '#141418' : 'transparent',
              color: isSelected ? '#fafafa' : '#e4e4e7'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: '10px', color: '#71717a', width: '10px', textAlign: 'center', flexShrink: 0 }}>
                {isCollapsed ? '▸' : '▾'}
              </span>
              <span style={{ display: 'inline-flex', color: '#a1a1aa', flexShrink: 0 }}>
                <FolderIcon open={!isCollapsed} />
              </span>
              {node.file && renamingId === node.file.id ? (
                <input
                  autoFocus
                  type="text"
                  value={renamingValue}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setRenamingValue(e.target.value)}
                  onBlur={submitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitRename();
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                  className="cs-input"
                  style={{ flex: 1, minWidth: 0, padding: '1px 5px', fontSize: '12px', fontFamily: 'monospace' }}
                />
              ) : (
                <span
                  onDoubleClick={(e) => {
                    if (node.file) {
                      e.stopPropagation();
                      startRename(node.file.id, node.fullPath);
                    }
                  }}
                  style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 }}
                >
                  {node.name}
                </span>
              )}
            </div>

            <div className="cs-tree-actions" style={{ display: 'flex', alignItems: 'center', gap: '1px', flexShrink: 0 }}>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  startCreate('file', node.fullPath);
                }}
                title={`New file in ${node.name}`}
                className="cs-btn-ghost"
                style={{ width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, color: '#a1a1aa' }}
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
                style={{ width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, color: '#a1a1aa' }}
              >
                <NewFolderIcon />
              </button>
              {node.file && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      startRename(node.file!.id, node.fullPath);
                    }}
                    title="Rename folder"
                    className="cs-btn-ghost"
                    style={{ width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, color: '#a1a1aa' }}
                  >
                    <RenameIcon />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (selectedFolder === node.fullPath) setSelectedFolder('');
                      onDeleteItem(node.file!.id);
                    }}
                    title="Delete folder"
                    className="cs-btn-ghost cs-btn-danger"
                    style={{ width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, color: '#71717a' }}
                  >
                    <TrashIcon />
                  </button>
                </>
              )}
            </div>
          </div>

          {!isCollapsed && node.children.length > 0 && (
            <div style={{ marginLeft: '14px', borderLeft: '1px solid #222226', paddingLeft: '4px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
              {node.children.map((child) => renderNode(child))}
            </div>
          )}
        </div>
      );
    }

    const file = node.file!;
    const isActive = file.id === activeFileId;
    const accent = getFileAccent(file.language);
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
        className="cs-nav-item cs-tree-row"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: '28px',
          padding: '0 6px 0 10px',
          backgroundColor: isActive ? '#18181b' : 'transparent',
          color: isActive ? '#fafafa' : '#a1a1aa',
          fontSize: '13px',
          fontWeight: isActive ? 500 : 400
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
          <span style={{ display: 'inline-flex', flexShrink: 0 }}>
            <FileIcon color={isActive ? accent : '#71717a'} />
          </span>
          {renamingId === file.id ? (
            <input
              autoFocus
              type="text"
              value={renamingValue}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenamingValue(e.target.value)}
              onBlur={submitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitRename();
                if (e.key === 'Escape') setRenamingId(null);
              }}
              className="cs-input"
              style={{ flex: 1, minWidth: 0, padding: '1px 5px', fontSize: '12px', fontFamily: 'monospace' }}
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                startRename(file.id, file.name);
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
                backgroundColor: '#22c55e',
                flexShrink: 0
              }}
            />
          )}
        </div>

        <div className="cs-tree-actions" style={{ display: 'flex', alignItems: 'center', gap: '1px', flexShrink: 0 }}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              startRename(file.id, file.name);
            }}
            title="Rename file"
            className="cs-btn-ghost"
            style={{
              width: '20px',
              height: '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
              color: '#a1a1aa'
            }}
          >
            <RenameIcon />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDeleteItem(file.id);
            }}
            title="Delete file"
            className="cs-btn-ghost cs-btn-danger"
            style={{
              width: '20px',
              height: '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
              color: '#71717a'
            }}
          >
            <TrashIcon />
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside style={{
      width: '244px',
      minWidth: '244px',
      backgroundColor: '#0c0c0e',
      borderRight: '1px solid #222226',
      display: 'flex',
      flexDirection: 'column',
      userSelect: 'none'
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        height: '36px',
        padding: '0 8px 0 14px',
        borderBottom: '1px solid #222226',
        color: '#71717a',
        fontSize: '11px',
        fontWeight: 600,
        letterSpacing: '0.6px'
      }}>
        <span>EXPLORER</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          <button
            onClick={() => startCreate('file')}
            title={selectedFolder ? `New File in ${selectedFolder}` : 'New File'}
            className="cs-btn-ghost"
            style={{ width: '26px', height: '26px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
          >
            <NewFileIcon />
          </button>
          <button
            onClick={() => startCreate('folder')}
            title={selectedFolder ? `New Folder in ${selectedFolder}` : 'New Folder'}
            className="cs-btn-ghost"
            style={{ width: '26px', height: '26px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
          >
            <NewFolderIcon />
          </button>
          <button
            onClick={onToggle}
            title="Collapse Explorer"
            className="cs-btn-ghost"
            style={{ width: '26px', height: '26px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
          >
            <CollapseIcon />
          </button>
        </div>
      </div>

      {creatingType && (
        <div style={{ padding: '10px', borderBottom: '1px solid #222226', backgroundColor: '#111114', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '11px', color: '#71717a', fontFamily: 'monospace' }}>
            {parentFolder ? `${parentFolder}/` : 'root/'}
          </div>
          <input
            autoFocus
            type="text"
            placeholder={creatingType === 'folder' ? 'folder-name' : 'file.js'}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmitCreate();
              if (e.key === 'Escape') {
                setCreatingType(null);
                setParentFolder('');
              }
            }}
            className="cs-input"
            style={{ width: '100%', padding: '6px 8px', fontSize: '12px', fontFamily: 'monospace' }}
          />
          {createError && (
            <div style={{ fontSize: '11px', color: '#f87171' }}>{createError}</div>
          )}
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              onClick={handleSubmitCreate}
              className="cs-btn-primary"
              style={{ flex: 1, padding: '4px 8px', fontSize: '11px' }}
            >
              Create
            </button>
            <button
              onClick={() => {
                setCreatingType(null);
                setParentFolder('');
              }}
              className="cs-btn-secondary"
              style={{ padding: '4px 8px', fontSize: '11px' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div
        onClick={() => setSelectedFolder('')}
        style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', padding: '6px', gap: '1px' }}
      >
        {tree.length === 0 && !creatingType ? (
          <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '12px', color: '#52525b', lineHeight: 1.5 }}>
            No files yet. Use the icons above to create a file or folder.
          </div>
        ) : (
          tree.map((node) => renderNode(node))
        )}
      </div>
    </aside>
  );
};
