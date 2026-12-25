import React, { useMemo, useSyncExternalStore } from 'react';
import {
  AlertCircle as RawAlertCircle,
  AlertTriangle as RawAlertTriangle,
  AlignCenter as RawAlignCenter,
  AlignJustify as RawAlignJustify,
  AlignLeft as RawAlignLeft,
  AlignRight as RawAlignRight,
  ArrowDown as RawArrowDown,
  ArrowUp as RawArrowUp,
  ArrowUpRight as RawArrowUpRight,
  Bold as RawBold,
  BookOpen as RawBookOpen,
  Camera as RawCamera,
  CaseSensitive as RawCaseSensitive,
  Check as RawCheck,
  CheckCircle2 as RawCheckCircle2,
  CheckSquare as RawCheckSquare,
  ChevronDown as RawChevronDown,
  ChevronLeft as RawChevronLeft,
  ChevronRight as RawChevronRight,
  ClipboardPaste as RawClipboardPaste,
  Clock as RawClock,
  CloudDownload as RawCloudDownload,
  CloudUpload as RawCloudUpload,
  Code2 as RawCode2,
  Command as RawCommand,
  Copy as RawCopy,
  Crop as RawCrop,
  Download as RawDownload,
  Eraser as RawEraser,
  ExternalLink as RawExternalLink,
  Eye as RawEye,
  FileArchive as RawFileArchive,
  FileCode as RawFileCode,
  FileDown as RawFileDown,
  FileOutput as RawFileOutput,
  FileText as RawFileText,
  FlipHorizontal2 as RawFlipHorizontal2,
  FolderOpen as RawFolderOpen,
  GitBranch as RawGitBranch,
  Globe as RawGlobe,
  Heading1 as RawHeading1,
  Heading2 as RawHeading2,
  Heading3 as RawHeading3,
  Highlighter as RawHighlighter,
  History as RawHistory,
  Image as RawImage,
  ImageOff as RawImageOff,
  Indent as RawIndent,
  Info as RawInfo,
  Italic as RawItalic,
  Keyboard as RawKeyboard,
  Lightbulb as RawLightbulb,
  Link2 as RawLink2,
  List as RawList,
  ListOrdered as RawListOrdered,
  ListTree as RawListTree,
  Lock as RawLock,
  Maximize2 as RawMaximize2,
  MessageSquare as RawMessageSquare,
  MessageSquarePlus as RawMessageSquarePlus,
  MessageSquareShare as RawMessageSquareShare,
  Minimize2 as RawMinimize2,
  Minus as RawMinus,
  OctagonAlert as RawOctagonAlert,
  Paintbrush as RawPaintbrush,
  Pencil as RawPencil,
  Pin as RawPin,
  PinOff as RawPinOff,
  Plus as RawPlus,
  Printer as RawPrinter,
  Quote as RawQuote,
  Redo2 as RawRedo2,
  RefreshCw as RawRefreshCw,
  Replace as RawReplace,
  RotateCcw as RawRotateCcw,
  RotateCw as RawRotateCw,
  Save as RawSave,
  Scissors as RawScissors,
  Search as RawSearch,
  Send as RawSend,
  SeparatorHorizontal as RawSeparatorHorizontal,
  SlidersHorizontal as RawSlidersHorizontal,
  Sparkles as RawSparkles,
  Square as RawSquare,
  StretchHorizontal as RawStretchHorizontal,
  Strikethrough as RawStrikethrough,
  Table as RawTable,
  Terminal as RawTerminal,
  Trash2 as RawTrash2,
  Type as RawType,
  Underline as RawUnderline,
  Undo2 as RawUndo2,
  X as RawX,
  ZoomIn as RawZoomIn,
  ZoomOut as RawZoomOut,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react';
import {
  getActiveThemeId,
  subscribeActiveTheme,
} from '../constants/themes';
import type { ThemeId } from '../types/editor';
import {
  adaptLucideNodesToSpec,
  buildStyleIconSpec,
  type IconToneKey,
  type LucideIconNode,
  type StyleIconName,
} from '../utils/styleIconEngine';

export interface ThemedIconProps extends LucideProps {
  active?: boolean;
  themeId?: ThemeId;
}

interface LucideForwardRefLike {
  render?: (
    props: Record<string, unknown>,
    ref: unknown
  ) => { props?: { iconNode?: LucideIconNode } } | null;
}

function extractLucideIconNode(RawIcon: LucideIcon): LucideIconNode | null {
  try {
    const fn = (RawIcon as unknown as LucideForwardRefLike).render;
    if (typeof fn === 'function') {
      const el = fn({}, null);
      if (el?.props?.iconNode && Array.isArray(el.props.iconNode)) {
        return el.props.iconNode;
      }
    }
  } catch {
    // Fallback to raw Lucide component if shape changes
  }
  return null;
}

function wrapLucideIcon(
  RawIcon: LucideIcon,
  toneKey: IconToneKey,
  opts?: { coreName?: StyleIconName; isFolder?: boolean }
): React.FC<ThemedIconProps> {
  let cachedNodes: LucideIconNode | null | undefined;
  const specCache = new Map<string, ReturnType<typeof buildStyleIconSpec> | null>();

  const Wrapped: React.FC<ThemedIconProps> = React.memo(({
    size,
    className,
    active = false,
    themeId,
    color,
    strokeWidth: _strokeWidth,
    absoluteStrokeWidth: _absoluteStrokeWidth,
    style,
    ...rest
  }) => {
    const activeThemeId = useSyncExternalStore(
      subscribeActiveTheme,
      getActiveThemeId,
      () => 'pure' as ThemeId
    );
    const resolvedThemeId = themeId ?? activeThemeId;

    const spec = useMemo(() => {
      const cacheKey = `${resolvedThemeId}|${active ? 1 : 0}`;
      if (specCache.has(cacheKey)) {
        return specCache.get(cacheKey) ?? null;
      }
      if (cachedNodes === undefined) {
        cachedNodes = extractLucideIconNode(RawIcon);
      }
      const computed = opts?.coreName
        ? buildStyleIconSpec(opts.coreName, resolvedThemeId, active)
        : cachedNodes
          ? adaptLucideNodesToSpec(
              cachedNodes,
              resolvedThemeId,
              toneKey,
              active,
              opts?.isFolder ?? false
            )
          : null;
      if (specCache.size > 24) {
        specCache.clear();
      }
      specCache.set(cacheKey, computed);
      return computed;
    }, [resolvedThemeId, active]);

    if (!spec) {
      return <RawIcon size={size} className={className} color={color} style={style} {...rest} />;
    }

    const dimProps =
      size !== undefined ? { width: size, height: size } : undefined;
    const mergedStyle = color ? { ...style, color } : style;

    return (
      <svg
        viewBox={spec.viewBox}
        fill="none"
        shapeRendering={spec.shapeRendering}
        className={className}
        style={mergedStyle}
        data-themed-icon="1"
        {...dimProps}
        {...rest}
      >
        {spec.elements.map((el, idx) => {
          const Tag = el.tag;
          return <Tag key={idx} {...el.attrs} />;
        })}
      </svg>
    );
  });

  Wrapped.displayName = `Themed(${RawIcon.displayName || 'Icon'})`;
  return Wrapped;
}

// All 89 app-wide icons wrapped with semantic tones & archetype adaptation
export const AlertCircle = wrapLucideIcon(RawAlertCircle, 'rose');
export const AlertTriangle = wrapLucideIcon(RawAlertTriangle, 'amber');
export const AlignCenter = wrapLucideIcon(RawAlignCenter, 'slate');
export const AlignJustify = wrapLucideIcon(RawAlignJustify, 'slate');
export const AlignLeft = wrapLucideIcon(RawAlignLeft, 'slate');
export const AlignRight = wrapLucideIcon(RawAlignRight, 'slate');
export const ArrowDown = wrapLucideIcon(RawArrowDown, 'slate');
export const ArrowUp = wrapLucideIcon(RawArrowUp, 'slate');
export const ArrowUpRight = wrapLucideIcon(RawArrowUpRight, 'indigo');
export const Bold = wrapLucideIcon(RawBold, 'slate');
export const BookOpen = wrapLucideIcon(RawBookOpen, 'amber');
export const Camera = wrapLucideIcon(RawCamera, 'violet');
export const CaseSensitive = wrapLucideIcon(RawCaseSensitive, 'indigo');
export const Check = wrapLucideIcon(RawCheck, 'emerald');
export const CheckCircle2 = wrapLucideIcon(RawCheckCircle2, 'emerald');
export const CheckSquare = wrapLucideIcon(RawCheckSquare, 'emerald');
export const ChevronDown = wrapLucideIcon(RawChevronDown, 'slate');
export const ChevronLeft = wrapLucideIcon(RawChevronLeft, 'slate');
export const ChevronRight = wrapLucideIcon(RawChevronRight, 'slate');
export const ClipboardPaste = wrapLucideIcon(RawClipboardPaste, 'sky');
export const Clock = wrapLucideIcon(RawClock, 'orange', { coreName: 'clock' });
export const CloudDownload = wrapLucideIcon(RawCloudDownload, 'sky');
export const CloudUpload = wrapLucideIcon(RawCloudUpload, 'sky');
export const Code2 = wrapLucideIcon(RawCode2, 'violet', { coreName: 'source' });
export const Command = wrapLucideIcon(RawCommand, 'indigo');
export const Copy = wrapLucideIcon(RawCopy, 'sky');
export const Crop = wrapLucideIcon(RawCrop, 'orange');
export const Download = wrapLucideIcon(RawDownload, 'emerald');
export const Eraser = wrapLucideIcon(RawEraser, 'rose');
export const ExternalLink = wrapLucideIcon(RawExternalLink, 'indigo');
export const Eye = wrapLucideIcon(RawEye, 'sky', { coreName: 'preview' });
export const FileArchive = wrapLucideIcon(RawFileArchive, 'orange');
export const FileCode = wrapLucideIcon(RawFileCode, 'violet');
export const FileDown = wrapLucideIcon(RawFileDown, 'emerald');
export const FileOutput = wrapLucideIcon(RawFileOutput, 'sky');
export const FileText = wrapLucideIcon(RawFileText, 'sky');
export const FlipHorizontal2 = wrapLucideIcon(RawFlipHorizontal2, 'indigo');
export const FolderOpen = wrapLucideIcon(RawFolderOpen, 'amber', {
  coreName: 'folder-open',
  isFolder: true,
});
export const GitBranch = wrapLucideIcon(RawGitBranch, 'violet');
export const Globe = wrapLucideIcon(RawGlobe, 'sky');
export const Heading1 = wrapLucideIcon(RawHeading1, 'indigo');
export const Heading2 = wrapLucideIcon(RawHeading2, 'indigo');
export const Heading3 = wrapLucideIcon(RawHeading3, 'indigo');
export const Highlighter = wrapLucideIcon(RawHighlighter, 'amber');
export const History = wrapLucideIcon(RawHistory, 'orange', { coreName: 'history' });
export const Image = wrapLucideIcon(RawImage, 'emerald');
export const ImageOff = wrapLucideIcon(RawImageOff, 'rose');
export const Indent = wrapLucideIcon(RawIndent, 'slate');
export const Info = wrapLucideIcon(RawInfo, 'indigo', { coreName: 'about' });
export const Italic = wrapLucideIcon(RawItalic, 'slate');
export const Keyboard = wrapLucideIcon(RawKeyboard, 'indigo');
export const Lightbulb = wrapLucideIcon(RawLightbulb, 'amber');
export const Link2 = wrapLucideIcon(RawLink2, 'sky');
export const List = wrapLucideIcon(RawList, 'slate');
export const ListOrdered = wrapLucideIcon(RawListOrdered, 'slate');
export const ListTree = wrapLucideIcon(RawListTree, 'emerald', { coreName: 'outline' });
export const Lock = wrapLucideIcon(RawLock, 'amber');
export const Maximize2 = wrapLucideIcon(RawMaximize2, 'indigo');
export const MessageSquare = wrapLucideIcon(RawMessageSquare, 'amber');
export const MessageSquarePlus = wrapLucideIcon(RawMessageSquarePlus, 'amber');
export const MessageSquareShare = wrapLucideIcon(RawMessageSquareShare, 'emerald');
export const Minimize2 = wrapLucideIcon(RawMinimize2, 'indigo');
export const Minus = wrapLucideIcon(RawMinus, 'slate');
export const OctagonAlert = wrapLucideIcon(RawOctagonAlert, 'rose');
export const Paintbrush = wrapLucideIcon(RawPaintbrush, 'rose');
export const Pencil = wrapLucideIcon(RawPencil, 'orange', { coreName: 'editor' });
export const Pin = wrapLucideIcon(RawPin, 'amber');
export const PinOff = wrapLucideIcon(RawPinOff, 'slate');
export const Plus = wrapLucideIcon(RawPlus, 'emerald', { coreName: 'plus' });
export const Printer = wrapLucideIcon(RawPrinter, 'slate');
export const Quote = wrapLucideIcon(RawQuote, 'violet');
export const Redo2 = wrapLucideIcon(RawRedo2, 'sky');
export const RefreshCw = wrapLucideIcon(RawRefreshCw, 'sky');
export const Replace = wrapLucideIcon(RawReplace, 'orange');
export const RotateCcw = wrapLucideIcon(RawRotateCcw, 'sky');
export const RotateCw = wrapLucideIcon(RawRotateCw, 'sky');
export const Save = wrapLucideIcon(RawSave, 'emerald');
export const Scissors = wrapLucideIcon(RawScissors, 'orange');
export const Search = wrapLucideIcon(RawSearch, 'sky', { coreName: 'search' });
export const Send = wrapLucideIcon(RawSend, 'indigo');
export const SeparatorHorizontal = wrapLucideIcon(RawSeparatorHorizontal, 'slate');
export const SlidersHorizontal = wrapLucideIcon(RawSlidersHorizontal, 'indigo');
export const Sparkles = wrapLucideIcon(RawSparkles, 'violet');
export const Square = wrapLucideIcon(RawSquare, 'slate');
export const StretchHorizontal = wrapLucideIcon(RawStretchHorizontal, 'indigo');
export const Strikethrough = wrapLucideIcon(RawStrikethrough, 'slate');
export const Table = wrapLucideIcon(RawTable, 'emerald');
export const Terminal = wrapLucideIcon(RawTerminal, 'emerald');
export const Trash2 = wrapLucideIcon(RawTrash2, 'rose', { coreName: 'trash' });
export const Type = wrapLucideIcon(RawType, 'indigo');
export const Underline = wrapLucideIcon(RawUnderline, 'slate');
export const Undo2 = wrapLucideIcon(RawUndo2, 'sky');
export const X = wrapLucideIcon(RawX, 'slate');
export const ZoomIn = wrapLucideIcon(RawZoomIn, 'sky');
export const ZoomOut = wrapLucideIcon(RawZoomOut, 'sky');
