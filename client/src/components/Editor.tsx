import React, { useEffect, useMemo, useRef } from 'react';
import CodeMirror, { EditorView, Decoration, StateEffect, StateField } from '@uiw/react-codemirror';
import type { DecorationSet, Extension } from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { oneDark } from '@codemirror/theme-one-dark';

interface EditorProps {
  language: string;
  code: string;
  fontSize?: number;
  tabSize?: number;
  wordWrap?: boolean;
  lineNumbers?: boolean;
  theme?: 'obsidian' | 'midnight' | 'contrast';
  readOnly?: boolean;
  highlightLine?: number | null;
  jumpRequest?: { line: number; nonce: number } | null;
  onCodeChange: (newCode: string) => void;
  onCursorChange?: (pos: { line: number; col: number }) => void;
}

const setSpeakerLineEffect = StateEffect.define<number | null>();

const speakerLineField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setSpeakerLineEffect)) {
        const lineNum = effect.value;
        if (!lineNum || lineNum < 1 || lineNum > tr.state.doc.lines) {
          return Decoration.none;
        }
        const line = tr.state.doc.line(lineNum);
        return Decoration.set([
          Decoration.line({ class: 'cs-speaker-line' }).range(line.from)
        ]);
      }
    }
    return decorations.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f)
});

export const Editor: React.FC<EditorProps> = ({
  language,
  code,
  fontSize = 14,
  tabSize = 2,
  wordWrap = false,
  lineNumbers = true,
  theme = 'obsidian',
  readOnly = false,
  highlightLine = null,
  jumpRequest = null,
  onCodeChange,
  onCursorChange
}) => {
  const viewRef = useRef<EditorView | null>(null);

  const extensions = useMemo(() => {
    const exts: Extension[] = [speakerLineField];
    const themeBg = theme === 'midnight' ? '#0D1117' : theme === 'contrast' ? '#07090C' : '#0B0D10';
    const activeBg = theme === 'midnight' ? '#161B22' : theme === 'contrast' ? '#141923' : '#1A1F2A';
    exts.push(EditorView.theme({
      '&': { backgroundColor: themeBg },
      '.cm-gutters': { backgroundColor: themeBg },
      '.cm-activeLine': { backgroundColor: activeBg },
      '.cm-activeLineGutter': { backgroundColor: activeBg }
    }));
    switch (language) {
      case 'python':
        exts.push(python());
        break;
      case 'html':
        exts.push(html());
        break;
      case 'css':
        exts.push(css());
        break;
      case 'json':
        exts.push(json());
        break;
      case 'javascript':
      case 'javascriptreact':
        exts.push(javascript({ jsx: true }));
        break;
      case 'typescript':
      case 'typescriptreact':
        exts.push(javascript({ jsx: language === 'typescriptreact', typescript: true }));
        break;
      default:
        break;
    }

    if (wordWrap) {
      exts.push(EditorView.lineWrapping);
    }

    return exts;
  }, [language, wordWrap, theme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: setSpeakerLineEffect.of(highlightLine ?? null)
    });
  }, [highlightLine, code]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpRequest) return;
    const clampedLine = Math.max(1, Math.min(jumpRequest.line, view.state.doc.lines));
    const lineInfo = view.state.doc.line(clampedLine);
    view.dispatch({
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' })
    });
  }, [jumpRequest]);

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      flex: 1,
      overflow: 'hidden',
      backgroundColor: 'var(--bg)'
    }}>
      <div style={{ flex: 1, overflow: 'hidden' }}>
        <CodeMirror
          value={code}
          height="100%"
          readOnly={readOnly}
          style={{ height: '100%', fontSize: `${fontSize}px` }}
          theme={oneDark}
          basicSetup={{ lineNumbers, tabSize }}
          extensions={extensions}
          onCreateEditor={(view) => {
            viewRef.current = view;
          }}
          onChange={(val) => {
            if (!readOnly) onCodeChange(val);
          }}
          onUpdate={(vu) => {
            if (vu.selectionSet || vu.docChanged) {
              const pos = vu.state.selection.main.head;
              const line = vu.state.doc.lineAt(pos);
              onCursorChange?.({ line: line.number, col: pos - line.from + 1 });
            }
          }}
        />
      </div>
    </div>
  );
};
