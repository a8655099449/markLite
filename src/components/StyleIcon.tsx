import React, { useMemo, useSyncExternalStore } from 'react';
import {
  getActiveThemeId,
  subscribeActiveTheme,
} from '../constants/themes';
import type { ThemeId } from '../types/editor';
import {
  buildStyleIconSpec,
  type StyleIconName,
} from '../utils/styleIconEngine';

export type { StyleIconName };

export interface StyleIconProps {
  name: StyleIconName;
  className?: string;
  active?: boolean;
  themeId?: ThemeId;
  'aria-hidden'?: boolean | 'true' | 'false';
}

/**
 * Full-style adaptive SVG icon component.
 * Automatically subscribes to the active MarkLite theme and morphs SVG geometry,
 * fills, outlines, and palette semantics across all 24 styles (14 ThemeArchetypes).
 */
export const StyleIcon: React.FC<StyleIconProps> = ({
  name,
  className = 'w-4 h-4 shrink-0',
  active = false,
  themeId,
  'aria-hidden': ariaHidden = true,
}) => {
  const activeThemeId = useSyncExternalStore(
    subscribeActiveTheme,
    getActiveThemeId,
    () => 'pure' as ThemeId
  );
  const resolvedThemeId = themeId ?? activeThemeId;

  const spec = useMemo(
    () => buildStyleIconSpec(name, resolvedThemeId, active),
    [name, resolvedThemeId, active]
  );

  return (
    <svg
      viewBox={spec.viewBox}
      fill="none"
      shapeRendering={spec.shapeRendering}
      aria-hidden={ariaHidden}
      data-style-icon={name}
      data-style-theme={resolvedThemeId}
      className={className}
    >
      {spec.elements.map((el, idx) => {
        const Tag = el.tag;
        return <Tag key={idx} {...el.attrs} />;
      })}
    </svg>
  );
};
