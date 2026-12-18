import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, FileText, FolderOpen, Search, Terminal, X } from './ThemedIcons';
import type { MarkdownDocument } from '../types/editor';
import type { WorkspaceTreeEntry } from '../utils/localFileBridge';
import type { WorkspaceFolderState } from './Sidebar';
import { FileTypeIcon } from './FileTypeIcon';

export interface PaletteCommandItem {
  id: string;
  label: string;
  description?: string;
  shortcut?: string;
  keywords?: string[];
  run: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  initialMode: 'files' | 'commands';
  documents: MarkdownDocument[];
  activeDocId: string;
  workspaceFolders: WorkspaceFolderState[];
  commands: PaletteCommandItem[];
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onOpenWorkspaceEntry: (entry: WorkspaceTreeEntry) => void;
}

type FlatPaletteItem =
  | {
      kind: 'command';
      key: string;
      item: PaletteCommandItem;
    }
  | {
      kind: 'open-doc';
      key: string;
      doc: MarkdownDocument;
    }
  | {
      kind: 'workspace-file';
      key: string;
      folderName: string;
      entry: WorkspaceTreeEntry;
    };

function flattenWorkspaceFiles(
  entries: WorkspaceTreeEntry[],
  folderName: string,
  out: Array<{ folderName: string; entry: WorkspaceTreeEntry }>
): void {
  for (const e of entries) {
    if (e.isDir) {
      if (e.children) flattenWorkspaceFiles(e.children, folderName, out);
    } else {
      out.push({ folderName, entry: e });
    }
  }
}

function fuzzyScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (!q) return 1;
  const exactIdx = t.indexOf(q);
  if (exactIdx !== -1) {
    return exactIdx === 0 ? 100 : 75 - Math.min(40, exactIdx);
  }
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      qi++;
      streak++;
      score += 4 + streak * 2;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : 0;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  initialMode,
  documents,
  activeDocId,
  workspaceFolders,
  commands,
  onClose,
  onSelectDoc,
  onOpenWorkspaceEntry,
}) => {
  const [rawInput, setRawInput] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setRawInput(initialMode === 'commands' ? '>' : '');
    setActiveIdx(0);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, [initialMode, open]);

  const isCommandMode = rawInput.trimStart().startsWith('>');
  const query = (isCommandMode ? rawInput.trimStart().slice(1) : rawInput).trim();

  const items = useMemo<FlatPaletteItem[]>(() => {
    if (isCommandMode) {
      return commands
        .map((cmd) => {
          const haystack = `${cmd.label} ${cmd.description || ''} ${(cmd.keywords || []).join(' ')}`;
          const score = query ? fuzzyScore(haystack, query) : 10;
          return { cmd, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 30)
        .map(({ cmd }) => ({
          kind: 'command' as const,
          key: `cmd:${cmd.id}`,
          item: cmd,
        }));
    }

    const openPathSet = new Set<string>();
    const openScored = documents
      .map((doc) => {
        if (doc.filePath) {
          openPathSet.add(doc.filePath.replace(/\\/g, '/').toLowerCase());
        }
        const hay = `${doc.title || '无标题'} ${doc.filePath || ''}`;
        const score = query ? fuzzyScore(hay, query) : doc.id === activeDocId ? 5 : 20;
        return { doc, score };
      })
      .filter((x) => x.score > 0);

    const diskFiles: Array<{ folderName: string; entry: WorkspaceTreeEntry }> = [];
    for (const folder of workspaceFolders) {
      flattenWorkspaceFiles(folder.entries, folder.folderName, diskFiles);
    }

    const diskScored = diskFiles
      .filter(({ entry }) => {
        const norm = (entry.fullPath || entry.relativePath).replace(/\\/g, '/').toLowerCase();
        return !openPathSet.has(norm);
      })
      .map(({ folderName, entry }) => {
        const hay = `${entry.name} ${entry.relativePath} ${folderName}`;
        const score = query ? fuzzyScore(hay, query) : 8;
        return { folderName, entry, score };
      })
      .filter((x) => x.score > 0);

    const combined: Array<{ score: number; item: FlatPaletteItem }> = [
      ...openScored.map(({ doc, score }) => ({
        score: score + 5,
        item: { kind: 'open-doc' as const, key: `doc:${doc.id}`, doc },
      })),
      ...diskScored.map(({ folderName, entry, score }) => ({
        score,
        item: {
          kind: 'workspace-file' as const,
          key: `ws:${entry.fullPath || `${folderName}/${entry.relativePath}`}`,
          folderName,
          entry,
        },
      })),
    ];

    combined.sort((a, b) => b.score - a.score);
    return combined.slice(0, 40).map((x) => x.item);
  }, [activeDocId, commands, documents, isCommandMode, query, workspaceFolders]);

  useEffect(() => {
    setActiveIdx(0);
  }, [rawInput]);

  if (!open) return null;

  const safeIdx = items.length > 0 ? Math.min(activeIdx, items.length - 1) : 0;

  const activateItem = (item: FlatPaletteItem) => {
    onClose();
    if (item.kind === 'command') {
      item.item.run();
    } else if (item.kind === 'open-doc') {
      onSelectDoc(item.doc.id);
    } else {
      onOpenWorkspaceEntry(item.entry);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isCommandMode ? '命令面板' : '快速打开文件'}
      onClick={onClose}
      className="no-print fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-start justify-center pt-[10vh] px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-hairline bg-surface shadow-2xl overflow-hidden flex flex-col max-h-[72vh]"
      >
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-hairline">
          {isCommandMode ? (
            <Terminal className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
          ) : (
            <Search className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown' && items.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i + 1) % items.length);
              } else if (e.key === 'ArrowUp' && items.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i - 1 + items.length) % items.length);
              } else if (e.key === 'Enter' && items[safeIdx]) {
                e.preventDefault();
                activateItem(items[safeIdx]);
              }
            }}
            placeholder="输入文件名快速跳转，或输入 > 唤起命令面板..."
            className="flex-1 min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-muted/60 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setRawInput((prev) => (prev.trimStart().startsWith('>') ? prev.replace(/^\s*>/, '') : `>${prev}`))}
            title={isCommandMode ? '切换到文件跳转模式' : '切换到命令模式 (>)'}
            className={`px-1.5 py-0.5 rounded text-[11px] border transition-colors cursor-pointer ${
              isCommandMode
                ? 'border-accent/40 bg-accent/10 text-accent font-medium'
                : 'border-hairline text-ink-muted hover:text-ink hover:bg-subtle'
            }`}
          >
            &gt; 命令
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭面板"
            className="w-6 h-6 rounded-md flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-muted">
              {isCommandMode ? '未找到匹配命令' : '未找到匹配的已打开文档或工作区文件'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {items.map((entry, idx) => {
                const isSelected = idx === safeIdx;
                if (entry.kind === 'command') {
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-subtle text-ink' : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <Command className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate">
                            {entry.item.label}
                          </div>
                          {entry.item.description && (
                            <div className="text-[11px] text-ink-muted truncate">
                              {entry.item.description}
                            </div>
                          )}
                        </div>
                      </div>
                      {entry.item.shortcut && (
                        <kbd className="shrink-0 px-1.5 py-0.5 rounded border border-hairline bg-canvas text-[10px] font-code text-ink-muted">
                          {entry.item.shortcut}
                        </kbd>
                      )}
                    </button>
                  );
                }

                if (entry.kind === 'open-doc') {
                  const isActive = entry.doc.id === activeDocId;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => activateItem(entry)}
                      className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-subtle text-ink' : 'text-ink-secondary hover:bg-subtle/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <FileTypeIcon
                          kind={entry.doc.docKind}
                          fileName={entry.doc.filePath || entry.doc.title}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate flex items-center gap-1.5">
                            <span>{entry.doc.title || '无标题'}</span>
                            {isActive && (
                              <span className="text-[10px] px-1 rounded bg-accent/15 text-accent">
                                当前
                              </span>
                            )}
                          </div>
                          {entry.doc.filePath && (
                            <div className="text-[11px] text-ink-muted truncate">
                              {entry.doc.filePath}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] text-ink-muted shrink-0 inline-flex items-center gap-1">
                        <FileText className="w-3 h-3" aria-hidden="true" />
                        <span>已打开</span>
                      </span>
                    </button>
                  );
                }

                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activateItem(entry)}
                    className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-subtle text-ink' : 'text-ink-secondary hover:bg-subtle/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <FileTypeIcon fileName={entry.entry.name} className="w-3.5 h-3.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink truncate">
                          {entry.entry.name}
                        </div>
                        <div className="text-[11px] text-ink-muted truncate">
                          {entry.folderName} / {entry.entry.relativePath}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] text-ink-muted shrink-0 inline-flex items-center gap-1">
                      <FolderOpen className="w-3 h-3" aria-hidden="true" />
                      <span>工作区</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-hairline bg-canvas/50 flex items-center justify-between text-[11px] text-ink-muted">
          <span>↑↓ 移动 · Enter 执行 · 输入 &gt; 切换命令面板</span>
          <span>Ctrl+P / Ctrl+Shift+P</span>
        </div>
      </div>
    </div>
  );
};
