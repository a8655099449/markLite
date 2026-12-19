import React from 'react';
import { AlertTriangle, RotateCcw } from './ThemedIcons';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scopeLabel?: string;
  resetKey?: string | number;
  fallbackActionLabel?: string;
  onFallbackAction?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Isolated React ErrorBoundary so a corrupt document or lazy-chunk failure
 * never crashes the entire MarkLite editor into a blank white screen.
 */
export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message || '组件渲染异常'
        : String(error || '组件渲染异常');
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown): void {
    // Keep lightweight console diagnostic without crashing host view
    console.error(`[ErrorBoundary:${this.props.scopeLabel || 'view'}]`, error);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  handleReset = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const label = this.props.scopeLabel || '当前视图';
    return (
      <div
        role="alert"
        className="flex-1 min-h-0 flex items-center justify-center p-6 bg-canvas text-ink"
      >
        <div className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-6 space-y-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <h3 className="text-sm font-semibold text-ink">
                {label}渲染失败
              </h3>
              <p className="text-xs text-ink-secondary leading-relaxed">
                该文档可能存在损坏内容或加载中断，其他标签页与未保存文稿未受影响。
              </p>
            </div>
          </div>

          {this.state.message && (
            <pre className="max-h-28 overflow-auto rounded-lg bg-code-bg border border-code-border px-3 py-2 text-[11px] font-code text-ink-muted whitespace-pre-wrap break-all">
              {this.state.message}
            </pre>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {this.props.onFallbackAction && this.props.fallbackActionLabel && (
              <button
                type="button"
                onClick={() => {
                  this.handleReset();
                  this.props.onFallbackAction?.();
                }}
                className="px-3 py-1.5 rounded-lg border border-hairline bg-canvas text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                {this.props.fallbackActionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>重试渲染</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
