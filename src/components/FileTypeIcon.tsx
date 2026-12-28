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
  const sw = 1.4;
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
            fill={color}
            fillOpacity={0.12}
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
            strokeWidth={1.3}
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
          <circle
            cx="9.8"
            cy="11.6"
            r="1.15"
            fill={color}
            fillOpacity={0.35}
            stroke={color}
            strokeWidth={1.2}
          />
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
    case 'todo':
      return (
        <>
          <rect
            x="7.6"
            y="10.8"
            width="3.6"
            height="3.6"
            rx="0.9"
            fill={color}
            fillOpacity={0.18}
            stroke={color}
            strokeWidth={1.25}
          />
          <path
            d="m8.6 12.6.8.8 1.4-1.5M12.8 12.6h3.8M8 16.8h8.6"
            stroke={color}
            strokeWidth={sw}
            strokeLinecap={linecap}
            strokeLinejoin={linejoin}
          />
        </>
      );
    case 'diary':
      return (
        <>
          <path
            d="M8.5 10.6h3v5.1l-1.5-1.1-1.5 1.1v-5.1Z"
            fill={color}
            fillOpacity={0.22}
            stroke={color}
            strokeWidth={1.2}
            strokeLinejoin={linejoin}
          />
          <path
            d="M13.2 12.3h3.2M13.2 14.9h2.6M8.5 17.6h7.9"
            stroke={color}
            strokeWidth={sw}
            strokeLinecap={linecap}
            strokeLinejoin={linejoin}
          />
        </>
      );
    case 'apk':
      return (
        <>
          <path
            d="M8.1 16.6a3.9 3.9 0 0 1 7.8 0Z"
            fill={color}
            fillOpacity={0.22}
            stroke={color}
            strokeWidth={1.3}
            strokeLinejoin={linejoin}
          />
          <path
            d="M9.6 12.8 8.6 11.1M14.4 12.8l1-1.7"
            stroke={color}
            strokeWidth={1.25}
            strokeLinecap={linecap}
          />
          <circle cx="10.5" cy="14.9" r="0.6" fill={color} />
          <circle cx="13.5" cy="14.9" r="0.6" fill={color} />
        </>
      );
    case 'ipa':
      return (
        <>
          <path
            d="M12.2 11.8c.1-.9.8-1.6 1.7-1.7-.1.9-.8 1.6-1.7 1.7Z"
            fill={color}
            fillOpacity={0.85}
          />
          <path
            d="M14.8 14.5c0-.9.6-1.5 1-1.8-.5-.7-1.3-1-2.1-.9-.7.1-1.2.4-1.7.4-.5 0-1-.4-1.7-.4-1.3 0-2.5 1.1-2.5 2.9 0 1.9 1.2 3.7 2.4 3.7.6 0 1-.4 1.8-.4.7 0 1.1.4 1.8.4 1 0 1.8-1.1 2.2-2.2-.8-.3-1.2-1-1.2-1.7Z"
            fill={color}
            fillOpacity={0.2}
            stroke={color}
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
        </>
      );
    case 'app':
      return (
        <>
          <path
            d="M12 10.6 15.8 12.6v4.2L12 18.8l-3.8-2v-4.2L12 10.6Z"
            fill={color}
            fillOpacity={0.14}
            stroke={color}
            strokeWidth={1.3}
            strokeLinecap={linecap}
            strokeLinejoin={linejoin}
          />
          <path
            d="M8.3 12.7 12 14.7l3.7-2M12 14.7v4"
            stroke={color}
            strokeWidth={1.2}
            strokeLinecap={linecap}
            strokeLinejoin={linejoin}
          />
        </>
      );
    case 'daily':
      return (
        <>
          <rect
            x="7.6"
            y="10.8"
            width="8.8"
            height="6.8"
            rx="1"
            fill={color}
            fillOpacity={0.14}
            stroke={color}
            strokeWidth={1.25}
          />
          <path
            d="M7.6 13.1h8.8M9.9 9.7v1.7M14.1 9.7v1.7M9.6 15.3h2.4M13.2 15.3h1.4"
            stroke={color}
            strokeWidth={1.2}
            strokeLinecap={linecap}
          />
        </>
      );
    case 'launch':
      return (
        <>
          <rect
            x="7.7"
            y="10.9"
            width="8.6"
            height="6.7"
            rx="1.2"
            fill={color}
            fillOpacity={0.14}
            stroke={color}
            strokeWidth={1.25}
          />
          <path
            d="M10.9 12.6 13.9 14.25 10.9 15.9Z"
            fill={color}
            stroke={color}
            strokeWidth={0.9}
            strokeLinejoin={linejoin}
          />
        </>
      );
    case 'dxf':
      return (
        <>
          <circle
            cx="12"
            cy="14.4"
            r="2.8"
            fill={color}
            fillOpacity={0.16}
            stroke={color}
            strokeWidth={1.3}
          />
          <path
            d="M12 10.4v8M8 14.4h8"
            stroke={color}
            strokeWidth={1.2}
            strokeLinecap={linecap}
          />
        </>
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
 * Refined multi-color linear SVG document icon.
 * Combines a crisp semantic linear page contour, a whisper-light translucent tint wash,
 * a softly tinted dog-ear corner, and subtle theme-archetype details (chamfer, crispEdges,
 * glass sheen, blueprint ticks, notebook stitch) — colorful yet calm and understated.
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
    resolvedKind === 'markdown' && isStructuredTextFileName(fileName),
    fileName
  );
  const colors = resolveStyledFileColors(iconKind, theme);
  const profile = getArchetypeLinearProfile(theme);
  const arch = theme.style.archetype;

  // Dedicated standalone Android robot icon for .apk & Apple/iOS icon for .ipa
  if (iconKind === 'apk') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        shapeRendering={profile.shapeRendering}
        className={className}
        aria-hidden="true"
      >
        <path
          d="M7.5 8.5 5.4 5.2M16.5 8.5l2.1-3.3"
          stroke={colors.outline}
          strokeWidth={1.65}
          strokeLinecap={profile.linecap}
        />
        <path
          d="M4.5 16.5a7.5 7.5 0 0 1 15 0v1.2a1.3 1.3 0 0 1-1.3 1.3H5.8a1.3 1.3 0 0 1-1.3-1.3v-1.2Z"
          fill={colors.base}
          fillOpacity={theme.isDark ? 0.24 : 0.18}
          stroke={colors.outline}
          strokeWidth={1.6}
          strokeLinejoin={profile.linejoin}
        />
        <circle cx="9.2" cy="14.2" r="1.15" fill={colors.glyph} />
        <circle cx="14.8" cy="14.2" r="1.15" fill={colors.glyph} />
      </svg>
    );
  }

  if (iconKind === 'ipa') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        shapeRendering={profile.shapeRendering}
        className={className}
        aria-hidden="true"
      >
        <path
          d="M12.3 7.2c.2-1.8 1.5-3.2 3.3-3.5-.1 1.9-1.5 3.3-3.3 3.5Z"
          fill={colors.base}
          fillOpacity={0.85}
        />
        <path
          d="M17.3 12.7c0-1.9 1.1-3.1 2-3.7-1.1-1.5-2.7-1.9-3.9-1.8-1.5.1-2.6.8-3.4.8-.9 0-2-.8-3.3-.8-2.6 0-5 2.2-5 5.8 0 3.7 2.4 7.4 4.8 7.4 1.1 0 1.9-.7 3.5-.7 1.5 0 2.2.7 3.5.7 2.1 0 3.7-2.2 4.5-4.3-1.7-.7-2.7-2-2.7-3.4Z"
          fill={colors.base}
          fillOpacity={theme.isDark ? 0.24 : 0.18}
          stroke={colors.outline}
          strokeWidth={1.55}
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  const isSharp =
    arch === 'pixel' ||
    arch === 'win98' ||
    arch === 'blueprint' ||
    arch === 'terminal' ||
    theme.style.radiusScale === 'none';
  const isChamfer = arch === 'cyber' || arch === 'synthwave';
  const isPlayful =
    arch === 'cartoon' || arch === 'toy' || arch === 'clay' || arch === 'candy';

  const outlineStrokeWidth = Math.min(1.7, Math.max(1.42, profile.strokeWidth - 0.04));
  const pageFillOpacity = isPlayful ? 0.18 : theme.isDark ? 0.15 : 0.11;
  const foldFillOpacity = isPlayful ? 0.42 : theme.isDark ? 0.34 : 0.36;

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
        fill={colors.base}
        fillOpacity={pageFillOpacity}
        stroke={colors.outline}
        strokeWidth={outlineStrokeWidth}
        strokeLinecap={profile.linecap}
        strokeLinejoin={profile.linejoin}
        strokeDasharray={arch === 'notebook' ? '3.5 1.4' : undefined}
      />
      {iconKind !== 'epub' && (
        <path
          d="M14 3v4.8h5Z"
          fill={colors.fold}
          fillOpacity={foldFillOpacity}
          stroke={colors.outline}
          strokeWidth={outlineStrokeWidth - 0.18}
          strokeLinecap={profile.linecap}
          strokeLinejoin={profile.linejoin}
        />
      )}
      {isChamfer && (
        <path
          d="M5 7V3h4"
          stroke={colors.fold}
          strokeWidth={1.8}
          strokeLinecap="square"
        />
      )}
      {arch === 'glass' && (
        <path
          d="M7.2 8.2L11 4.6"
          stroke="#ffffff"
          strokeOpacity={0.65}
          strokeWidth={1.3}
          strokeLinecap="round"
        />
      )}
      {arch === 'blueprint' && (
        <path
          d="M5 6.4h2M7 3v2"
          stroke={colors.fold}
          strokeWidth={1.15}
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
