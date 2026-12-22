import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileCode,
  Search,
  X,
} from './ThemedIcons';
import { useI18n } from '../i18n';
import {
  getStructuredLanguageLabel,
  isJsonFileName,
  isLogFileName,
} from '../utils/docType';
import {
  convertJsonToYaml,
  countLogLevels,
  filterLogLines,
  validateJsonWithLocation,
  type LogLevel,
} from '../utils/multiFormatUtils';

interface StructuredFileBarProps {
  fileNameOrPath: string;
  content: string;
  truncatedBytes?: number;
  onFormatJson: (minify: boolean) => void;
  onOpenConvertedYaml?: (yamlText: string, suggestedTitle: string) => void;
  onJumpToLine?: (lineNumber: number) => void;
  onNotify?: (msg: string) => void;
}

export const StructuredFileBar: React.FC<StructuredFileBarProps> = ({
  fileNameOrPath,
  content,
  truncatedBytes,
  onFormatJson,
  onOpenConvertedYaml,
  onJumpToLine,
  onNotify,
}) => {
  const { tr } = useI18n();
  const langLabel = getStructuredLanguageLabel(fileNameOrPath);
  const isJson = isJsonFileName(fileNameOrPath);
  const isLog = isLogFileName(fileNameOrPath);

  const [logLevelFilter, setLogLevelFilter] = useState<LogLevel | 'ALL'>('ALL');
  const [logKeyword, setLogKeyword] = useState('');

  const jsonValidation = useMemo(
    () => (isJson ? validateJsonWithLocation(content) : null),
    [content, isJson]
  );

  const logCounts = useMemo(
    () => (isLog ? countLogLevels(content) : null),
    [content, isLog]
  );

  const filteredLogLines = useMemo(() => {
    if (!isLog || (logLevelFilter === 'ALL' && !logKeyword.trim())) return null;
    return filterLogLines(content, logLevelFilter, logKeyword).slice(0, 300);
  }, [content, isLog, logKeyword, logLevelFilter]);

  const handleConvertJsonToYaml = () => {
    try {
      const yaml = convertJsonToYaml(content);
      const baseName = fileNameOrPath
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.json$/i, '') || 'config';
      onOpenConvertedYaml?.(yaml, `${baseName}.yaml`);
    } catch (err) {
      onNotify?.(
        err instanceof Error
          ? tr(`JSON 转 YAML 失败：${err.message}`, `JSON to YAML failed: ${err.message}`)
          : tr('JSON 语法无效，无法转换', 'Invalid JSON syntax')
      );
    }
  };

  return (
    <div className="no-print border-b border-hairline bg-surface/90 shrink-0 text-[11px] text-ink-secondary">
      <div className="min-h-8 px-4 py-1 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          {langLabel && (
            <span className="inline-flex items-center gap-1 font-medium text-ink shrink-0">
              <FileCode className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span>{tr(`${langLabel} 结构化文件`, `${langLabel} Structured File`)}</span>
            </span>
          )}

          {isJson && jsonValidation && (
            jsonValidation.valid ? (
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                <span>{tr('语法有效', 'Valid JSON')}</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (jsonValidation.line && onJumpToLine) {
                    onJumpToLine(jsonValidation.line);
                  }
                }}
                title={jsonValidation.errorMessage}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 font-medium hover:bg-rose-500/20 transition-colors cursor-pointer"
              >
                <AlertCircle className="w-3 h-3" aria-hidden="true" />
                <span>
                  {tr('语法错误', 'Syntax Error')}
                  {jsonValidation.line
                    ? tr(
                        `（第 ${jsonValidation.line} 行${jsonValidation.column ? `:${jsonValidation.column}` : ''}）`,
                        ` (L${jsonValidation.line}${jsonValidation.column ? `:${jsonValidation.column}` : ''})`
                      )
                    : ''}
                </span>
              </button>
            )
          )}

          {isLog && logCounts && (
            <div
              className="flex items-center gap-1 flex-wrap"
              role="group"
              aria-label={tr('日志级别筛选', 'Log level filter')}
            >
              {(
                [
                  { id: 'ALL', label: tr('全部', 'ALL'), count: logCounts.total, tone: 'text-ink' },
                  { id: 'ERROR', label: 'ERROR', count: logCounts.ERROR, tone: 'text-rose-600 dark:text-rose-400' },
                  { id: 'WARN', label: 'WARN', count: logCounts.WARN, tone: 'text-amber-600 dark:text-amber-400' },
                  { id: 'INFO', label: 'INFO', count: logCounts.INFO, tone: 'text-sky-600 dark:text-sky-400' },
                ] as const
              ).map((chip) => {
                const active = logLevelFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLogLevelFilter(chip.id)}
                    className={`px-1.5 py-0.5 rounded border text-[10px] tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-accent/50 bg-accent/12 text-accent font-semibold'
                        : `border-hairline bg-canvas hover:bg-subtle ${chip.tone}`
                    }`}
                  >
                    {chip.label} {chip.count}
                  </button>
                );
              })}
            </div>
          )}

          {truncatedBytes && (
            <span className="text-amber-700 dark:text-amber-400 truncate tabular-nums">
              {tr(
                `大文件保护：已截取前 1.5 MB（原 ${(truncatedBytes / (1024 * 1024)).toFixed(2)} MB）`,
                `Large file guard: truncated to first 1.5 MB (original ${(truncatedBytes / (1024 * 1024)).toFixed(2)} MB)`
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isLog && (
            <div className="relative flex items-center">
              <Search
                className="w-3 h-3 text-ink-muted absolute left-2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={logKeyword}
                onChange={(e) => setLogKeyword(e.target.value)}
                aria-label={tr('筛选日志关键词', 'Filter log keywords')}
                placeholder={tr('过滤日志关键词...', 'Filter logs...')}
                className="h-6 w-36 pl-6 pr-5 rounded border border-hairline bg-canvas text-[11px] text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
              />
              {logKeyword && (
                <button
                  type="button"
                  onClick={() => setLogKeyword('')}
                  aria-label={tr('清除日志过滤', 'Clear log filter')}
                  className="absolute right-1 text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {isJson && (
            <>
              <button
                type="button"
                onClick={() => onFormatJson(false)}
                className="px-2 py-0.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr('格式化 JSON', 'Format JSON')}
              </button>
              <button
                type="button"
                onClick={() => onFormatJson(true)}
                className="px-2 py-0.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr('压缩 JSON', 'Minify JSON')}
              </button>
              {onOpenConvertedYaml && (
                <button
                  type="button"
                  onClick={handleConvertJsonToYaml}
                  className="px-2 py-0.5 rounded-md border border-hairline bg-canvas hover:bg-subtle text-ink-secondary hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {tr('转为 YAML', 'Convert to YAML')}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Collapsible Log Filter Results Drawer */}
      {isLog && filteredLogLines && (
        <div className="border-t border-hairline bg-canvas/95 max-h-40 overflow-y-auto px-3 py-1.5 space-y-0.5 font-code text-[11px]">
          <div className="flex items-center justify-between text-[10px] text-ink-muted pb-1">
            <span>
              {tr(
                `筛选命中 ${filteredLogLines.length} 行（点击任意行定位原文）`,
                `${filteredLogLines.length} matched lines (click any line to jump)`
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setLogLevelFilter('ALL');
                setLogKeyword('');
              }}
              className="text-accent hover:underline cursor-pointer"
            >
              {tr('重置过滤', 'Reset Filter')}
            </button>
          </div>
          {filteredLogLines.length === 0 ? (
            <div className="py-2 text-center text-ink-muted">
              {tr('无匹配日志行', 'No matching log lines')}
            </div>
          ) : (
            filteredLogLines.map((item) => (
              <button
                key={item.lineNumber}
                type="button"
                onClick={() => onJumpToLine?.(item.lineNumber)}
                className="w-full text-left px-2 py-0.5 rounded hover:bg-subtle flex items-baseline gap-2 cursor-pointer"
              >
                <span className="text-ink-muted tabular-nums w-10 shrink-0">
                  L{item.lineNumber}
                </span>
                <span
                  className={`truncate ${
                    item.level === 'ERROR'
                      ? 'text-rose-600 dark:text-rose-400'
                      : item.level === 'WARN'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-ink-secondary'
                  }`}
                >
                  {item.text}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
