import { useState, useEffect, useMemo } from 'react';
import { PlayIcon, CloseIcon, TerminalIcon } from './Icons';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

interface RunnerFileItem {
  id: string;
  name: string;
  type?: 'file' | 'folder';
  language: string;
  content: string;
}

interface CodeRunnerPanelProps {
  roomId: string;
  token: string;
  files: RunnerFileItem[];
  activeFile: RunnerFileItem | null;
  onClose: () => void;
}

interface ConsoleEntry {
  id: string;
  level: 'log' | 'warn' | 'error' | 'info';
  text: string;
}

const SUPPORTED_CLOUD_LANGS = [
  { id: 'javascript', label: 'JavaScript (Node)' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'cpp', label: 'C++' },
  { id: 'c', label: 'C' },
  { id: 'java', label: 'Java' },
  { id: 'go', label: 'Go' },
  { id: 'rust', label: 'Rust' }
];

const inferLanguageFromFile = (file: RunnerFileItem | null): string => {
  if (!file) return 'javascript';
  const name = file.name.toLowerCase();
  if (name.endsWith('.py')) return 'python';
  if (name.endsWith('.cpp') || name.endsWith('.cc') || name.endsWith('.cxx')) return 'cpp';
  if (name.endsWith('.c')) return 'c';
  if (name.endsWith('.java')) return 'java';
  if (name.endsWith('.ts') || name.endsWith('.tsx')) return 'typescript';
  if (name.endsWith('.go')) return 'go';
  if (name.endsWith('.rs')) return 'rust';
  if (name.endsWith('.html') || name.endsWith('.htm') || name.endsWith('.css')) return 'web';
  return 'javascript';
};

export const CodeRunnerPanel = ({
  roomId,
  token,
  files,
  activeFile,
  onClose
}: CodeRunnerPanelProps) => {
  const inferred = inferLanguageFromFile(activeFile);
  const [modeSelection, setModeSelection] = useState<{ fileId: string; mode: 'browser' | 'cloud' } | null>(null);
  const [langSelection, setLangSelection] = useState<{ fileId: string; lang: string } | null>(null);
  const activeFileId = activeFile?.id || '';

  const runnerMode: 'browser' | 'cloud' = modeSelection && modeSelection.fileId === activeFileId
    ? modeSelection.mode
    : (inferred === 'web' || inferred === 'javascript' ? 'browser' : 'cloud');
  const cloudLang: string = langSelection && langSelection.fileId === activeFileId
    ? langSelection.lang
    : (inferred === 'web' ? 'javascript' : inferred);

  const [stdin, setStdin] = useState('');
  const [showStdin, setShowStdin] = useState(false);

  const [browserSrcDoc, setBrowserSrcDoc] = useState('');
  const [browserRunKey, setBrowserRunKey] = useState(0);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);

  const [isRunning, setIsRunning] = useState(false);
  const [cloudOutput, setCloudOutput] = useState<{
    stdout: string;
    stderr: string;
    exitCode: number | null;
    compiler: string;
    durationMs: number | null;
    error: string;
  }>({ stdout: '', stderr: '', exitCode: null, compiler: '', durationMs: null, error: '' });

  const hasWebProject = useMemo(
    () => files.some((f) => f.type !== 'folder' && /\.(html|htm)$/i.test(f.name)),
    [files]
  );

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const payload = event.data;
      if (!payload || payload.source !== 'cosync-runner' || payload.runKey !== browserRunKey) return;
      const level = (['log', 'warn', 'error', 'info'].includes(payload.level) ? payload.level : 'log') as ConsoleEntry['level'];
      setConsoleLogs((prev) => [
        ...prev.slice(-149),
        {
          id: `${Date.now()}_${Math.random()}`,
          level,
          text: String(payload.text ?? '')
        }
      ]);
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [browserRunKey]);

  const runInBrowser = () => {
    const nextKey = Date.now();
    setBrowserRunKey(nextKey);
    setConsoleLogs([]);

    const htmlFile = files.find((f) => f.type !== 'folder' && /\.html?$/i.test(f.name));
    const cssFiles = files.filter((f) => f.type !== 'folder' && /\.css$/i.test(f.name));
    const activeIsJs = activeFile && /\.(js|mjs|jsx)$/i.test(activeFile.name);
    const jsFiles = activeIsJs && !hasWebProject
      ? [activeFile]
      : files.filter((f) => f.type !== 'folder' && /\.(js|mjs)$/i.test(f.name));

    const combinedCss = cssFiles.map((f) => f.content).join('\n');
    const combinedJs = jsFiles
      .map((f) => f.content.replace(/<\/script>/gi, '<\\/script>'))
      .join('\n;\n');

    const bridgeScript = `<script>
(function() {
  var RUN_KEY = ${nextKey};
  function formatArg(val) {
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    if (typeof val === 'string') return val;
    if (val instanceof Error) return val.stack || val.message;
    try { return JSON.stringify(val, null, 2); } catch (e) { return String(val); }
  }
  ['log', 'warn', 'error', 'info'].forEach(function(level) {
    var orig = console[level];
    console[level] = function() {
      var msg = Array.prototype.slice.call(arguments).map(formatArg).join(' ');
      window.parent.postMessage({ source: 'cosync-runner', runKey: RUN_KEY, level: level, text: msg }, '*');
      if (orig) orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function(ev) {
    window.parent.postMessage({ source: 'cosync-runner', runKey: RUN_KEY, level: 'error', text: ev.message + (ev.lineno ? ' (line ' + ev.lineno + ')' : '') }, '*');
  });
  window.addEventListener('unhandledrejection', function(ev) {
    window.parent.postMessage({ source: 'cosync-runner', runKey: RUN_KEY, level: 'error', text: 'Unhandled promise rejection: ' + formatArg(ev.reason) }, '*');
  });
})();
</script>`;

    const bodyHtml = htmlFile
      ? htmlFile.content.replace(/<script\b[^>]*src=["'][^"']*["'][^>]*>\s*<\/script>/gi, '').replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '')
      : '<div style="font-family:system-ui,sans-serif;color:#94a3b8;font-size:12px;padding:10px 12px;">Running JavaScript in browser sandbox — output appears in Console below.</div>';

    const doc = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
${combinedCss}
</style>
${bridgeScript}
</head>
<body>
${bodyHtml}
<script>
try {
${combinedJs}
} catch (err) {
  console.error(err && err.stack ? err.stack : String(err));
}
</script>
</body>
</html>`;

    setBrowserSrcDoc(doc);
  };

  const runInCloud = async () => {
    if (!activeFile) return;
    setIsRunning(true);
    setCloudOutput({ stdout: '', stderr: '', exitCode: null, compiler: '', durationMs: null, error: '' });
    try {
      const res = await fetch(`${API_URL}/api/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          roomId,
          language: cloudLang,
          code: activeFile.content,
          stdin
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Execution failed');
      }
      setCloudOutput({
        stdout: data.stdout || '',
        stderr: data.stderr || '',
        exitCode: typeof data.exitCode === 'number' ? data.exitCode : 0,
        compiler: data.compiler || cloudLang,
        durationMs: typeof data.durationMs === 'number' ? data.durationMs : null,
        error: ''
      });
    } catch (err) {
      setCloudOutput({
        stdout: '',
        stderr: '',
        exitCode: null,
        compiler: '',
        durationMs: null,
        error: err instanceof Error ? err.message : 'Execution failed'
      });
    } finally {
      setIsRunning(false);
    }
  };

  const handleRun = () => {
    if (runnerMode === 'browser') {
      runInBrowser();
    } else {
      runInCloud();
    }
  };

  return (
    <div style={{
      height: '250px',
      minHeight: '190px',
      borderTop: '1px solid var(--border)',
      backgroundColor: 'var(--surface)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden'
    }}>
      <div style={{
        height: '38px',
        padding: '0 12px',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        flexShrink: 0
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 600 }}>
            <TerminalIcon size={13} />
            Output & Runner
          </span>
          <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: '6px', overflow: 'hidden' }}>
            <button
              type="button"
              onClick={() => setModeSelection({ fileId: activeFileId, mode: 'browser' })}
              style={{
                height: '24px',
                padding: '0 8px',
                border: 'none',
                backgroundColor: runnerMode === 'browser' ? 'var(--accent)' : 'transparent',
                color: runnerMode === 'browser' ? '#fff' : 'var(--text-secondary)',
                fontSize: '11.5px',
                fontWeight: 500,
                cursor: 'pointer'
              }}
            >
              Browser Web/JS
            </button>
            <button
              type="button"
              onClick={() => setModeSelection({ fileId: activeFileId, mode: 'cloud' })}
              style={{
                height: '24px',
                padding: '0 8px',
                border: 'none',
                backgroundColor: runnerMode === 'cloud' ? 'var(--accent)' : 'transparent',
                color: runnerMode === 'cloud' ? '#fff' : 'var(--text-secondary)',
                fontSize: '11.5px',
                fontWeight: 500,
                cursor: 'pointer'
              }}
            >
              Multi-Language
            </button>
          </div>
          {runnerMode === 'cloud' && (
            <>
              <select
                value={cloudLang}
                onChange={(e) => setLangSelection({ fileId: activeFileId, lang: e.target.value })}
                className="cs-input"
                style={{ height: '24px', padding: '0 6px', fontSize: '11.5px', width: 'auto' }}
              >
                {SUPPORTED_CLOUD_LANGS.map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowStdin((prev) => !prev)}
                className="cs-btn-ghost"
                style={{ height: '24px', padding: '0 8px', fontSize: '11.5px' }}
              >
                {showStdin ? 'Hide stdin' : 'stdin'}
              </button>
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => {
              setConsoleLogs([]);
              setBrowserSrcDoc('');
              setCloudOutput({ stdout: '', stderr: '', exitCode: null, compiler: '', durationMs: null, error: '' });
            }}
            className="cs-btn-ghost"
            style={{ height: '26px', padding: '0 8px', fontSize: '11.5px' }}
          >
            Clear
          </button>
          <button
            type="button"
            onClick={handleRun}
            disabled={isRunning || (!activeFile && !hasWebProject)}
            className="cs-btn-primary"
            style={{ height: '26px', padding: '0 10px', fontSize: '12px' }}
          >
            <PlayIcon size={12} />
            <span>{isRunning ? 'Running...' : 'Run'}</span>
          </button>
          <button type="button" onClick={onClose} className="cs-btn-ghost" aria-label="Close runner" style={{ height: '26px', padding: '0 6px' }}>
            <CloseIcon size={14} />
          </button>
        </div>
      </div>

      {runnerMode === 'browser' ? (
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: hasWebProject ? '1fr 1fr' : '1fr', overflow: 'hidden', backgroundColor: 'var(--bg)' }}>
          {hasWebProject && (
            <div style={{ borderRight: '1px solid var(--border)', backgroundColor: '#ffffff', overflow: 'hidden' }}>
              {browserSrcDoc ? (
                <iframe
                  key={browserRunKey}
                  title="Browser preview"
                  sandbox="allow-scripts"
                  srcDoc={browserSrcDoc}
                  style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
                />
              ) : (
                <div style={{ padding: '14px', fontSize: '12.5px', color: '#52525b' }}>
                  Click Run to render HTML/CSS/JS preview.
                </div>
              )}
            </div>
          )}
          <div style={{ overflowY: 'auto', padding: '10px 12px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {!hasWebProject && browserSrcDoc && (
              <iframe
                key={browserRunKey}
                title="JS Sandbox"
                sandbox="allow-scripts"
                srcDoc={browserSrcDoc}
                style={{ display: 'none' }}
              />
            )}
            {consoleLogs.length === 0 ? (
              <span style={{ color: 'var(--text-secondary)' }}>
                {browserSrcDoc ? 'No console output.' : 'Click Run to execute JavaScript in browser sandbox.'}
              </span>
            ) : (
              consoleLogs.map((entry) => (
                <div
                  key={entry.id}
                  style={{
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    color: entry.level === 'error'
                      ? 'var(--danger-text)'
                      : entry.level === 'warn'
                        ? '#f59e0b'
                        : 'var(--text)'
                  }}
                >
                  <span style={{ opacity: 0.55, marginRight: '6px' }}>[{entry.level}]</span>
                  {entry.text}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden', backgroundColor: 'var(--bg)' }}>
          {showStdin && (
            <div style={{ width: '210px', borderRight: '1px solid var(--border)', padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>Standard Input (stdin)</span>
              <textarea
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                placeholder="Input passed to program..."
                className="cs-input"
                style={{ flex: 1, resize: 'none', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px', padding: '8px' }}
              />
            </div>
          )}
          <div style={{ flex: 1, overflowY: 'auto', padding: '10px 14px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {cloudOutput.compiler && (
              <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                <span>Runtime: {cloudOutput.compiler}</span>
                {cloudOutput.durationMs !== null && <span>Time: {cloudOutput.durationMs} ms</span>}
                {cloudOutput.exitCode !== null && (
                  <span style={{ color: cloudOutput.exitCode === 0 ? 'var(--success-dot)' : 'var(--danger-text)' }}>
                    Exit code: {cloudOutput.exitCode}
                  </span>
                )}
              </div>
            )}
            {cloudOutput.error && (
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--danger-text)' }}>{cloudOutput.error}</pre>
            )}
            {cloudOutput.stdout && (
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--text)' }}>{cloudOutput.stdout}</pre>
            )}
            {cloudOutput.stderr && (
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: 'var(--danger-text)' }}>{cloudOutput.stderr}</pre>
            )}
            {!isRunning && !cloudOutput.stdout && !cloudOutput.stderr && !cloudOutput.error && (
              <span style={{ color: 'var(--text-secondary)' }}>
                Click Run to compile and execute {activeFile?.name || cloudLang} via remote sandbox.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
