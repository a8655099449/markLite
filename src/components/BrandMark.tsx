import React, { useMemo, useSyncExternalStore } from 'react';
import {
  getActiveThemeId,
  subscribeActiveTheme,
} from '../constants/themes';
import type { ThemeId } from '../types/editor';
import { buildBrandMarkSpec } from '../utils/styleIcons';

interface BrandMarkProps {
  className?: string;
  themeId?: ThemeId;
}

/**
 * Understated linear SVG brand mark that subtly adapts stroke weight and frame geometry
 * across all themes while preserving a calm, monochrome-plus-accent editorial look.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  className = 'w-5 h-5',
  themeId,
}) => {
  const activeThemeId = useSyncExternalStore(
    subscribeActiveTheme,
    getActiveThemeId,
    () => 'pure' as ThemeId
  );
  const resolvedThemeId = themeId ?? activeThemeId;

  const spec = useMemo(
    () => buildBrandMarkSpec(resolvedThemeId),
    [resolvedThemeId]
  );

  return (
    <svg
      viewBox={spec.viewBox}
      fill="none"
      shapeRendering={spec.shapeRendering}
      aria-hidden="true"
      className={className}
    >
      {spec.elements.map((el, idx) => {
        const Tag = el.tag;
        return <Tag key={idx} {...el.attrs} />;
      })}
    </svg>
  );
};
