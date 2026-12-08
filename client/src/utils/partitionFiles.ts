import type {
  FileCategory,
  HostFileEntry,
  PartitionBucket,
  PartitionKey,
  SharedFileMetadata,
} from '../types/aether';
import {
  LARGE_FILE_THRESHOLD_BYTES,
  MAX_TRANSFER_BYTES,
  formatBytes,
  generateId,
} from './format';

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'heic',
  'svg',
  'raw',
  'avif',
  'bmp',
  'tiff',
]);

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'mkv',
  'mov',
  'avi',
  'webm',
  'm4v',
  'wmv',
  'flv',
]);

const BROWSER_THUMBNAIL_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'svg',
  'avif',
  'bmp',
]);

export function getFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === fileName.length - 1) return '';
  return fileName.slice(lastDot + 1).toLowerCase();
}

export function detectFileCategory(file: Pick<File, 'name' | 'type'>): {
  category: FileCategory;
  extension: string;
} {
  const extension = getFileExtension(file.name);
  const mime = (file.type || '').toLowerCase();

  if (IMAGE_EXTENSIONS.has(extension) || mime.startsWith('image/')) {
    return { category: 'images', extension };
  }

  if (VIDEO_EXTENSIONS.has(extension) || mime.startsWith('video/')) {
    return { category: 'videos', extension };
  }

  return { category: 'other', extension };
}

/**
 * Generates a compact (<10 KB) client-side thumbnail data URL for supported images
 * without blocking or decoding excessively large files in RAM.
 */
async function generateImageThumbnail(file: File, extension: string): Promise<string | undefined> {
  if (file.size > 120 * 1024 * 1024) return undefined;
  if (!BROWSER_THUMBNAIL_EXTENSIONS.has(extension) && !file.type.startsWith('image/')) {
    return undefined;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      const timeout = window.setTimeout(() => reject(new Error('Thumbnail timeout')), 2500);
      element.onload = () => {
        window.clearTimeout(timeout);
        resolve(element);
      };
      element.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Thumbnail decode error'));
      };
      element.src = objectUrl;
    });

    const maxEdge = 128;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxEdge) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxEdge) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/webp', 0.72);
    if (dataUrl.startsWith('data:image/')) {
      return dataUrl;
    }
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Reads container metadata (resolution & duration) from browser-supported video headers.
 */
async function readVideoMetadata(
  file: File
): Promise<{ width?: number; height?: number; durationSec?: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const result = await new Promise<{ width?: number; height?: number; durationSec?: number }>(
      (resolve) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;

        const cleanup = () => {
          video.removeAttribute('src');
          video.load();
        };

        const timer = window.setTimeout(() => {
          cleanup();
          resolve({});
        }, 2500);

        video.onloadedmetadata = () => {
          window.clearTimeout(timer);
          const width = video.videoWidth || undefined;
          const height = video.videoHeight || undefined;
          const durationSec =
            Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
          cleanup();
          resolve({ width, height, durationSec });
        };

        video.onerror = () => {
          window.clearTimeout(timer);
          cleanup();
          resolve({});
        };

        video.src = objectUrl;
      }
    );
    return result;
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface FileIngestionResult {
  accepted: HostFileEntry[];
  rejected: Array<{ name: string; size: number; reason: string }>;
}

/**
 * Validates new files against the 10 GB individual and session limits,
 * inspects metadata, and prepares HostFileEntry items.
 */
export async function inspectAndValidateFiles(
  incomingFiles: File[],
  existingEntries: HostFileEntry[]
): Promise<FileIngestionResult> {
  const accepted: HostFileEntry[] = [];
  const rejected: Array<{ name: string; size: number; reason: string }> = [];

  let runningTotalBytes = existingEntries.reduce((sum, item) => sum + item.meta.size, 0);
  const existingSignatures = new Set(
    existingEntries.map((entry) => `${entry.meta.name}:${entry.meta.size}:${entry.file.lastModified}`)
  );

  for (const file of incomingFiles) {
    const signature = `${file.name}:${file.size}:${file.lastModified}`;
    if (existingSignatures.has(signature)) {
      rejected.push({
        name: file.name,
        size: file.size,
        reason: 'Already added to this room.',
      });
      continue;
    }

    if (file.size === 0) {
      rejected.push({
        name: file.name,
        size: file.size,
        reason: 'Empty (0 B) files cannot be transferred.',
      });
      continue;
    }

    if (file.size > MAX_TRANSFER_BYTES) {
      rejected.push({
        name: file.name,
        size: file.size,
        reason: `Exceeds the 10 GB per-file limit (${formatBytes(file.size)}).`,
      });
      continue;
    }

    if (runningTotalBytes + file.size > MAX_TRANSFER_BYTES) {
      rejected.push({
        name: file.name,
        size: file.size,
        reason: `Adding this file (${formatBytes(file.size)}) would exceed the 10 GB room session limit.`,
      });
      continue;
    }

    runningTotalBytes += file.size;
    existingSignatures.add(signature);

    const { category, extension } = detectFileCategory(file);
    const isLarge = file.size > LARGE_FILE_THRESHOLD_BYTES;

    let thumbnailUrl: string | undefined;
    let videoWidth: number | undefined;
    let videoHeight: number | undefined;
    let videoDurationSec: number | undefined;

    if (category === 'images') {
      thumbnailUrl = await generateImageThumbnail(file, extension);
    } else if (category === 'videos') {
      const videoMeta = await readVideoMetadata(file);
      videoWidth = videoMeta.width;
      videoHeight = videoMeta.height;
      videoDurationSec = videoMeta.durationSec;
    }

    const meta: SharedFileMetadata = {
      id: generateId(),
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      extension: extension || 'bin',
      category,
      isLarge,
      thumbnailUrl,
      videoWidth,
      videoHeight,
      videoDurationSec,
      addedAt: Date.now(),
    };

    accepted.push({ file, meta });
  }

  return { accepted, rejected };
}

/**
 * Automatically partitions shared files into the 5 UI buckets:
 * All Files | Images | Videos | Large Files | Other
 */
export function partitionFiles(files: SharedFileMetadata[]): Record<PartitionKey, PartitionBucket> {
  const images = files.filter((f) => f.category === 'images');
  const videos = files.filter((f) => f.category === 'videos');
  const large = files.filter((f) => f.isLarge);
  const other = files.filter((f) => f.category === 'other');

  const sumBytes = (list: SharedFileMetadata[]) => list.reduce((acc, item) => acc + item.size, 0);

  return {
    all: {
      key: 'all',
      label: 'All Files',
      files,
      count: files.length,
      totalBytes: sumBytes(files),
    },
    images: {
      key: 'images',
      label: 'Images',
      files: images,
      count: images.length,
      totalBytes: sumBytes(images),
    },
    videos: {
      key: 'videos',
      label: 'Videos',
      files: videos,
      count: videos.length,
      totalBytes: sumBytes(videos),
    },
    large: {
      key: 'large',
      label: 'Large Files',
      files: large,
      count: large.length,
      totalBytes: sumBytes(large),
    },
    other: {
      key: 'other',
      label: 'Other',
      files: other,
      count: other.length,
      totalBytes: sumBytes(other),
    },
  };
}
