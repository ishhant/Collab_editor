export interface LocalFileHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable?: () => Promise<{
    write: (data: string) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

export interface LocalDirectoryHandle {
  kind: 'directory';
  name: string;
  entries: () => AsyncIterableIterator<[string, LocalFileHandle | LocalDirectoryHandle]>;
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<LocalDirectoryHandle>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<LocalFileHandle>;
  removeEntry: (name: string, options?: { recursive?: boolean }) => Promise<void>;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

export interface LocalScanEntry {
  name: string;
  type: 'file' | 'folder';
  content: string;
  lastModified: number;
  size: number;
}

export interface LocalBridgeCacheEntry {
  type: 'file' | 'folder';
  lastModified: number;
  size: number;
  content: string;
}

export interface LocalScanResult {
  entries: LocalScanEntry[];
  nextCache: Map<string, LocalBridgeCacheEntry>;
  skippedCount: number;
  totalBytes: number;
}

export interface PendingRoomBridgePayload {
  handle: LocalDirectoryHandle;
  twoWay: boolean;
  cache: Map<string, LocalBridgeCacheEntry>;
  syncedCount: number;
  skippedCount: number;
}

const pendingRoomBridgeMap = new Map<string, PendingRoomBridgePayload>();

export const setPendingRoomBridge = (roomId: string, payload: PendingRoomBridgePayload) => {
  pendingRoomBridgeMap.set(roomId, payload);
};

export const consumePendingRoomBridge = (roomId: string): PendingRoomBridgePayload | null => {
  const payload = pendingRoomBridgeMap.get(roomId) || null;
  if (payload) {
    pendingRoomBridgeMap.delete(roomId);
  }
  return payload;
};

const IGNORED_SEGMENTS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'out',
  'coverage', '.venv', 'venv', '__pycache__', '.vscode', '.idea',
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'
]);

const BINARY_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svg', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx',
  'zip', 'tar', 'gz', 'rar', '7z', 'exe', 'dll', 'so', 'dylib', 'wasm', 'pyc', 'pyo', 'class', 'jar',
  'sqlite', 'sqlite3', 'db', 'bin', 'dat',
  'woff', 'woff2', 'ttf', 'eot', 'otf', 'mp4', 'mp3', 'wav', 'avi', 'mov'
]);

const MAX_BRIDGE_SINGLE_FILE_BYTES = 2 * 1024 * 1024;
const MAX_BRIDGE_FILES = 600;

export const isLocalBridgeSupported = (): boolean => {
  if (typeof window === 'undefined') return false;
  const w = window as Window & { showDirectoryPicker?: unknown };
  return typeof w.showDirectoryPicker === 'function';
};

export const pickLocalDirectory = async (mode: 'read' | 'readwrite' = 'read'): Promise<LocalDirectoryHandle> => {
  const w = window as Window & {
    showDirectoryPicker?: (options?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<LocalDirectoryHandle>;
  };
  if (typeof w.showDirectoryPicker !== 'function') {
    throw new Error('Local Folder Bridge requires a Chromium browser (Chrome, Edge, or Brave).');
  }
  return w.showDirectoryPicker({ id: 'cosync-local-bridge', mode });
};

export const ensureDirectoryPermission = async (
  handle: LocalDirectoryHandle,
  mode: 'read' | 'readwrite'
): Promise<boolean> => {
  if (typeof handle.queryPermission === 'function') {
    const current = await handle.queryPermission({ mode });
    if (current === 'granted') return true;
  }
  if (typeof handle.requestPermission === 'function') {
    const requested = await handle.requestPermission({ mode });
    return requested === 'granted';
  }
  return mode === 'read';
};

const shouldIgnoreName = (name: string): boolean => {
  if (!name || IGNORED_SEGMENTS.has(name)) return true;
  return false;
};

const isBinaryFileName = (name: string): boolean => {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return BINARY_EXTS.has(ext);
};

export const scanLocalDirectory = async (
  rootHandle: LocalDirectoryHandle,
  prevCache: Map<string, LocalBridgeCacheEntry>
): Promise<LocalScanResult> => {
  const entries: LocalScanEntry[] = [];
  const nextCache = new Map<string, LocalBridgeCacheEntry>();
  let skippedCount = 0;
  let totalBytes = 0;
  let fileCount = 0;

  const walk = async (dirHandle: LocalDirectoryHandle, prefix: string) => {
    const children: Array<[string, LocalFileHandle | LocalDirectoryHandle]> = [];
    for await (const pair of dirHandle.entries()) {
      children.push(pair);
    }
    children.sort((a, b) => a[0].localeCompare(b[0]));

    for (const [entryName, handle] of children) {
      if (shouldIgnoreName(entryName)) {
        skippedCount += 1;
        continue;
      }
      const relativePath = prefix ? `${prefix}/${entryName}` : entryName;

      if (handle.kind === 'directory') {
        entries.push({
          name: relativePath,
          type: 'folder',
          content: '',
          lastModified: 0,
          size: 0
        });
        nextCache.set(`folder:${relativePath}`, {
          type: 'folder',
          lastModified: 0,
          size: 0,
          content: ''
        });
        await walk(handle, relativePath);
      } else {
        if (isBinaryFileName(entryName)) {
          skippedCount += 1;
          continue;
        }
        if (fileCount >= MAX_BRIDGE_FILES) {
          skippedCount += 1;
          continue;
        }
        const file = await handle.getFile();
        if (file.size > MAX_BRIDGE_SINGLE_FILE_BYTES) {
          skippedCount += 1;
          continue;
        }

        fileCount += 1;
        const cacheKey = `file:${relativePath}`;
        const cached = prevCache.get(cacheKey);
        let content: string;
        if (cached && cached.lastModified === file.lastModified && cached.size === file.size) {
          content = cached.content;
        } else {
          content = await file.text();
        }
        totalBytes += file.size;

        entries.push({
          name: relativePath,
          type: 'file',
          content,
          lastModified: file.lastModified,
          size: file.size
        });
        nextCache.set(cacheKey, {
          type: 'file',
          lastModified: file.lastModified,
          size: file.size,
          content
        });
      }
    }
  };

  await walk(rootHandle, '');

  return {
    entries,
    nextCache,
    skippedCount,
    totalBytes
  };
};

export const writeLocalFile = async (
  rootHandle: LocalDirectoryHandle,
  relativePath: string,
  content: string
): Promise<{ lastModified: number; size: number }> => {
  const segments = relativePath.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new Error('Invalid local file path');
  }
  let dir = rootHandle;
  for (let i = 0; i < segments.length - 1; i += 1) {
    dir = await dir.getDirectoryHandle(segments[i], { create: true });
  }
  const fileName = segments[segments.length - 1];
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  if (typeof fileHandle.createWritable !== 'function') {
    throw new Error('Browser does not support writing back to local files');
  }
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
  const updated = await fileHandle.getFile();
  return { lastModified: updated.lastModified, size: updated.size };
};

export const ensureLocalFolder = async (
  rootHandle: LocalDirectoryHandle,
  folderPath: string
): Promise<void> => {
  const segments = folderPath.split('/').filter(Boolean);
  let dir = rootHandle;
  for (const seg of segments) {
    dir = await dir.getDirectoryHandle(seg, { create: true });
  }
};

export const deleteLocalPath = async (
  rootHandle: LocalDirectoryHandle,
  relativePath: string
): Promise<void> => {
  const segments = relativePath.split('/').filter(Boolean);
  if (segments.length === 0) return;
  let dir = rootHandle;
  for (let i = 0; i < segments.length - 1; i += 1) {
    dir = await dir.getDirectoryHandle(segments[i], { create: false });
  }
  const leaf = segments[segments.length - 1];
  await dir.removeEntry(leaf, { recursive: true });
};

export const renameLocalPath = async (
  rootHandle: LocalDirectoryHandle,
  oldPath: string,
  newPath: string,
  type: 'file' | 'folder',
  currentFiles: Array<{ name: string; type?: 'file' | 'folder'; content: string }>
): Promise<void> => {
  if (type === 'file') {
    const target = currentFiles.find((f) => f.type !== 'folder' && f.name === oldPath);
    const content = target?.content || '';
    await writeLocalFile(rootHandle, newPath, content);
    await deleteLocalPath(rootHandle, oldPath).catch(() => {});
    return;
  }

  await ensureLocalFolder(rootHandle, newPath);
  const oldPrefix = `${oldPath}/`;
  const descendants = currentFiles.filter((f) => f.name.startsWith(oldPrefix));
  for (const item of descendants) {
    const remapped = `${newPath}/${item.name.slice(oldPrefix.length)}`;
    if (item.type === 'folder') {
      await ensureLocalFolder(rootHandle, remapped);
    } else {
      await writeLocalFile(rootHandle, remapped, item.content || '');
    }
  }
  await deleteLocalPath(rootHandle, oldPath).catch(() => {});
};
