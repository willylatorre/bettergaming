import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Bold, Code2, Heading2, Italic, Link2, List, ListOrdered, Pilcrow, Quote, Redo2, Undo2 } from 'lucide-react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $convertFromMarkdownString, $convertToMarkdownString, TRANSFORMERS } from '@lexical/markdown';
import { HeadingNode, QuoteNode, $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import { ListItemNode, ListNode, INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND, REMOVE_LIST_COMMAND } from '@lexical/list';
import { CodeNode, $createCodeNode } from '@lexical/code-core';
import { AutoLinkNode, LinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link';
import { $createParagraphNode, $getSelection, $isRangeSelection, FORMAT_TEXT_COMMAND, REDO_COMMAND, UNDO_COMMAND } from 'lexical';
import { $setBlocksType } from '@lexical/selection';

const editorTheme = {
  paragraph: 'md-paragraph',
  heading: { h1: 'md-h1', h2: 'md-h2', h3: 'md-h3', h4: 'md-h4', h5: 'md-h5', h6: 'md-h6' },
  quote: 'md-quote',
  list: { ul: 'md-ul', ol: 'md-ol', listitem: 'md-listitem', nested: { listitem: 'md-nested-listitem' } },
  link: 'md-link',
  code: 'md-code-block',
  text: {
    bold: 'md-bold',
    italic: 'md-italic',
    underline: 'md-underline',
    strikethrough: 'md-strikethrough',
    code: 'md-inline-code',
    highlight: 'md-highlight',
  },
};

function ToolbarButton({ title, onClick, children }) {
  return (
    <button
      type="button"
      className="markdown-editor-tool"
      title={title}
      aria-label={title}
      onMouseDown={event => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function EditorToolbar() {
  const [editor] = useLexicalComposerContext();

  function setBlock(factory) {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) $setBlocksType(selection, factory);
    });
  }

  function toggleLink() {
    const current = editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return '';
      const node = selection.anchor.getNode();
      return node.getParent()?.getType() === 'link' ? node.getParent().getURL?.() || '' : '';
    });
    const input = window.prompt('Link URL', current || 'https://');
    if (input === null) return;
    const url = input.trim();
    if (url && !/^(https?:\/\/|mailto:|\/|#)/i.test(url)) {
      window.alert('Use an http(s), mailto, relative or anchor link.');
      return;
    }
    editor.dispatchCommand(TOGGLE_LINK_COMMAND, url || null);
  }

  const format = name => editor.dispatchCommand(FORMAT_TEXT_COMMAND, name);
  const command = name => editor.dispatchCommand(name);

  return (
    <div className="markdown-editor-toolbar" role="toolbar" aria-label="Markdown formatting">
      <ToolbarButton title="Undo" onClick={() => command(UNDO_COMMAND)}><Undo2 size={15} /></ToolbarButton>
      <ToolbarButton title="Redo" onClick={() => command(REDO_COMMAND)}><Redo2 size={15} /></ToolbarButton>
      <span className="markdown-editor-tool-separator" aria-hidden="true" />
      <ToolbarButton title="Bold" onClick={() => format('bold')}><Bold size={15} /></ToolbarButton>
      <ToolbarButton title="Italic" onClick={() => format('italic')}><Italic size={15} /></ToolbarButton>
      <ToolbarButton title="Paragraph" onClick={() => setBlock(() => $createParagraphNode())}><Pilcrow size={15} /></ToolbarButton>
      <ToolbarButton title="Heading" onClick={() => setBlock(() => $createHeadingNode('h2'))}><Heading2 size={15} /></ToolbarButton>
      <ToolbarButton title="Bullet list" onClick={() => command(INSERT_UNORDERED_LIST_COMMAND)}><List size={15} /></ToolbarButton>
      <ToolbarButton title="Numbered list" onClick={() => command(INSERT_ORDERED_LIST_COMMAND)}><ListOrdered size={15} /></ToolbarButton>
      <ToolbarButton title="Quote" onClick={() => setBlock(() => $createQuoteNode())}><Quote size={15} /></ToolbarButton>
      <ToolbarButton title="Code block" onClick={() => setBlock(() => $createCodeNode())}><Code2 size={15} /></ToolbarButton>
      <ToolbarButton title="Link" onClick={toggleLink}><Link2 size={15} /></ToolbarButton>
      <ToolbarButton title="Remove list" onClick={() => command(REMOVE_LIST_COMMAND)}><span className="markdown-editor-tool-text">List off</span></ToolbarButton>
    </div>
  );
}

function ExternalValuePlugin({ value, lastValue }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    editor.update(() => {
      $convertFromMarkdownString(value || '', TRANSFORMERS, undefined, true);
    }, { discrete: true });
  }, [editor, value, lastValue]);
  return null;
}

export function MarkdownEditor({ value = '', onChange, ariaLabel = 'Document Markdown', placeholder = 'Write Markdown…', className = '' }) {
  const initialValue = useRef(value);
  const lastValue = useRef(value);
  const initialConfig = useMemo(() => ({
    namespace: 'BetterGamingMarkdownEditor',
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, CodeNode, LinkNode, AutoLinkNode],
    theme: editorTheme,
    onError(error) {
      console.error('Markdown editor error:', error);
    },
    editorState: () => {
      $convertFromMarkdownString(initialValue.current || '', TRANSFORMERS, undefined, true);
    },
  }), []);

  const handleChange = useCallback((editorState) => {
    editorState.read(() => {
      const markdown = $convertToMarkdownString(TRANSFORMERS, undefined, true);
      lastValue.current = markdown;
      onChange?.(markdown);
    });
  }, [onChange]);

  return (
    <div className={'markdown-editor-shell ' + className}>
      <LexicalComposer initialConfig={initialConfig}>
        <EditorToolbar />
        <div className="markdown-editor-surface">
          <RichTextPlugin
            contentEditable={(
              <ContentEditable
                className="markdown-editor-content"
                ariaLabel={ariaLabel}
                spellCheck
              />
            )}
            placeholder={<div className="markdown-editor-placeholder">{placeholder}</div>}
            ErrorBoundary={LexicalErrorBoundary}
          />
        </div>
        <HistoryPlugin />
        <ExternalValuePlugin value={value} lastValue={lastValue} />
        <MarkdownShortcutPlugin transformers={TRANSFORMERS} />
        <OnChangePlugin
          ignoreHistoryMergeTagChange={false}
          ignoreSelectionChange
          onChange={handleChange}
        />
      </LexicalComposer>
    </div>
  );
}
