'use client';

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import { mergeAttributes, type Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import Document from '@tiptap/extension-document';
import Text from '@tiptap/extension-text';
import Paragraph from '@tiptap/extension-paragraph';
import Heading from '@tiptap/extension-heading';
import BulletList from '@tiptap/extension-bullet-list';
import OrderedList from '@tiptap/extension-ordered-list';
import ListItem from '@tiptap/extension-list-item';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import HardBreak from '@tiptap/extension-hard-break';
import { UndoRedo } from '@tiptap/extensions/undo-redo';
import { EditorState } from '@tiptap/pm/state';
import {
  parseEditorDocument,
  toEditorDocument,
} from '@/lib/rich-text-editor-document';
import { createScrollClearance } from '@/lib/editor-scroll-clearance';
import { cn } from '@/lib/utils';
import type { RichTextEditorProps } from './rich-text-editor';
import { RichTextToolbar } from './rich-text-toolbar';
import { safeEditorLink } from './rich-text-link-dialog';
import {
  RICH_TEXT_FIELD_HEIGHT,
  RICH_TEXT_TYPOGRAPHY,
} from './rich-text-typography';

const editorScrollClearance = createScrollClearance(
  () => document.activeElement,
);

// The browser alone reveals a caret moved by these keys, ignoring the sticky bars; ProseMirror's own reveal honours the measured clearance.
const CARET_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

const extensions = [
  Document,
  Text,
  Paragraph,
  // The tag stays h1-h3 so copy and paste keep the level; aria-level places it under the page h1 (P9).
  Heading.extend({
    renderHTML({ node, HTMLAttributes }) {
      const level = Number(node.attrs.level);
      return [
        `h${level}`,
        mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
          'aria-level': level + 1,
        }),
        0,
      ];
    },
  }).configure({ levels: [1, 2, 3] }),
  BulletList,
  OrderedList,
  ListItem.extend({ content: 'paragraph{1,20}' }),
  Bold,
  Italic,
  UndoRedo,
  Link.configure({
    openOnClick: false,
    enableClickSelection: false,
    autolink: false,
    linkOnPaste: false,
    isAllowedUri: (href) => safeEditorLink(href) !== null,
  }),
  HardBreak.extend({
    addKeyboardShortcuts() {
      return { 'Shift-Enter': () => this.editor.commands.setHardBreak() };
    },
  }),
];

export default function RichTextEditorRuntime({
  initialDocument,
  resetKey,
  disabled,
  fieldLabel,
  onChange,
  onReadyChange,
  onAvailabilityChange,
  ref,
  ...control
}: RichTextEditorProps) {
  const ready = useRef(onReadyChange);
  const adopted = useRef(resetKey);
  const availability = useRef(onAvailabilityChange);
  const contentHost = useRef<HTMLDivElement | null>(null);
  const live = useRef<Editor | null>(null);
  const created = useRef(new WeakSet<Editor>());
  const announced = useRef<Editor | null>(null);
  const active = useRef(true);
  useLayoutEffect(() => {
    ready.current = onReadyChange;
    availability.current = onAvailabilityChange;
  });
  const publishInitialized = useCallback((candidate: Editor) => {
    const host = contentHost.current;
    if (
      !active.current ||
      live.current !== candidate ||
      candidate.isDestroyed ||
      !created.current.has(candidate) ||
      announced.current === candidate ||
      !host?.isConnected ||
      Reflect.get(candidate, 'isEditorContentInitialized') !== true ||
      !candidate.view.dom.isConnected ||
      !host.contains(candidate.view.dom)
    )
      return;
    announced.current = candidate;
    ready.current(parseEditorDocument(candidate.getJSON()).kind === 'valid');
    if (
      active.current &&
      live.current === candidate &&
      !candidate.isDestroyed &&
      host.isConnected &&
      host.contains(candidate.view.dom)
    )
      availability.current?.('available');
  }, []);
  useLayoutEffect(() => {
    active.current = true;
    availability.current?.('loading');
    return () => {
      active.current = false;
      live.current = null;
      announced.current = null;
      availability.current?.('loading');
    };
  }, []);
  const editor = useEditor({
    extensions,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    content: toEditorDocument(initialDocument),
    editable: !disabled,
    onCreate: ({ editor: candidate }) => {
      if (!active.current) return;
      // Tiptap flips isInitialized after create; remember the event instead of testing that flag inside it.
      created.current.add(candidate);
      publishInitialized(candidate);
    },
    onUpdate: ({ editor }) => onChange(parseEditorDocument(editor.getJSON())),
    editorProps: {
      ...editorScrollClearance,
      attributes: {
        id: control.id,
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': control['aria-labelledby'] ?? '',
        'aria-describedby': control['aria-describedby'] ?? '',
        'aria-invalid': String(control['aria-invalid'] ?? false),
        'aria-required': String(control['aria-required'] ?? false),
        class: `flex-1 p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring ${RICH_TEXT_TYPOGRAPHY}`,
      },
      handleDOMEvents: {
        keydown: (view, event) =>
          event.key === 'Enter' &&
          (event.ctrlKey || event.metaKey) &&
          !event.isComposing &&
          !view.composing,
        keyup: (view, event) => {
          if (CARET_KEYS.has(event.key))
            requestAnimationFrame(() => {
              if (!view.isDestroyed && !view.composing)
                view.dispatch(view.state.tr.scrollIntoView());
            });
          return false;
        },
        click: (_view, event) => {
          if (!(event.target instanceof Element) || !event.target.closest('a'))
            return false;
          event.preventDefault();
          return true;
        },
      },
    },
  });
  useLayoutEffect(() => {
    if (live.current !== editor) {
      live.current = editor;
      announced.current = null;
      availability.current?.('loading');
    }
    // EditorContent initializes its view in its child commit before this layout effect.
    if (editor) publishInitialized(editor);
  });
  useLayoutEffect(() => {
    if (!editor) return;
    const destroyed = () => {
      created.current.delete(editor);
      if (!active.current || live.current !== editor) return;
      announced.current = null;
      ready.current(false);
      availability.current?.('loading');
    };
    editor.on('destroy', destroyed);
    return () => {
      editor.off('destroy', destroyed);
    };
  }, [editor]);
  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        editor?.commands.focus();
      },
      insertText: (text: string) => {
        if (!editor?.isEditable) return;
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            tr.insertText(text);
            return true;
          })
          .run();
      },
    }),
    [editor],
  );
  useEffect(() => () => ready.current(false), []);
  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [disabled, editor]);
  useEffect(() => {
    if (!editor || adopted.current === resetKey) return;
    ready.current(false);
    adopted.current = resetKey;
    const target = editor.schema
      .nodeFromJSON(toEditorDocument(initialDocument))
      .toJSON();
    const current = parseEditorDocument(editor.getJSON());
    const replacement = parseEditorDocument(target);
    if (
      replacement.kind === 'valid' &&
      (current.kind !== 'valid' ||
        JSON.stringify(current.document) !==
          JSON.stringify(replacement.document))
    ) {
      editor.commands.setContent(target, { emitUpdate: false });
    }
    const { schema, doc, selection, storedMarks, plugins } = editor.state;
    editor.view.updateState(
      EditorState.create({ schema, doc, selection, storedMarks, plugins }),
    );
    ready.current(parseEditorDocument(editor.getJSON()).kind === 'valid');
  }, [editor, initialDocument, resetKey]);
  return (
    <div
      className={cn(
        'bg-surface flex flex-col rounded-lg border',
        RICH_TEXT_FIELD_HEIGHT,
        control['aria-invalid'] ? 'border-error' : 'border-input',
      )}
    >
      {editor && (
        <RichTextToolbar
          editor={editor}
          disabled={disabled}
          id={control.id}
          fieldLabel={fieldLabel}
        />
      )}
      <EditorContent
        ref={contentHost}
        editor={editor}
        className="flex flex-1 flex-col"
      />
    </div>
  );
}
