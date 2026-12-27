import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BrandMark, MicIcon, FileIcon, ChevronDownIcon } from './Icons';

type FileKey = 'collab.ts' | 'voice.ts' | 'github.ts';

interface CodeToken {
  text: string;
  kind?: 'kw' | 'fn' | 'str' | 'type' | 'comment';
}

interface CodeRow {
  line: number;
  tokens: CodeToken[];
}

const FILE_LINES: Record<FileKey, CodeRow[]> = {
  'collab.ts': [
    { line: 1, tokens: [{ text: 'import', kind: 'kw' }, { text: ' { joinRoom } ' }, { text: 'from', kind: 'kw' }, { text: " './socket'", kind: 'str' }, { text: ';' }] },
    { line: 2, tokens: [] },
    { line: 3, tokens: [{ text: 'export function', kind: 'kw' }, { text: ' ' }, { text: 'startPairSession', kind: 'fn' }, { text: '(roomId: ' }, { text: 'string', kind: 'type' }, { text: ') {' }] },
    { line: 4, tokens: [{ text: '  ' }, { text: 'const', kind: 'kw' }, { text: ' room = ' }, { text: 'joinRoom', kind: 'fn' }, { text: '(roomId);' }] },
    { line: 5, tokens: [{ text: '  room.' }, { text: 'syncCursors', kind: 'fn' }, { text: '({ fadeMs: 2000 });' }] },
    { line: 6, tokens: [{ text: '  room.' }, { text: 'enableVoice', kind: 'fn' }, { text: "('ptt', { hotkey: 'Space' });" }] },
    { line: 7, tokens: [{ text: '  ' }, { text: 'return', kind: 'kw' }, { text: ' { room, status: ' }, { text: "'synced'", kind: 'str' }, { text: ' };' }] },
    { line: 8, tokens: [{ text: '}' }] }
  ],
  'voice.ts': [
    { line: 1, tokens: [{ text: 'export const', kind: 'kw' }, { text: ' voiceConfig = {' }] },
    { line: 2, tokens: [{ text: '  mode: ' }, { text: "'push-to-talk'", kind: 'str' }, { text: ',' }] },
    { line: 3, tokens: [{ text: '  shortcut: ' }, { text: "'Alt+Space'", kind: 'str' }, { text: ',' }] },
    { line: 4, tokens: [{ text: '  followSpeaker: ' }, { text: 'true', kind: 'kw' }, { text: ',' }] },
    { line: 5, tokens: [{ text: '  startMuted: ' }, { text: 'true', kind: 'kw' }] },
    { line: 6, tokens: [{ text: '};' }] },
    { line: 7, tokens: [] },
    { line: 8, tokens: [{ text: '// Speakers jump listeners to active line', kind: 'comment' }] }
  ],
  'github.ts': [
    { line: 1, tokens: [{ text: 'export async function', kind: 'kw' }, { text: ' ' }, { text: 'commitBranch', kind: 'fn' }, { text: '(repo: ' }, { text: 'string', kind: 'type' }, { text: ') {' }] },
    { line: 2, tokens: [{ text: '  ' }, { text: 'const', kind: 'kw' }, { text: ' diff = ' }, { text: 'await', kind: 'kw' }, { text: ' ' }, { text: 'getChangedFiles', kind: 'fn' }, { text: '(repo);' }] },
    { line: 3, tokens: [{ text: '  ' }, { text: 'return', kind: 'kw' }, { text: ' ' }, { text: 'pushCommit', kind: 'fn' }, { text: '(repo, {' }] },
    { line: 4, tokens: [{ text: '    branch: ' }, { text: "'feat/live-review'", kind: 'str' }, { text: ',' }] },
    { line: 5, tokens: [{ text: '    files: diff.length' }] },
    { line: 6, tokens: [{ text: '  });' }] },
    { line: 7, tokens: [{ text: '}' }] }
  ]
};

const tokenStyle = (kind?: CodeToken['kind']) => {
  switch (kind) {
    case 'kw': return { color: 'var(--lp-code-kw)' };
    case 'fn': return { color: 'var(--lp-code-fn)' };
    case 'str': return { color: 'var(--lp-code-str)' };
    case 'type': return { color: 'var(--lp-code-type)' };
    case 'comment': return { color: 'var(--lp-code-comment)', fontStyle: 'italic' as const };
    default: return undefined;
  }
};

export const LandingEditorVisual = () => {
  const prefersReduced = useReducedMotion();
  const [activeFile, setActiveFile] = useState<FileKey>('collab.ts');
  const [pttLive, setPttLive] = useState(true);
  const [followOn, setFollowOn] = useState(true);
  const [cursorStep, setCursorStep] = useState(0);

  useEffect(() => {
    if (prefersReduced) return;
    const id = window.setInterval(() => {
      setCursorStep((prev) => (prev + 1) % 3);
    }, 2400);
    return () => window.clearInterval(id);
  }, [prefersReduced]);

  const lines = FILE_LINES[activeFile];
  const ishantLine = activeFile === 'collab.ts' ? [5, 5, 6][cursorStep] : 3;
  const riyaLine = activeFile === 'collab.ts' ? 7 : 4;
  const ishantCol = activeFile === 'collab.ts' ? [26, 32, 22][cursorStep] : 18;

  return (
    <div className="lp-editor-frame" role="region" aria-label="Interactive preview of the CoSync editor">
      <div className="lp-editor-topbar">
        <div className="lp-editor-room">
          <BrandMark size={22} />
          <span className="lp-editor-room-name">interview-api</span>
          <ChevronDownIcon size={13} color="var(--lp-muted)" />
        </div>

        <div className="lp-editor-controls">
          <button
            type="button"
            onClick={() => setPttLive((v) => !v)}
            className="lp-voice-pill"
            data-live={pttLive ? 'true' : 'false'}
            aria-pressed={pttLive}
            title="Toggle simulated push-to-talk state"
          >
            <MicIcon size={12} muted={!pttLive} />
            <span>{pttLive ? 'PTT' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={() => setFollowOn((v) => !v)}
            className="lp-voice-pill"
            aria-pressed={followOn}
            style={followOn ? { backgroundColor: 'var(--lp-accent-wash)', color: 'var(--lp-accent)', borderColor: 'var(--lp-accent)' } : undefined}
          >
            <span>Follow</span>
          </button>

          <div className="lp-avatar-stack" aria-label="2 active collaborators">
            <span className="lp-avatar-dot" style={{ backgroundColor: 'var(--lp-cursor-ishant)' }} title="Ishant">I</span>
            <span className="lp-avatar-dot" style={{ backgroundColor: 'var(--lp-cursor-riya)' }} title="Riya">R</span>
          </div>

          <span className="lp-share-btn" aria-hidden="true">Share</span>
        </div>
      </div>

      <div className="lp-editor-body">
        <aside className="lp-editor-sidebar" aria-label="Workspace files">
          <div className="lp-tree-heading">src</div>
          {(['collab.ts', 'voice.ts', 'github.ts'] as FileKey[]).map((file) => (
            <button
              key={file}
              type="button"
              onClick={() => setActiveFile(file)}
              className="lp-tree-btn"
              data-active={activeFile === file ? 'true' : 'false'}
            >
              <FileIcon size={13} color={activeFile === file ? 'var(--lp-accent)' : 'var(--lp-muted)'} />
              <span>{file}</span>
            </button>
          ))}
        </aside>

        <div className="lp-editor-main">
          <div className="lp-editor-tabs" role="tablist" aria-label="Open files">
            {(['collab.ts', 'voice.ts', 'github.ts'] as FileKey[]).map((file) => (
              <button
                key={file}
                type="button"
                role="tab"
                aria-selected={activeFile === file}
                onClick={() => setActiveFile(file)}
                className="lp-editor-tab"
                data-active={activeFile === file ? 'true' : 'false'}
              >
                {file}
              </button>
            ))}
          </div>

          <div className="lp-editor-breadcrumb">
            <span>src</span>
            <span>/</span>
            <span style={{ color: 'var(--lp-ink)', fontWeight: 500 }}>{activeFile}</span>
          </div>

          <div className="lp-code-canvas">
            {lines.map((row) => {
              const hasIshant = row.line === ishantLine;
              const hasRiya = row.line === riyaLine;
              const isSpeakerLine = pttLive && followOn && hasRiya;

              return (
                <div
                  key={row.line}
                  className="lp-code-line"
                  data-speaker={isSpeakerLine ? 'true' : 'false'}
                  style={hasIshant ? { backgroundColor: 'var(--lp-cursor-ishant-wash)' } : undefined}
                >
                  <span className="lp-code-ln">{row.line}</span>
                  <div className="lp-code-content">
                    {row.tokens.map((tok, i) => (
                      <span key={i} style={tokenStyle(tok.kind)}>
                        {tok.text}
                      </span>
                    ))}
                    {hasIshant && (
                      <motion.span
                        layout={!prefersReduced}
                        initial={prefersReduced ? false : { opacity: 0.7 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.25 }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', marginLeft: '6px' }}
                      >
                        <span className="lp-caret" style={{ backgroundColor: 'var(--lp-cursor-ishant)' }} />
                        <span className="lp-presence-tag" style={{ backgroundColor: 'var(--lp-cursor-ishant)' }}>
                          Ishant
                        </span>
                      </motion.span>
                    )}
                    {hasRiya && (
                      <motion.span
                        layout={!prefersReduced}
                        initial={prefersReduced ? false : { opacity: 0.7 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.25 }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', marginLeft: '6px' }}
                      >
                        <span className="lp-caret" style={{ backgroundColor: 'var(--lp-cursor-riya)' }} />
                        <span className="lp-presence-tag" style={{ backgroundColor: 'var(--lp-cursor-riya)' }}>
                          {pttLive ? 'Riya (speaking)' : 'Riya'}
                        </span>
                      </motion.span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="lp-editor-statusbar">
        <div className="lp-status-left">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span className="lp-status-indicator" />
            <span>Synced</span>
          </span>
          <span style={{ fontFamily: 'var(--lp-font-mono)', color: 'var(--lp-muted)' }}>main</span>
          <span style={{ color: pttLive ? 'var(--lp-success-ink)' : 'var(--lp-muted)', fontWeight: 500 }}>
            {pttLive ? 'Riya speaking' : '2 online'}
          </span>
        </div>
        <div className="lp-status-right">
          <span>Ln {ishantLine}, Col {ishantCol}</span>
          <span>TypeScript</span>
        </div>
      </div>
    </div>
  );
};
