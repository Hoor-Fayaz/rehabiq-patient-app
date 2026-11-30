export interface AspectFillMetrics {
  scaledWidth: number;
  scaledHeight: number;
  offsetX: number;
  offsetY: number;
  scale: number;
}

/**
 * Computes the exact AVLayerVideoGravityResizeAspectFill ("cover") scaling and cropping
 * metrics between the camera frame buffer (e.g., 720x1280 in portrait = 9/16) and the screen viewport.
 */
export function computeAspectFillMetrics(
  viewWidth: number,
  viewHeight: number,
  videoAspectRatio: number = 720 / 1280, // Portrait 9:16
): AspectFillMetrics {
  const viewAspect = viewWidth / Math.max(1, viewHeight);

  let scaledWidth: number;
  let scaledHeight: number;
  let offsetX = 0;
  let offsetY = 0;
  let scale: number;

  if (viewAspect < videoAspectRatio) {
    // View is taller/narrower than video (e.g. iPhone 19.5:9 screen vs 16:9 video)
    // Video is scaled to match view height, and horizontally cropped on left and right
    scale = viewHeight;
    scaledHeight = viewHeight;
    scaledWidth = viewHeight * videoAspectRatio;
    offsetX = (scaledWidth - viewWidth) / 2;
    offsetY = 0;
  } else {
    // View is wider than video
    // Video is scaled to match view width, and vertically cropped on top and bottom
    scale = viewWidth;
    scaledWidth = viewWidth;
    scaledHeight = viewWidth / videoAspectRatio;
    offsetX = 0;
    offsetY = (scaledHeight - viewHeight) / 2;
  }

  return {
    scaledWidth,
    scaledHeight,
    offsetX,
    offsetY,
    scale,
  };
}

/**
 * Maps a normalized [0, 1] video frame coordinate to the exact screen pixel coordinate
 * taking into account aspect-fill cropping.
 */
export function mapVideoToScreen(
  normX: number,
  normY: number,
  viewWidth: number,
  viewHeight: number,
  videoAspectRatio: number = 720 / 1280,
): { x: number; y: number } {
  const metrics = computeAspectFillMetrics(viewWidth, viewHeight, videoAspectRatio);
  return {
    x: normX * metrics.scaledWidth - metrics.offsetX,
    y: normY * metrics.scaledHeight - metrics.offsetY,
  };
}

/**
 * Inverts a screen pixel coordinate (e.g. touch / tap event) into normalized [0, 1] video coordinate
 * taking into account aspect-fill cropping.
 */
export function mapScreenToVideo(
  screenX: number,
  screenY: number,
  viewWidth: number,
  viewHeight: number,
  videoAspectRatio: number = 720 / 1280,
): { normX: number; normY: number } {
  const metrics = computeAspectFillMetrics(viewWidth, viewHeight, videoAspectRatio);
  const normX = Math.max(0, Math.min(1, (screenX + metrics.offsetX) / metrics.scaledWidth));
  const normY = Math.max(0, Math.min(1, (screenY + metrics.offsetY) / metrics.scaledHeight));
  return { normX, normY };
}
