import React from 'react';
import { AlertCircle, RefreshCw } from './ThemedIcons';
import { trText } from '../i18n';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Changing this key automatically clears any previous caught error (e.g. switching tabs). */
  resetKey?: string | number;
  scopeLabel?: string;
  label?: string;
  onFallbackAction?: () => void;
  fallbackActionLabel?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || trText('组件渲染异常', 'Component render error'),
    };
  }

  componentDidCatch(error: Error): void {
    // Keep console warning for diagnostics while isolating the crash to this pane
    const displayLabel = this.props.scopeLabel || this.props.label || 'pane';
    console.error(`[MarkLite ErrorBoundary:${displayLabel}]`, error);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const customLabel = this.props.scopeLabel || this.props.label;

    return (
      <div
        role="alert"
        className="flex-1 min-w-0 min-h-0 flex items-center justify-center p-6 bg-canvas text-ink"
      >
        <div className="max-w-md w-full rounded-xl border border-hairline bg-surface p-5 shadow-sm flex flex-col gap-3">
          <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold">
              {customLabel
                ? trText(`${customLabel}加载异常`, `Failed to render ${customLabel}`)
                : trText('当前文档视图出现异常', 'Document view encountered an error')}
            </h2>
          </div>
          <p className="text-xs text-ink-secondary leading-relaxed">
            {trText(
              '该异常已被隔离在当前视口内，其他已打开标签与数据未受影响。',
              'This error is isolated to the current viewport. Other open tabs and your data are unaffected.'
            )}
          </p>
          {this.state.message && (
            <pre className="text-[11px] font-mono bg-subtle text-ink-muted rounded-md p-2.5 overflow-x-auto max-h-24 whitespace-pre-wrap break-all">
              {this.state.message}
            </pre>
          )}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="h-8 px-3 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{trText('重试渲染', 'Retry')}</span>
            </button>
            {this.props.onFallbackAction && this.props.fallbackActionLabel && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  this.props.onFallbackAction?.();
                }}
                className="h-8 px-3 rounded-lg border border-hairline bg-canvas hover:bg-subtle text-xs text-ink-secondary hover:text-ink transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {this.props.fallbackActionLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
