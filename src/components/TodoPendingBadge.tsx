import React from 'react';
import { useI18n } from '../i18n';
import type { TodoFilePendingBadge } from '../utils/todoCodec';

interface TodoPendingBadgeProps {
  badge?: TodoFilePendingBadge | null;
  className?: string;
}

/**
 * Compact numeric dot/pill rendered directly next to `.todo` filenames
 * (TopHeader tabs, Sidebar pinned/drafts/workspace tree) to show remaining
 * unfinished tasks while automatically excluding low-priority items/splits/files
 * or files that opted out via `hidePendingBadge`.
 */
export const TodoPendingBadge: React.FC<TodoPendingBadgeProps> = React.memo(
  ({ badge, className = '' }) => {
    const { tr } = useI18n();
    if (!badge || !badge.showBadge || badge.badgeCount <= 0) {
      return null;
    }

    const displayCount = badge.badgeCount > 99 ? '99+' : String(badge.badgeCount);
    const toneClass =
      badge.highestPriority === 'urgent'
        ? 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30'
        : badge.highestPriority === 'high'
          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
          : 'bg-accent-soft text-accent border-accent/25';

    const tooltip =
      badge.excludedLowCount > 0
        ? tr(
            `未完成 ${badge.badgeCount} 项（已忽略 ${badge.excludedLowCount} 项低优先级待办）`,
            `${badge.badgeCount} pending (${badge.excludedLowCount} low-priority excluded)`
          )
        : tr(`未完成 ${badge.badgeCount} 项`, `${badge.badgeCount} pending`);

    return (
      <span
        data-testid="todo-pending-badge"
        data-count={badge.badgeCount}
        data-priority={badge.highestPriority}
        aria-label={tooltip}
        title={tooltip}
        className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full border text-[10px] leading-none font-mono font-semibold tabular-nums shrink-0 select-none ${toneClass} ${className}`}
      >
        {displayCount}
      </span>
    );
  }
);

TodoPendingBadge.displayName = 'TodoPendingBadge';
