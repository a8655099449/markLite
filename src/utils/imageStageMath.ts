/**
 * Pure geometry helpers for ImageViewer viewport fit-scaling & centering.
 */

export function normalizeRotationDeg(rotationDeg: number): number {
  const mod = ((rotationDeg % 360) + 360) % 360;
  return mod;
}

/**
 * Computes the fit-to-stage scale for an image given stage viewport dimensions,
 * natural image dimensions, and rotation angle.
 *
 * Returns `null` when stage or image dimensions are not yet measured (<= 0),
 * allowing callers to defer scaling until ResizeObserver / onLoad fires.
 */
export function computeImageFitScale(
  stageWidth: number,
  stageHeight: number,
  naturalWidth: number,
  naturalHeight: number,
  rotationDeg: number,
  paddingPx: number = 48
): number | null {
  if (
    !Number.isFinite(stageWidth) ||
    !Number.isFinite(stageHeight) ||
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    stageWidth <= 0 ||
    stageHeight <= 0 ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return null;
  }

  const availW = Math.max(40, stageWidth - paddingPx);
  const availH = Math.max(40, stageHeight - paddingPx);
  const rot = normalizeRotationDeg(rotationDeg);
  const swapped = rot % 180 !== 0;
  const effW = swapped ? naturalHeight : naturalWidth;
  const effH = swapped ? naturalWidth : naturalHeight;

  const rawScale = Math.min(1, availW / effW, availH / effH);
  return Math.max(0.01, rawScale);
}
