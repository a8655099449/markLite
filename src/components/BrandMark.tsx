import React from 'react';

interface BrandMarkProps {
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect x="3" y="3" width="58" height="58" rx="14" fill="#18181B" />
    <rect
      x="3.5"
      y="3.5"
      width="57"
      height="57"
      rx="13.5"
      stroke="#FFFFFF"
      strokeOpacity="0.1"
    />
    <path d="M16 44V20h6.6v24H16Zm25.4 0V20H48v24h-6.6Z" fill="#ECEAE2" />
    <path d="M16 20h6.6L32 30.8 41.4 20H48L32 37.8 16 20Z" fill="#FAF9F6" />
    <path d="M32 31.6 35.6 35.6 32 41.8 28.4 35.6 32 31.6Z" fill="#3B82F6" />
    <circle cx="32" cy="36.1" r="1.15" fill="#151519" />
    <rect x="31.55" y="36.8" width="0.9" height="4.8" fill="#151519" />
  </svg>
);
