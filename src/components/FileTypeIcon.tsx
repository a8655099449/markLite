import React, { useSyncExternalStore } from 'react';
import {
  getActiveThemeId,
  getThemeById,
  subscribeActiveTheme,
} from '../constants/themes';
import type { DocKind, ThemeId } from '../types/editor';
import { detectDocKindFromName, isStructuredTextFileName } from '../utils/docType';
import {
  normalizeFileIconKind,
  resolveStyledFileColors,
  type NormalizedFileIconKind,
} from '../utils/styleIcons';

interface FileTypeIconProps {
  kind?: DocKind;
  fileName?: string;
  className?: string;
  themeId?: ThemeId;
}

function renderInnerGlyph(kind: NormalizedFileIconKind, color: string) {
  switch (kind) {
    case 'docx':
      return (
        <path
          d="M6.8 11.4h1.45l.98 4.15 1.12-4.15h1.26l1.12 4.15.98-4.15h1.45l-1.72 6.3h-1.35l-1.08-3.9-1.08 3.9H8.55l-1.75-6.3Z"
          fill={color}
        />
      );
    case 'sheet':
      return (
        <>
          <rect
            x="6.8"
            y="11"
            width="10.4"
            height="6.8"
            rx="0.8"
            stroke={color}
            strokeWidth="1.35"
          />
          <path d="M6.8 14.4h10.4M12 11v6.8" stroke={color} strokeWidth="1.2" />
        </>
      );
    case 'epub':
      return (
        <path
          d="M8.4 10.6h7.2M8.4 13.7h7.2M8.4 16.8h4.6"
          stroke={color}
          strokeWidth="1.55"
          strokeLinecap="round"
        />
      );
    case 'pdf':
      return (
        <path
          d="M7 16.8v-4.6h1.75c.95 0 1.5.52 1.5 1.38 0 .88-.55 1.4-1.5 1.4H8.05v1.82H7Zm1.05-2.66h.62c.38 0 .6-.2.6-.55 0-.34-.22-.54-.6-.54h-.62v1.09Zm2.95 2.66v-4.6h1.55c1.34 0 2.15.82 2.15 2.3s-.81 2.3-2.15 2.3H11Zm1.05-.9h.48c.72 0 1.12-.5 1.12-1.4s-.4-1.4-1.12-1.4h-.48v2.8Zm3.35.9v-4.6h2.4v.9h-1.35v1h1.15v.86h-1.15v1.84H15.4Z"
          fill={color}
        />
      );
    case 'image':
      return (
        <>
          <circle cx="9.2" cy="11.6" r="1.35" fill={color} />
          <path
            d="M6.7 17.8 10.1 14l2.3 2.4 1.7-1.8 3.2 3.2H6.7Z"
            fill={color}
          />
        </>
      );
    case 'config':
      return (
        <path
          d="M9.6 12.1 7.6 14.2l2 2.1M14.4 12.1l2 2.1-2 2.1M12.6 11.6l-1.2 5.2"
          stroke={color}
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    default:
      return (
        <path
          d="M6.9 17.1v-5.3h1.4l1.6 2.25 1.6-2.25h1.4v5.3h-1.35v-3.2L9.9 16.15 8.25 13.9v3.2H6.9Zm8.8-2.35v-2.95H17v2.95h1.1l-1.75 2.35-1.75-2.35h1.1Z"
          fill={color}
        />
      );
  }
}

/**
 * Style-adaptive vector SVG file icon that shifts geometry, stroke physics, and palette
 * to match all 4 core minimalist themes + 20 structural UI styles.
 */
export const FileTypeIcon: React.FC<FileTypeIconProps> = ({
  kind,
  fileName,
  className = 'w-4 h-4 shrink-0',
  themeId,
}) => {
  const activeThemeId = useSyncExternalStore(
    subscribeActiveTheme,
    getActiveThemeId,
    () => 'pure' as ThemeId
  );
  const theme = getThemeById(themeId ?? activeThemeId);
  const resolvedKind = kind ?? detectDocKindFromName(fileName);
  const iconKind = normalizeFileIconKind(
    resolvedKind,
    resolvedKind === 'markdown' && isStructuredTextFileName(fileName)
  );
  const colors = resolveStyledFileColors(iconKind, theme);
  const arch = theme.style.archetype;

  // 1. 8-Bit Pixel Art & GameBoy DMG Sprite
  if (arch === 'pixel') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        shapeRendering="crispEdges"
        className={className}
        aria-hidden="true"
      >
        <rect x="6" y="4" width="15" height="18" fill={colors.shadow} />
        <path
          d="M4 2h11v2h2v2h2v15H4V2Z"
          fill={colors.outline}
        />
        <path
          d="M5.6 3.6h8.4V8h4.4v11.4H5.6V3.6Z"
          fill={colors.base}
        />
        <rect x="14" y="3.6" width="2.4" height="4.4" fill={colors.fold} />
        <rect x="16.4" y="6" width="2" height="2" fill={colors.fold} />
        {renderInnerGlyph(iconKind, colors.glyph)}
      </svg>
    );
  }

  // 2. Cartoon Pop-Art / Brutalist / Manga Ink Panel
  if (arch === 'cartoon') {
    const rx = theme.style.radiusScale === 'none' ? 0 : 3.5;
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="5.4"
          y="4"
          width="15"
          height="18.2"
          rx={rx}
          fill={colors.shadow}
        />
        <rect
          x="3.6"
          y="2.2"
          width="15.2"
          height="18.4"
          rx={rx}
          fill={colors.base}
          stroke={colors.outline}
          strokeWidth="1.9"
        />
        <path
          d="M6.4 5.4h5.5"
          stroke={theme.id === 'manga' ? '#111111' : '#ffffff'}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeOpacity="0.65"
        />
        {renderInnerGlyph(iconKind, colors.glyph)}
      </svg>
    );
  }

  // 3. 3D Interlocking Toy Brick
  if (arch === 'toy') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="6.2"
          y="1.6"
          width="4.4"
          height="3.2"
          rx="1"
          fill={colors.base}
          stroke="#162033"
          strokeWidth="1.4"
        />
        <rect
          x="13.4"
          y="1.6"
          width="4.4"
          height="3.2"
          rx="1"
          fill={colors.base}
          stroke="#162033"
          strokeWidth="1.4"
        />
        <rect
          x="3.6"
          y="4.4"
          width="16.8"
          height="17.6"
          rx="3.8"
          fill="#1e3a8a"
          stroke="#162033"
          strokeWidth="1.6"
        />
        <rect x="4.4" y="5.1" width="15.2" height="14.2" rx="3" fill={colors.base} />
        <rect
          x="6.6"
          y="6.8"
          width="7.2"
          height="1.6"
          rx="0.8"
          fill="#ffffff"
          fillOpacity="0.55"
        />
        {renderInnerGlyph(iconKind, '#ffffff')}
      </svg>
    );
  }

  // 4. Soft Clay Cushion & Sweet Candy Sticker
  if (arch === 'clay' || arch === 'candy') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="3.5"
          y="3.8"
          width="17"
          height="18.2"
          rx="6"
          fill={arch === 'candy' ? '#f4a7c5' : colors.base}
          fillOpacity={arch === 'candy' ? 0.9 : 0.32}
        />
        <rect
          x="3.5"
          y="2.4"
          width="17"
          height="18.4"
          rx="6"
          fill={colors.base}
          stroke={arch === 'candy' ? '#ffffff' : colors.fold}
          strokeWidth={arch === 'candy' ? '1.6' : '1'}
        />
        {arch === 'candy' ? (
          <rect
            x="5.3"
            y="4.2"
            width="13.4"
            height="14.8"
            rx="4.4"
            stroke="#ffffff"
            strokeWidth="1.1"
            strokeDasharray="2.2 1.8"
            strokeOpacity="0.85"
          />
        ) : (
          <path
            d="M7.2 5.6c1.6-1.1 4.2-1.4 7.4-1"
            stroke="#ffffff"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeOpacity="0.6"
          />
        )}
        {renderInnerGlyph(iconKind, '#ffffff')}
      </svg>
    );
  }

  // 5. Cyberpunk / Mecha / Synthwave Chamfered Neon Holo-Card
  if (arch === 'cyber' || arch === 'synthwave') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M4.2 2.4H15.4L19.8 6.8V21.6H8.2L4.2 17.6V2.4Z"
          fill={colors.base}
          stroke={colors.outline}
          strokeWidth="1.65"
        />
        <path
          d="M15.2 2.4V7H19.8"
          stroke={colors.fold}
          strokeWidth="1.4"
        />
        <path d="M4.2 7.2V2.4H9" stroke={colors.fold} strokeWidth="2" />
        {renderInnerGlyph(iconKind, colors.glyph)}
      </svg>
    );
  }

  // 6. Matrix & Amber CRT Phosphor Terminal Cartridge
  if (arch === 'terminal') {
    const rx = theme.id === 'crt' ? 2.5 : 0;
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="3.8"
          y="2.4"
          width="16.4"
          height="19.2"
          rx={rx}
          fill={colors.base}
          stroke={colors.outline}
          strokeWidth="1.65"
        />
        <path d="M6.2 6h5.2" stroke={colors.fold} strokeWidth="1.6" />
        <rect x="15.4" y="5.2" width="2.2" height="1.6" fill={colors.fold} />
        {renderInnerGlyph(iconKind, colors.glyph)}
      </svg>
    );
  }

  // 7. Classic Windows 98 Pixel Document Sheet
  if (arch === 'win98') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        shapeRendering="crispEdges"
        className={className}
        aria-hidden="true"
      >
        <rect x="5" y="3.5" width="15.5" height="18.5" fill="#000000" />
        <rect
          x="3.8"
          y="2.3"
          width="15.6"
          height="18.6"
          fill="#ffffff"
          stroke="#404040"
          strokeWidth="1.5"
        />
        <rect x="5.2" y="3.8" width="12.8" height="4.2" fill={colors.base} />
        {renderInnerGlyph(iconKind, colors.base)}
      </svg>
    );
  }

  // 8. Architectural Cyanotype Blueprint Plate
  if (arch === 'blueprint') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="3.8"
          y="2.4"
          width="16.4"
          height="19.2"
          fill={colors.base}
          stroke={colors.outline}
          strokeWidth="1.6"
        />
        <path
          d="M3.8 6.2h3M7.4 2.4v3M17.2 6.2h3M16.6 2.4v3"
          stroke={colors.fold}
          strokeWidth="1.2"
        />
        {renderInnerGlyph(iconKind, colors.glyph)}
      </svg>
    );
  }

  // 9. Grid Notebook & Vintage Editorial (Typewriter / Newspaper / Cinnabar Scroll)
  if (arch === 'notebook' || arch === 'editorial') {
    const isDashed = arch === 'notebook';
    const stampColor = theme.id === 'scroll' ? '#a82c1c' : colors.base;
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="3.8"
          y="2.4"
          width="16.4"
          height="19.2"
          rx={isDashed ? 2.5 : 0.8}
          fill="#fbf8f1"
          stroke={isDashed ? '#8c8370' : stampColor}
          strokeWidth={isDashed ? '1.5' : '1.7'}
          strokeDasharray={isDashed ? '2.6 1.8' : undefined}
        />
        <rect
          x="5.4"
          y="4.2"
          width="13.2"
          height="3.4"
          rx={isDashed ? 1 : 0}
          fill={stampColor}
        />
        {renderInnerGlyph(iconKind, stampColor)}
      </svg>
    );
  }

  // 10. Spatial Hologram Glass Card
  if (arch === 'glass') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="3.8"
          y="2.4"
          width="16.4"
          height="19.2"
          rx="4.5"
          fill={colors.fold}
          fillOpacity="0.45"
          stroke={colors.base}
          strokeWidth="1.4"
        />
        <path
          d="M5.5 8.5 11.5 3.2h4L5.5 13V8.5Z"
          fill="#ffffff"
          fillOpacity="0.7"
        />
        {renderInnerGlyph(iconKind, colors.base)}
      </svg>
    );
  }

  // 11. Default Minimalist Core Themes (4 Baseline Writing Themes)
  if (iconKind === 'epub') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M6.2 3h11.3A1.5 1.5 0 0 1 19 4.5v15a1.5 1.5 0 0 1-1.5 1.5H6.2A2.2 2.2 0 0 1 4 18.8V5.2A2.2 2.2 0 0 1 6.2 3Z"
          fill={colors.base}
        />
        <path
          d="M7.5 3v18"
          stroke={colors.fold}
          strokeWidth="1.3"
          strokeOpacity="0.85"
        />
        {renderInnerGlyph('epub', '#FFFFFF')}
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M5.5 2.5h8.2L19.5 8.3V20a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 20V4a1.5 1.5 0 0 1 1.5-1.5Z"
        fill={colors.base}
      />
      <path
        d="M13.7 2.5v4.3a1.5 1.5 0 0 0 1.5 1.5h4.3L13.7 2.5Z"
        fill={colors.fold}
      />
      {renderInnerGlyph(iconKind, '#FFFFFF')}
    </svg>
  );
};
