import React, { useSyncExternalStore } from 'react';
import {
  getActiveThemeId,
  getThemeById,
  subscribeActiveTheme,
} from '../constants/themes';
import type { DocKind, ThemeId } from '../types/editor';
import { detectDocKindFromName, isStructuredTextFileName } from '../utils/docType';
import { getArchetypeLinearProfile } from '../utils/styleIconEngine';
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

function renderLinearInnerGlyph(
  kind: NormalizedFileIconKind,
  color: string,
  linecap: 'round' | 'square' | 'butt',
  linejoin: 'round' | 'miter' | 'bevel'
) {
  const sw = 1.35;
  switch (kind) {
    case 'docx':
      return (
        <path
          d="M8.4 11.4h7.2M8.4 14.3h7.2M8.4 17.2h4.6"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap={linecap}
          strokeLinejoin={linejoin}
        />
      );
    case 'sheet':
      return (
        <>
          <rect
            x="8"
            y="11"
            width="8"
            height="6.2"
            rx="0.6"
            stroke={color}
            strokeWidth={sw}
            strokeLinejoin={linejoin}
          />
          <path
            d="M8 14.1h8M12 11v6.2"
            stroke={color}
            strokeWidth={1.15}
            strokeLinecap={linecap}
          />
        </>
      );
    case 'epub':
      return (
        <>
          <path
            d="M8.6 3.5v17"
            stroke={color}
            strokeWidth={1.2}
            strokeOpacity={0.75}
            strokeLinecap={linecap}
          />
          <path
            d="M11.3 11.4h4.4M11.3 14.5h3.2"
            stroke={color}
            strokeWidth={sw}
            strokeLinecap={linecap}
          />
        </>
      );
    case 'pdf':
      return (
        <path
          d="M8.6 17v-5.2h2.1a1.55 1.55 0 0 1 0 3.1H8.6M13.8 11.8V17M13.8 11.8h2.2M13.8 14.4h1.7"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap={linecap}
          strokeLinejoin={linejoin}
        />
      );
    case 'image':
      return (
        <>
          <circle cx="9.8" cy="11.6" r="1.05" stroke={color} strokeWidth={1.25} />
          <polyline
            points="7.6 17.2 10.6 14 12.8 16.1 14.4 14.5 16.6 17.2"
            stroke={color}
            strokeWidth={sw}
            strokeLinecap={linecap}
            strokeLinejoin={linejoin}
          />
        </>
      );
    case 'config':
      return (
        <path
          d="M10.3 11.9 7.9 14.3l2.4 2.4M13.7 11.9l2.4 2.4-2.4 2.4"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap={linecap}
          strokeLinejoin={linejoin}
        />
      );
    default:
      return (
        <path
          d="M8.1 16.8v-4.9l2.2 2.5 2.2-2.5v4.9M15.6 12v4.6m-1.3-1.3 1.3 1.3 1.3-1.3"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap={linecap}
          strokeLinejoin={linejoin}
        />
      );
  }
}

/**
 * Restrained linear SVG document icon.
 * Uses pure outline geometry across all themes, subtly harmonizing stroke weight,
 * corner profile, and muted semantic inner glyph without heavy solid blocks or shadows.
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
  const profile = getArchetypeLinearProfile(theme);
  const arch = theme.style.archetype;

  const isSharp =
    arch === 'pixel' ||
    arch === 'win98' ||
    arch === 'blueprint' ||
    arch === 'terminal' ||
    theme.style.radiusScale === 'none';
  const isChamfer = arch === 'cyber' || arch === 'synthwave';

  const outlineStrokeWidth = Math.min(1.65, Math.max(1.4, profile.strokeWidth - 0.05));

  const pagePath =
    iconKind === 'epub'
      ? isSharp
        ? 'M5 3h14v18H5Z'
        : 'M6.5 3h11A1.5 1.5 0 0 1 19 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3Z'
      : isChamfer
        ? 'M5 3h9.2L19 7.8V21H8.2L5 17.8V3Z'
        : isSharp
          ? 'M5 3h9.2L19 7.8V21H5V3Z'
          : 'M6.5 3h7.7L19 7.8V19.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3Z';

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      shapeRendering={profile.shapeRendering}
      className={className}
      aria-hidden="true"
    >
      <path
        d={pagePath}
        stroke={colors.outline}
        strokeWidth={outlineStrokeWidth}
        strokeLinecap={profile.linecap}
        strokeLinejoin={profile.linejoin}
      />
      {iconKind !== 'epub' && (
        <path
          d="M14 3v4.8h5"
          stroke={colors.outline}
          strokeWidth={outlineStrokeWidth - 0.15}
          strokeLinecap={profile.linecap}
          strokeLinejoin={profile.linejoin}
        />
      )}
      {renderLinearInnerGlyph(
        iconKind,
        colors.glyph,
        profile.linecap,
        profile.linejoin
      )}
    </svg>
  );
};
