import React, { useEffect, useState } from 'react';
import { Check, Copy, Trash2, X } from './ThemedIcons';

export interface LightboxImageTarget {
  src: string;
  alt?: string;
}

interface ImageLightboxProps {
  image: LightboxImageTarget | null;
  onClose: () => void;
  onDelete?: () => void;
}

/**
 * Shared full-screen image zoom modal with copy-to-clipboard, actual-size toggle, and optional delete action.
 */
export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  image,
  onClose,
  onDelete,
}) => {
  const [actualSize, setActualSize] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');

  useEffect(() => {
    setActualSize(false);
    setCopyState('idle');
  }, [image?.src]);

  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [image, onClose]);

  if (!image) return null;

  const handleCopyImage = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const img = new Image();
      if (/^https?:/i.test(image.src)) {
        img.crossOrigin = 'anonymous';
      }
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('load failed'));
        img.src = image.src;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas ctx');
      ctx.drawImage(img, 0, 0);
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), 'image/png')
      );
      if (!pngBlob || typeof ClipboardItem === 'undefined') {
        throw new Error('unsupported clipboard');
      }
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': pngBlob }),
      ]);
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 1500);
    } catch {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 2000);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="图片放大预览"
      onClick={onClose}
      className="no-print fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 select-none"
    >
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <button
          type="button"
          onClick={handleCopyImage}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface/90 border border-hairline text-xs text-ink hover:bg-surface cursor-pointer"
        >
          {copyState === 'copied' ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>已复制图片</span>
            </>
          ) : copyState === 'error' ? (
            <span>不支持复制此图</span>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>复制图片</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setActualSize((prev) => !prev);
          }}
          className="px-2.5 py-1.5 rounded-lg bg-surface/90 border border-hairline text-xs text-ink hover:bg-surface cursor-pointer"
        >
          {actualSize ? '适应屏幕' : '实际大小'}
        </button>
        {onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface/90 border border-hairline text-xs text-rose-600 dark:text-rose-400 hover:bg-surface cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>删除图片</span>
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭大图预览"
          className="w-8 h-8 rounded-lg bg-surface/90 border border-hairline text-ink hover:bg-surface flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-full max-h-[85vh] overflow-auto rounded-xl"
      >
        <img
          src={image.src}
          alt={image.alt || ''}
          draggable={false}
          className={
            actualSize
              ? 'max-w-none rounded-xl shadow-2xl select-none'
              : 'max-w-[90vw] max-h-[82vh] object-contain rounded-xl shadow-2xl select-none'
          }
        />
      </div>
      {image.alt && (
        <p className="mt-3 text-xs text-white/80 max-w-lg truncate">
          {image.alt}
        </p>
      )}
    </div>
  );
};
