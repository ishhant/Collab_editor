import React from 'react';
import CodeMirror, { EditorView } from '@uiw/react-codemirror';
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
  wordWrap?: boolean;
  lineNumbers?: boolean;
  onCodeChange: (newCode: string) => void;
  onCursorChange?: (pos: { line: number; col: number }) => void;
}

export const Editor: React.FC<EditorProps> = ({
  language,
  code,
  fontSize = 14,
  wordWrap = false,
  lineNumbers = true,
  onCodeChange,
  onCursorChange
}) => {
  const getExtensions = () => {
    const exts = [];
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
  };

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
          style={{ height: '100%', fontSize: `${fontSize}px` }}
          theme={oneDark}
          basicSetup={{ lineNumbers }}
          extensions={getExtensions()}
          onChange={(val) => onCodeChange(val)}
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
