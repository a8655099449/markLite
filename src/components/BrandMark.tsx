import React, { useSyncExternalStore } from 'react';
import {
  getActiveThemeId,
  getThemeById,
  subscribeActiveTheme,
} from '../constants/themes';
import type { ThemeId } from '../types/editor';

interface BrandMarkProps {
  className?: string;
  themeId?: ThemeId;
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  className = 'w-5 h-5',
  themeId,
}) => {
  const activeThemeId = useSyncExternalStore(
    subscribeActiveTheme,
    getActiveThemeId,
    () => 'pure' as ThemeId
  );
  const theme = getThemeById(themeId ?? activeThemeId);
  const { palette: p, style } = theme;
  const arch = style.archetype;

  if (arch === 'pixel') {
    const bodyFill = theme.id === 'gameboy' ? '#8bac0f' : p.accent;
    const fg = theme.id === 'gameboy' ? '#0f380f' : '#ffffff';
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        shapeRendering="crispEdges"
        aria-hidden="true"
        className={className}
      >
        <rect x="10" y="10" width="48" height="48" fill={p.strong} />
        <rect x="8" y="4" width="44" height="52" fill={p.strong} />
        <rect x="4" y="8" width="52" height="44" fill={p.strong} />
        <rect x="8" y="8" width="44" height="44" fill={bodyFill} />
        <rect x="8" y="8" width="44" height="4" fill="#ffffff" fillOpacity="0.35" />
        <rect x="8" y="8" width="4" height="44" fill="#ffffff" fillOpacity="0.25" />
        <path
          d="M16 18h6v24h-6V18Zm26 0h6v24h-6V18ZM22 22h4v6h-4v-6Zm14 0h4v6h-4v-6Zm-8 6h6v8h-6v-8Z"
          fill={fg}
        />
      </svg>
    );
  }

  if (arch === 'cartoon') {
    const rx = style.radiusScale === 'none' ? 0 : 14;
    const cardFill =
      theme.id === 'manga'
        ? '#ffffff'
        : theme.id === 'cartoon'
          ? '#fde047'
          : p.accent;
    const glyphFill =
      theme.id === 'manga'
        ? '#111111'
        : theme.id === 'cartoon'
          ? '#0284c7'
          : '#ffffff';
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect x="9" y="9" width="50" height="50" rx={rx} fill={p.strong} />
        <rect
          x="4"
          y="4"
          width="50"
          height="50"
          rx={rx}
          fill={cardFill}
          stroke={p.strong}
          strokeWidth="4.2"
        />
        <circle
          cx="44"
          cy="13"
          r="2.6"
          fill={theme.id === 'manga' ? '#111111' : '#ffffff'}
          fillOpacity="0.85"
        />
        <path
          d="M14 41V17h7.2l7.8 10.5L36.8 17H44v24h-6.8V28.2L29 38.5 20.8 28.2V41H14Z"
          fill={glyphFill}
          stroke={p.strong}
          strokeWidth={theme.id === 'cartoon' ? 2.2 : 0}
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (arch === 'toy') {
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect
          x="13"
          y="3"
          width="14"
          height="9"
          rx="3"
          fill={p.accent}
          stroke="#162033"
          strokeWidth="3"
        />
        <rect
          x="37"
          y="3"
          width="14"
          height="9"
          rx="3"
          fill={p.accent}
          stroke="#162033"
          strokeWidth="3"
        />
        <rect
          x="5"
          y="11"
          width="54"
          height="47"
          rx="12"
          fill="#b91c1c"
          stroke="#162033"
          strokeWidth="3.2"
        />
        <rect x="6.6" y="12.6" width="50.8" height="37" rx="9.5" fill={p.accent} />
        <rect x="12" y="16" width="22" height="4" rx="2" fill="#ffffff" fillOpacity="0.55" />
        <path
          d="M16 44V23h7l9 10.8L41 23h7v21h-6.8V33.2L32 43.2l-9.2-10V44H16Z"
          fill="#ffffff"
        />
      </svg>
    );
  }

  if (arch === 'clay') {
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect x="4" y="5" width="56" height="55" rx="22" fill="#5b21b6" fillOpacity="0.35" />
        <rect x="4" y="4" width="56" height="55" rx="22" fill={p.accent} />
        <path
          d="M15 16c4-4 11-5.5 20-5"
          stroke="#ffffff"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeOpacity="0.55"
        />
        <path
          d="M17 44V21h6.8L32 31.2 40.2 21H47v23h-6.6V31.5L32 41.2l-8.4-9.7V44H17Z"
          fill="#ffffff"
        />
      </svg>
    );
  }

  if (arch === 'candy') {
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect x="5" y="7" width="54" height="53" rx="20" fill="#f4a7c5" />
        <rect
          x="4"
          y="4"
          width="56"
          height="54"
          rx="20"
          fill="#ffffff"
          stroke="#ec6fa1"
          strokeWidth="2.5"
        />
        <rect x="9" y="9" width="46" height="44" rx="15" fill={p.accent} />
        <rect
          x="12"
          y="12"
          width="40"
          height="38"
          rx="12"
          stroke="#ffffff"
          strokeWidth="1.8"
          strokeDasharray="4 3"
          strokeOpacity="0.8"
        />
        <path
          d="M18 42V21h6.4L32 30.5 39.6 21H46v21h-6.2V30.8L32 39.8l-7.8-9V42H18Z"
          fill="#ffffff"
        />
      </svg>
    );
  }

  if (arch === 'cyber') {
    const spark = theme.id === 'cyberpunk' ? '#ff2a85' : p.accent;
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <path
          d="M4 4H48L60 16V60H16L4 48V4Z"
          fill={p.surface}
          stroke={p.strong}
          strokeWidth="3.4"
        />
        <path d="M4 17V4H17M60 47V60H47" stroke={spark} strokeWidth="3.8" />
        <path
          d="M15 44V19h6.6L32 31l10.4-12H49v25h-6.6V29.8L32 41.5 21.6 29.8V44H15Z"
          fill={p.ink}
        />
        <path d="M32 33.5 36 38l-4 6-4-6 4-4.5Z" fill={spark} />
      </svg>
    );
  }

  if (arch === 'synthwave') {
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect
          x="4"
          y="4"
          width="56"
          height="56"
          rx="11"
          fill="#170a2c"
          stroke="#d946ef"
          strokeWidth="3"
        />
        <circle cx="32" cy="29" r="16" fill="#f43f5e" />
        <rect x="12" y="31" width="40" height="2.4" fill="#170a2c" />
        <rect x="12" y="36" width="40" height="3" fill="#170a2c" />
        <path d="M7 46h50" stroke="#22d3ee" strokeWidth="2.4" />
        <path
          d="M16 44V20h6.6L32 31.2 41.4 20H48v24h-6.6V30.4L32 41.2l-9.4-10.8V44H16Z"
          fill="#ffffff"
        />
      </svg>
    );
  }

  if (arch === 'terminal') {
    const rx = theme.id === 'crt' ? 8 : 0;
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect
          x="4"
          y="5"
          width="56"
          height="54"
          rx={rx}
          fill={p.canvas}
          stroke={p.strong}
          strokeWidth="3.4"
        />
        <path
          d="M11 25l8 7-8 7"
          stroke={p.strong}
          strokeWidth="3.4"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
        <path
          d="M23 42V22h5.5L34 30l5.5-8H45v20h-5.2V31L34 39l-5.8-8v11H23Z"
          fill={p.ink}
        />
        <rect x="47" y="38" width="8" height="4.5" fill={p.strong} />
      </svg>
    );
  }

  if (arch === 'win98') {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        shapeRendering="crispEdges"
        aria-hidden="true"
        className={className}
      >
        <rect x="3" y="3" width="58" height="58" fill="#d4d0c8" />
        <path d="M3 60V3h57" stroke="#ffffff" strokeWidth="3" />
        <path d="M60 3v57H3" stroke="#404040" strokeWidth="3" />
        <rect x="7" y="7" width="50" height="12" fill="#000080" />
        <rect x="47" y="9" width="8" height="8" fill="#d4d0c8" />
        <path d="M49 11l4 4m0-4-4 4" stroke="#111111" strokeWidth="1.6" />
        <rect
          x="8"
          y="22"
          width="48"
          height="33"
          fill="#ffffff"
          stroke="#808080"
          strokeWidth="2"
        />
        <path
          d="M17 48V28h6.4L32 38l8.6-10H47v20h-6.2V36.8L32 46.5l-8.8-9.7V48H17Z"
          fill="#000080"
        />
      </svg>
    );
  }

  if (arch === 'glass') {
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect
          x="4"
          y="4"
          width="56"
          height="56"
          rx="18"
          fill="#d8ecff"
          stroke="#7dd3fc"
          strokeWidth="2.5"
        />
        <rect x="8" y="8" width="48" height="48" rx="14" fill="#ffffff" fillOpacity="0.78" />
        <path d="M12 18L26 8h12L12 28V18Z" fill="#ffffff" fillOpacity="0.7" />
        <path
          d="M16 44V20h6.6L32 30.8 41.4 20H48v24h-6.6V30.4L32 40.8l-9.4-10.4V44H16Z"
          fill="#0f2138"
        />
        <path d="M32 32.5 35.6 36.5 32 42.5 28.4 36.5 32 32.5Z" fill="#0284c7" />
      </svg>
    );
  }

  if (arch === 'notebook') {
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect
          x="5"
          y="8"
          width="54"
          height="52"
          rx="9"
          fill="#fffdf7"
          stroke="#8c8370"
          strokeWidth="2.6"
        />
        <rect
          x="9.5"
          y="13"
          width="45"
          height="42.5"
          rx="6"
          stroke="#0f766e"
          strokeWidth="1.8"
          strokeDasharray="4 3"
        />
        <rect x="16" y="3" width="5" height="10" rx="2.5" fill="#0f766e" />
        <rect x="29.5" y="3" width="5" height="10" rx="2.5" fill="#0f766e" />
        <rect x="43" y="3" width="5" height="10" rx="2.5" fill="#0f766e" />
        <path
          d="M17 46V23h6.4L32 33.2 40.6 23H47v23h-6.2V33L32 43l-8.8-10v13H17Z"
          fill="#22201c"
        />
      </svg>
    );
  }

  if (arch === 'blueprint') {
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect
          x="4"
          y="4"
          width="56"
          height="56"
          fill="#104170"
          stroke="#93c5fd"
          strokeWidth="3"
        />
        <rect
          x="10"
          y="10"
          width="44"
          height="44"
          stroke="#f0f7ff"
          strokeWidth="1.2"
          strokeOpacity="0.6"
        />
        <path
          d="M4 14h8M14 4v8M52 14h8M50 4v8M4 50h8M14 52v8M52 50h8M50 52v8"
          stroke="#38bdf8"
          strokeWidth="1.8"
        />
        <path
          d="M16 44V20h6.4L32 31.2 41.6 20H48v24h-6.2V30.4L32 41l-9.8-10.6V44H16Z"
          fill="#f0f7ff"
        />
      </svg>
    );
  }

  if (arch === 'editorial') {
    if (theme.id === 'typewriter') {
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
          <circle cx="32" cy="33" r="27" fill="#44403c" />
          <circle
            cx="32"
            cy="31"
            r="24"
            fill="#faf6ec"
            stroke="#bfb6a4"
            strokeWidth="3.2"
          />
          <circle cx="32" cy="31" r="19.5" stroke="#78716c" strokeWidth="1.3" />
          <path
            d="M18 41V21h6L32 30.8 40 21h6v20h-5.6V29.8L32 39.5l-8.4-9.7V41H18Z"
            fill="#1c1917"
          />
          <circle cx="32" cy="44" r="2.2" fill="#991b1b" />
        </svg>
      );
    }
    const rx = theme.id === 'scroll' ? 6 : 0;
    const sealColor = theme.id === 'scroll' ? '#a82c1c' : '#292724';
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect
          x="4"
          y="4"
          width="56"
          height="56"
          rx={rx}
          fill={p.surface}
          stroke={sealColor}
          strokeWidth="3.5"
        />
        <rect
          x="9.5"
          y="9.5"
          width="45"
          height="45"
          rx={rx > 0 ? 3 : 0}
          stroke={sealColor}
          strokeWidth="1.5"
        />
        <path
          d="M16 44V20h6.6L32 31.2 41.4 20H48v24h-6.4V30.2L32 41l-9.6-10.8V44H16Z"
          fill={sealColor}
        />
      </svg>
    );
  }

  // Minimalist baseline (4 core themes) with accent-tinted nib
  const bg = theme.id === 'obsidian' ? '#1e2128' : '#18181B';
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
      <rect x="3" y="3" width="58" height="58" rx="14" fill={bg} />
      <rect
        x="3.5"
        y="3.5"
        width="57"
        height="57"
        rx="13.5"
        stroke="#FFFFFF"
        strokeOpacity="0.14"
      />
      <path d="M16 44V20h6.6v24H16Zm25.4 0V20H48v24h-6.6Z" fill="#ECEAE2" />
      <path d="M16 20h6.6L32 30.8 41.4 20H48L32 37.8 16 20Z" fill="#FAF9F6" />
      <path d="M32 31.6 35.6 35.6 32 41.8 28.4 35.6 32 31.6Z" fill={p.accent} />
      <circle cx="32" cy="36.1" r="1.15" fill={bg} />
      <rect x="31.55" y="36.8" width="0.9" height="4.8" fill={bg} />
    </svg>
  );
};
