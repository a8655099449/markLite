export type DiffLineKind = 'context' | 'add' | 'remove' | 'hunk';

export interface DiffLineItem {
  kind: DiffLineKind;
  text: string;
  oldLineNo: number | null;
  newLineNo: number | null;
}

export interface LineDiffResult {
  added: number;
  removed: number;
  unchanged: number;
  truncated: boolean;
  lines: DiffLineItem[];
}

const MAX_LCS_CELLS = 400_000;

/**
 * Computes a zero-dependency line-level LCS diff with optional context collapsing.
 * Falls back cleanly to a prefix/suffix + replacement view for very large files so
 * the browser UI never stalls.
 */
export function computeLcsLineDiff(
  oldText: string,
  newText: string,
  options?: { contextLines?: number; maxLines?: number }
): LineDiffResult {
  const contextLines = options?.contextLines ?? 2;
  const maxLines = options?.maxLines ?? 400;

  const oldLines = oldText.replace(/\r\n/g, '\n').split('\n');
  const newLines = newText.replace(/\r\n/g, '\n').split('\n');

  // Fast common prefix / suffix trim to shrink LCS DP table drastically
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (
    oldEnd > prefix &&
    newEnd > prefix &&
    oldLines[oldEnd - 1] === newLines[newEnd - 1]
  ) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  const raw: DiffLineItem[] = [];
  for (let i = 0; i < prefix; i++) {
    raw.push({ kind: 'context', text: oldLines[i], oldLineNo: i + 1, newLineNo: i + 1 });
  }

  const midOld = oldLines.slice(prefix, oldEnd);
  const midNew = newLines.slice(prefix, newEnd);
  const m = midOld.length;
  const n = midNew.length;

  let added = 0;
  let removed = 0;
  let unchanged = prefix + (oldLines.length - oldEnd);
  let truncated = false;

  if (m === 0 && n === 0) {
    // Identical files
  } else if (m * n <= MAX_LCS_CELLS) {
    // Exact Myers/LCS DP table using Uint32Array for compact memory
    const width = n + 1;
    const dp = new Uint32Array((m + 1) * width);
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midOld[i] === midNew[j]) {
          dp[i * width + j] = dp[(i + 1) * width + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * width + j];
          const right = dp[i * width + (j + 1)];
          dp[i * width + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m || j < n) {
      if (i < m && j < n && midOld[i] === midNew[j]) {
        raw.push({
          kind: 'context',
          text: midOld[i],
          oldLineNo: prefix + i + 1,
          newLineNo: prefix + j + 1,
        });
        unchanged += 1;
        i += 1;
        j += 1;
      } else if (
        i < m &&
        (j === n || dp[(i + 1) * width + j] >= dp[i * width + (j + 1)])
      ) {
        raw.push({
          kind: 'remove',
          text: midOld[i],
          oldLineNo: prefix + i + 1,
          newLineNo: null,
        });
        removed += 1;
        i += 1;
      } else {
        raw.push({
          kind: 'add',
          text: midNew[j],
          oldLineNo: null,
          newLineNo: prefix + j + 1,
        });
        added += 1;
        j += 1;
      }
    }
  } else {
    truncated = true;
    for (let i = 0; i < m; i++) {
      raw.push({
        kind: 'remove',
        text: midOld[i],
        oldLineNo: prefix + i + 1,
        newLineNo: null,
      });
      removed += 1;
    }
    for (let j = 0; j < n; j++) {
      raw.push({
        kind: 'add',
        text: midNew[j],
        oldLineNo: null,
        newLineNo: prefix + j + 1,
      });
      added += 1;
    }
  }

  for (let i = oldEnd, j = newEnd; i < oldLines.length; i++, j++) {
    raw.push({ kind: 'context', text: oldLines[i], oldLineNo: i + 1, newLineNo: j + 1 });
  }

  // Collapse unchanged context outside window around changes
  const changedIndices: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i].kind === 'add' || raw[i].kind === 'remove') {
      changedIndices.push(i);
    }
  }

  if (changedIndices.length === 0) {
    return {
      added: 0,
      removed: 0,
      unchanged,
      truncated,
      lines: [],
    };
  }

  const keep = new Uint8Array(raw.length);
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(raw.length - 1, idx + contextLines);
    for (let k = start; k <= end; k++) keep[k] = 1;
  }

  const collapsed: DiffLineItem[] = [];
  let skipping = false;
  for (let i = 0; i < raw.length; i++) {
    if (keep[i]) {
      skipping = false;
      collapsed.push(raw[i]);
      if (collapsed.length >= maxLines) {
        truncated = true;
        break;
      }
    } else if (!skipping) {
      skipping = true;
      collapsed.push({
        kind: 'hunk',
        text: '...',
        oldLineNo: null,
        newLineNo: null,
      });
    }
  }

  return {
    added,
    removed,
    unchanged,
    truncated,
    lines: collapsed,
  };
}
