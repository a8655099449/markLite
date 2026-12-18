import React from 'react';
import type { DocKind } from '../types/editor';
import { detectDocKindFromName, isStructuredTextFileName } from '../utils/docType';

interface FileTypeIconProps {
  kind?: DocKind;
  fileName?: string;
  className?: string;
}

/**
 * Colorful vector SVG icon distinguishing Markdown, Word (.docx), Spreadsheet (.xlsx/.csv),
 * EPUB (.epub), PDF (.pdf), Config/Log (.json/.yaml/.toml/.log), and Image files.
 */
export const FileTypeIcon: React.FC<FileTypeIconProps> = ({
  kind,
  fileName,
  className = 'w-4 h-4 shrink-0',
}) => {
  const resolvedKind = kind ?? detectDocKindFromName(fileName);

  if (resolvedKind === 'docx') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M5.5 2.5h8.2L19.5 8.3V20a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 20V4a1.5 1.5 0 0 1 1.5-1.5Z"
          fill="#2563EB"
        />
        <path d="M13.7 2.5v4.3a1.5 1.5 0 0 0 1.5 1.5h4.3L13.7 2.5Z" fill="#93C5FD" />
        <path
          d="M6.6 11.1h1.55l1.05 4.45 1.2-4.45h1.35l1.2 4.45 1.05-4.45h1.55l-1.85 6.8h-1.45l-1.15-4.2-1.15 4.2H8.45l-1.85-6.8Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (resolvedKind === 'sheet') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M5.5 2.5h8.2L19.5 8.3V20a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 20V4a1.5 1.5 0 0 1 1.5-1.5Z"
          fill="#15803D"
        />
        <path d="M13.7 2.5v4.3a1.5 1.5 0 0 0 1.5 1.5h4.3L13.7 2.5Z" fill="#86EFAC" />
        <rect
          x="6.5"
          y="10.8"
          width="10.6"
          height="7.2"
          rx="0.9"
          stroke="#FFFFFF"
          strokeWidth="1.3"
        />
        <path
          d="M6.5 14.4h10.6M11.8 10.8V18"
          stroke="#FFFFFF"
          strokeWidth="1.2"
        />
      </svg>
    );
  }

  if (resolvedKind === 'epub') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M6.2 3h11.3A1.5 1.5 0 0 1 19 4.5v15a1.5 1.5 0 0 1-1.5 1.5H6.2A2.2 2.2 0 0 1 4 18.8V5.2A2.2 2.2 0 0 1 6.2 3Z"
          fill="#D97706"
        />
        <path d="M7.5 3v18" stroke="#FDE68A" strokeWidth="1.3" strokeOpacity="0.85" />
        <path
          d="M10.5 8h5.2M10.5 11.2h5.2M10.5 14.4h3.4"
          stroke="#FFFFFF"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (resolvedKind === 'pdf') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M5.5 2.5h8.2L19.5 8.3V20a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 20V4a1.5 1.5 0 0 1 1.5-1.5Z"
          fill="#DC2626"
        />
        <path d="M13.7 2.5v4.3a1.5 1.5 0 0 0 1.5 1.5h4.3L13.7 2.5Z" fill="#FCA5A5" />
        <rect x="5.4" y="11.4" width="13.2" height="6.2" rx="1.2" fill="#FFFFFF" fillOpacity="0.95" />
        <path
          d="M7.1 16.2v-3.4h1.35c.72 0 1.15.4 1.15 1.05 0 .66-.43 1.07-1.15 1.07h-.58v1.28H7.1Zm.77-1.92h.52c.3 0 .48-.15.48-.43 0-.27-.18-.42-.48-.42h-.52v.85Zm2.38 1.92v-3.4h1.2c1.03 0 1.66.62 1.66 1.7s-.63 1.7-1.66 1.7h-1.2Zm.77-.64h.41c.57 0 .9-.38.9-1.06 0-.68-.33-1.06-.9-1.06h-.41v2.12Zm2.84.64v-3.4h2.2v.64h-1.43v.76h1.24v.62h-1.24v1.38h-.77Z"
          fill="#DC2626"
        />
      </svg>
    );
  }

  if (resolvedKind === 'image') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M5.5 2.5h8.2L19.5 8.3V20a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 20V4a1.5 1.5 0 0 1 1.5-1.5Z"
          fill="#059669"
        />
        <path d="M13.7 2.5v4.3a1.5 1.5 0 0 0 1.5 1.5h4.3L13.7 2.5Z" fill="#A7F3D0" />
        <circle cx="9.2" cy="11.2" r="1.45" fill="#FFFFFF" />
        <path
          d="M6.3 18.1 10.1 13.8l2.5 2.7 1.8-2 3.3 3.6H6.3Z"
          fill="#FFFFFF"
          fillOpacity="0.95"
        />
      </svg>
    );
  }

  if (isStructuredTextFileName(fileName)) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M5.5 2.5h8.2L19.5 8.3V20a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 20V4a1.5 1.5 0 0 1 1.5-1.5Z"
          fill="#475569"
        />
        <path d="M13.7 2.5v4.3a1.5 1.5 0 0 0 1.5 1.5h4.3L13.7 2.5Z" fill="#CBD5E1" />
        <path
          d="M9.6 11.8 7.5 14l2.1 2.2M14.4 11.8l2.1 2.2-2.1 2.2M12.6 11.2l-1.3 5.6"
          stroke="#FFFFFF"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M5.5 2.5h8.2L19.5 8.3V20a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 20V4a1.5 1.5 0 0 1 1.5-1.5Z"
        fill="#0EA5E9"
      />
      <path d="M13.7 2.5v4.3a1.5 1.5 0 0 0 1.5 1.5h4.3L13.7 2.5Z" fill="#BAE6FD" />
      <path
        d="M6.9 16.9v-5.6h1.45l1.65 2.35 1.65-2.35h1.45v5.6h-1.4v-3.4l-1.7 2.38-1.7-2.38v3.4H6.9Zm9.1-2.5v-3.1h1.3v3.1h1.15l-1.8 2.5-1.8-2.5H16Z"
        fill="#FFFFFF"
      />
    </svg>
  );
};
