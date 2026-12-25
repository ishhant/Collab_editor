import React, { useEffect, useMemo, useRef } from 'react';
import CodeMirror, { EditorView, Decoration, StateEffect, StateField } from '@uiw/react-codemirror';
import type { DecorationSet, Extension } from '@uiw/react-codemirror';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { oneDark } from '@codemirror/theme-one-dark';
import { useTheme } from '../context/ThemeContext';

export type EditorThemeId = 'auto' | 'light' | 'obsidian' | 'midnight' | 'contrast';

interface EditorProps {
  language: string;
  code: string;
  fontSize?: number;
  tabSize?: number;
  wordWrap?: boolean;
  lineNumbers?: boolean;
  theme?: EditorThemeId;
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

const lightHighlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.controlKeyword, tags.definitionKeyword, tags.moduleKeyword], color: '#CF222E' },
  { tag: [tags.string, tags.attributeValue, tags.character, tags.regexp, tags.escape], color: '#0A3069' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], color: '#6E7781', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.className, tags.typeName, tags.labelName], color: '#953800' },
  { tag: [tags.number, tags.integer, tags.float, tags.bool, tags.null, tags.atom, tags.propertyName, tags.attributeName], color: '#0550AE' },
  { tag: [tags.tagName], color: '#116329' },
  { tag: [tags.variableName, tags.name, tags.operator, tags.punctuation, tags.bracket], color: '#1F2328' }
]);

export const Editor: React.FC<EditorProps> = ({
  language,
  code,
  fontSize = 14,
  tabSize = 2,
  wordWrap = false,
  lineNumbers = true,
  theme = 'auto',
  readOnly = false,
  highlightLine = null,
  jumpRequest = null,
  onCodeChange,
  onCursorChange
}) => {
  const { resolvedTheme } = useTheme();
  const viewRef = useRef<EditorView | null>(null);
  const effectiveTheme = theme === 'auto' ? (resolvedTheme === 'dark' ? 'obsidian' : 'light') : theme;
  const isDark = effectiveTheme !== 'light';

  const extensions = useMemo(() => {
    const exts: Extension[] = [speakerLineField];

    if (effectiveTheme === 'light') {
      exts.push(syntaxHighlighting(lightHighlightStyle));
      exts.push(EditorView.theme({
        '&': { backgroundColor: '#FFFFFF', color: '#1F2328' },
        '.cm-content': { caretColor: '#171717' },
        '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#171717' },
        '.cm-gutters': { backgroundColor: '#FAFAFA', color: '#737373', borderRight: '1px solid #E5E5E5' },
        '.cm-activeLine': { backgroundColor: '#F5F5F4' },
        '.cm-activeLineGutter': { backgroundColor: '#EDEDED', color: '#171717' },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: '#DBEAFE' },
        '&.cm-focused .cm-matchingBracket, &.cm-focused .cm-nonmatchingBracket': { backgroundColor: '#EFF6FF', outline: '1px solid #93C5FD', color: '#171717' },
        '.cm-panels': { backgroundColor: '#F5F5F4', color: '#171717', borderTop: '1px solid #E5E5E5', borderBottom: '1px solid #E5E5E5' },
        '.cm-searchMatch': { backgroundColor: '#FEF08A', outline: '1px solid #CA8A04' },
        '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: '#FDE047' },
        '.cm-textfield': { backgroundColor: '#FFFFFF', color: '#171717', border: '1px solid #E5E5E5', borderRadius: '4px' },
        '.cm-button': { backgroundImage: 'none', backgroundColor: '#FFFFFF', color: '#171717', border: '1px solid #E5E5E5', borderRadius: '4px' }
      }, { dark: false }));
    } else {
      const themeBg = effectiveTheme === 'midnight' ? '#0D1117' : effectiveTheme === 'contrast' ? '#050506' : '#0A0A0B';
      const activeBg = effectiveTheme === 'midnight' ? '#161B22' : effectiveTheme === 'contrast' ? '#141418' : '#1A1A1E';
      const gutterBorder = effectiveTheme === 'midnight' ? '#242A36' : '#242428';
      exts.push(EditorView.theme({
        '&': { backgroundColor: `${themeBg} !important` },
        '.cm-gutters': { backgroundColor: `${themeBg} !important`, borderRight: `1px solid ${gutterBorder}`, color: '#71717A' },
        '.cm-activeLine': { backgroundColor: `${activeBg} !important` },
        '.cm-activeLineGutter': { backgroundColor: `${activeBg} !important`, color: '#EDEDEF' },
        '.cs-speaker-line': { backgroundColor: 'rgba(22, 163, 74, 0.2) !important', boxShadow: 'inset 2px 0 0 #22C55E' }
      }, { dark: true }));
    }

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
  }, [language, wordWrap, effectiveTheme]);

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

  const resolvedBg = effectiveTheme === 'light'
    ? '#FFFFFF'
    : effectiveTheme === 'midnight'
      ? '#0D1117'
      : effectiveTheme === 'contrast'
        ? '#050506'
        : '#0A0A0B';

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      flex: 1,
      overflow: 'hidden',
      backgroundColor: resolvedBg
    }}>
      <div style={{ flex: 1, overflow: 'hidden' }}>
        <CodeMirror
          value={code}
          height="100%"
          readOnly={readOnly}
          style={{ height: '100%', fontSize: `${fontSize}px` }}
          theme={isDark ? oneDark : 'none'}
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
