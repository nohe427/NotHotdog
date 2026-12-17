export interface CapturedImage {
  base64: string;
  mimeType: 'image/jpeg';
  previewDataUrl: string;
  thumbnailDataUrl: string;
  width: number;
  height: number;
}

const DEFAULT_MAX_DIMENSION = 1024;
const DEFAULT_QUALITY = 0.85;
const THUMBNAIL_MAX_DIMENSION = 160;
const THUMBNAIL_QUALITY = 0.72;

const ALLOWED_NON_TYPED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.heic',
  '.heif',
  '.avif',
  '.svg',
]);

function normalizeMaxDimension(maxDimension: number | undefined, fallback: number): number {
  if (typeof maxDimension === 'number' && Number.isFinite(maxDimension) && maxDimension > 0) {
    return Math.max(16, Math.round(maxDimension));
  }
  return fallback;
}

function normalizeQuality(quality: number | undefined, fallback: number): number {
  if (typeof quality === 'number' && Number.isFinite(quality)) {
    return Math.min(1, Math.max(0.1, quality));
  }
  return fallback;
}

function computeScaledDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number,
): { width: number; height: number } {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    throw new Error('Image has invalid or zero dimensions.');
  }

  const longestSide = Math.max(sourceWidth, sourceHeight);
  const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;

  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

function encodeCanvasToJpeg(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number,
  quality: number,
): { dataUrl: string; width: number; height: number } {
  const { width, height } = computeScaledDimensions(sourceWidth, sourceHeight, maxDimension);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable in this browser.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Paint a clean light backing so transparent PNG/WebP images convert cleanly to JPEG.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  if (!dataUrl || !dataUrl.startsWith('data:image/jpeg;base64,')) {
    throw new Error('Failed to encode image as JPEG.');
  }

  return { dataUrl, width, height };
}

function renderSourceToCapturedImage(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxDimension?: number,
  quality?: number,
): CapturedImage {
  const resolvedMaxDim = normalizeMaxDimension(maxDimension, DEFAULT_MAX_DIMENSION);
  const resolvedQuality = normalizeQuality(quality, DEFAULT_QUALITY);

  const primary = encodeCanvasToJpeg(
    source,
    sourceWidth,
    sourceHeight,
    resolvedMaxDim,
    resolvedQuality,
  );
  const thumb = encodeCanvasToJpeg(
    source,
    sourceWidth,
    sourceHeight,
    THUMBNAIL_MAX_DIMENSION,
    Math.min(resolvedQuality, THUMBNAIL_QUALITY),
  );

  const commaIndex = primary.dataUrl.indexOf(',');
  if (commaIndex === -1) {
    throw new Error('Failed to extract base64 payload from encoded image.');
  }

  return {
    base64: primary.dataUrl.slice(commaIndex + 1),
    mimeType: 'image/jpeg',
    previewDataUrl: primary.dataUrl,
    thumbnailDataUrl: thumb.dataUrl,
    width: primary.width,
    height: primary.height,
  };
}

function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (width <= 0 || height <= 0) {
        reject(new Error('Image decoded with zero dimensions.'));
        return;
      }
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('Could not decode image. The file may be corrupted or unsupported.'));
    };
    img.src = src;
  });
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('FileReader is unavailable in this environment.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image data.'));
      }
    };
    reader.onerror = () => {
      reject(new Error('Failed to read image file.'));
    };
    reader.readAsDataURL(blob);
  });
}

async function processBlobToCapturedImage(
  blob: Blob,
  maxDimension?: number,
  quality?: number,
): Promise<CapturedImage> {
  let objectUrl: string | null = null;
  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(blob);
      const img = await loadImageFromSrc(objectUrl);
      return renderSourceToCapturedImage(
        img,
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        maxDimension,
        quality,
      );
    }

    const dataUrl = await readBlobAsDataUrl(blob);
    const img = await loadImageFromSrc(dataUrl);
    return renderSourceToCapturedImage(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxDimension,
      quality,
    );
  } finally {
    if (objectUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function hasSupportedImageExtension(filename: string): boolean {
  const dotIndex = filename.lastIndexOf('.');
  if (dotIndex === -1) return false;
  return ALLOWED_NON_TYPED_EXTENSIONS.has(filename.slice(dotIndex).toLowerCase());
}

export async function processImageFile(
  file: File,
  maxDimension = DEFAULT_MAX_DIMENSION,
  quality = DEFAULT_QUALITY,
): Promise<CapturedImage> {
  if (!file) {
    throw new Error('No image file was provided.');
  }
  if (file.size <= 0) {
    throw new Error('The selected image file is empty.');
  }
  if (file.type) {
    if (!file.type.toLowerCase().startsWith('image/')) {
      throw new Error(`Unsupported file type "${file.type}". Please choose an image file.`);
    }
  } else if (file.name && !hasSupportedImageExtension(file.name)) {
    throw new Error(`Unsupported file "${file.name}". Please choose an image file.`);
  }

  return processBlobToCapturedImage(file, maxDimension, quality);
}

export function processVideoFrame(
  video: HTMLVideoElement,
  maxDimension = DEFAULT_MAX_DIMENSION,
  quality = DEFAULT_QUALITY,
): CapturedImage {
  if (!video) {
    throw new Error('Camera video element is unavailable.');
  }
  if (
    (typeof video.readyState === 'number' && video.readyState < 2) ||
    !video.videoWidth ||
    !video.videoHeight
  ) {
    throw new Error('Camera frame is not ready yet. Please wait a moment and try again.');
  }

  return renderSourceToCapturedImage(
    video,
    video.videoWidth,
    video.videoHeight,
    maxDimension,
    quality,
  );
}

export async function processImageUrl(
  url: string,
  maxDimension = DEFAULT_MAX_DIMENSION,
  quality = DEFAULT_QUALITY,
): Promise<CapturedImage> {
  const trimmed = url?.trim();
  if (!trimmed) {
    throw new Error('Image URL is empty.');
  }

  if (trimmed.startsWith('data:')) {
    if (!trimmed.startsWith('data:image/')) {
      throw new Error('Data URL does not contain an image.');
    }
    const img = await loadImageFromSrc(trimmed);
    return renderSourceToCapturedImage(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxDimension,
      quality,
    );
  }

  const response = await fetch(trimmed);
  if (!response.ok) {
    throw new Error(`Failed to load image (HTTP ${response.status}).`);
  }

  const blob = await response.blob();
  if (blob.size <= 0) {
    throw new Error('Loaded image is empty.');
  }
  if (blob.type && !blob.type.toLowerCase().startsWith('image/')) {
    throw new Error(`Expected an image resource, got "${blob.type}".`);
  }

  return processBlobToCapturedImage(blob, maxDimension, quality);
}
