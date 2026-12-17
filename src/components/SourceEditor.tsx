import React, { useImperativeHandle, useRef } from 'react';
import type { CanvasWidthMode, FormatActionType } from '../types/editor';
import {
  applyFormatAction,
  handleSmartEnter,
  insertImageMarkdown,
} from '../utils/markdown';

export interface SourceEditorHandle {
  applyFormat: (action: FormatActionType) => void;
  insertImage: (alt: string, uri: string) => void;
  jumpToLine: (lineOneBased: number) => void;
  focus: () => void;
}

interface SourceEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onPasteImages?: (files: File[]) => void;
  canvasWidth?: CanvasWidthMode;
  isSplitPane?: boolean;
  onScrollRatio?: (ratio: number) => void;
}

export const SourceEditor = React.forwardRef<SourceEditorHandle, SourceEditorProps>(
  (
    {
      value,
      onChange,
      onPasteImages,
      canvasWidth = 'standard',
      isSplitPane = false,
      onScrollRatio,
    },
    ref
  ) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const runFormat = (action: FormatActionType) => {
      const el = textareaRef.current;
      const start = el ? el.selectionStart : value.length;
      const end = el ? el.selectionEnd : value.length;
      const res = applyFormatAction(value, start, end, action);
      onChange(res.value);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(res.selectionStart, res.selectionEnd);
        }
      });
    };

    useImperativeHandle(ref, () => ({
      applyFormat: runFormat,
      insertImage: (alt: string, uri: string) => {
        const el = textareaRef.current;
        const start = el ? el.selectionStart : value.length;
        const end = el ? el.selectionEnd : value.length;
        const res = insertImageMarkdown(value, start, end, alt, uri);
        onChange(res.value);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.focus();
            textareaRef.current.setSelectionRange(
              res.selectionStart,
              res.selectionEnd
            );
          }
        });
      },
      jumpToLine: (lineOneBased: number) => {
        const el = textareaRef.current;
        if (!el) return;
        const lines = value.split('\n');
        const clamped = Math.max(1, Math.min(lineOneBased, lines.length));
        let offset = 0;
        for (let i = 0; i < clamped - 1; i++) {
          offset += lines[i].length + 1;
        }
        el.focus();
        el.setSelectionRange(offset, offset + (lines[clamped - 1]?.length || 0));
        const ratio = lines.length > 1 ? (clamped - 1) / (lines.length - 1) : 0;
        el.scrollTop = ratio * Math.max(0, el.scrollHeight - el.clientHeight);
      },
      focus: () => {
        textareaRef.current?.focus();
      },
    }));

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      const el = e.currentTarget;
      const isMod = e.metaKey || e.ctrlKey;

      if (isMod && !e.shiftKey && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'b') {
          e.preventDefault();
          runFormat('bold');
          return;
        }
        if (key === 'i') {
          e.preventDefault();
          runFormat('italic');
          return;
        }
        if (key === 'e') {
          e.preventDefault();
          runFormat('code');
          return;
        }
        if (key === 'k') {
          e.preventDefault();
          runFormat('link');
          return;
        }
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const next = value.slice(0, start) + '  ' + value.slice(end);
        onChange(next);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.setSelectionRange(start + 2, start + 2);
          }
        });
        return;
      }

      if (e.key === 'Enter' && !isMod && !e.shiftKey) {
        if (el.selectionStart === el.selectionEnd) {
          const smart = handleSmartEnter(value, el.selectionStart);
          if (smart) {
            e.preventDefault();
            onChange(smart.value);
            requestAnimationFrame(() => {
              if (textareaRef.current) {
                textareaRef.current.setSelectionRange(
                  smart.selectionStart,
                  smart.selectionEnd
                );
              }
            });
          }
        }
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      if (!onPasteImages) return;
      const items = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (items.length > 0) {
        e.preventDefault();
        onPasteImages(items);
      }
    };

    const maxWidthClass = isSplitPane
      ? 'max-w-none'
      : canvasWidth === 'narrow'
        ? 'max-w-[620px]'
        : canvasWidth === 'wide'
          ? 'max-w-[920px]'
          : 'max-w-[740px]';

    return (
      <div className="h-full min-h-0 min-w-0 bg-canvas flex justify-center overflow-hidden">
        <textarea
          ref={textareaRef}
          aria-label="Markdown 源代码编辑器"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onScroll={(e) => {
            if (!onScrollRatio) return;
            const el = e.currentTarget;
            const maxScroll = el.scrollHeight - el.clientHeight;
            if (maxScroll > 0) {
              onScrollRatio(el.scrollTop / maxScroll);
            }
          }}
          spellCheck={false}
          placeholder="开始输入 Markdown，支持直接粘贴或拖拽图片..."
          className={`w-full ${maxWidthClass} h-full resize-none bg-transparent text-ink caret-accent px-6 sm:px-10 md:px-12 py-10 md:py-12 font-code text-[15px] leading-[1.85] focus:outline-none overflow-y-auto`}
        />
      </div>
    );
  }
);

SourceEditor.displayName = 'SourceEditor';
