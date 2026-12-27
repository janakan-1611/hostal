/**
 * On-device face descriptor extractor & liveness helper.
 * Works offline and across modern browsers without external CDN model downloads:
 * - Uses browser native FaceDetector API when available (Chrome/Edge/Android) to tighten the crop.
 * - Falls back to centered portrait framing on Safari/Firefox.
 * - Computes a normalized 128-dimensional perceptual luminance + horizontal/vertical gradient descriptor.
 * - Checks lighting/blank-frame quality and 2-frame motion delta for basic liveness verification.
 */

export interface FaceExtractionResult {
  descriptor: number[];
  snapshotDataUrl: string;
  brightness: number; // 0..255
  faceDetected: boolean;
  qualityOk: boolean;
  qualityMessage: string;
}

interface NativeFaceDetector {
  detect(source: CanvasImageSource): Promise<{ boundingBox: DOMRectReadOnly }[]>;
}

declare global {
  interface Window {
    FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => NativeFaceDetector;
  }
}

async function detectFaceBox(
  source: HTMLVideoElement | HTMLCanvasElement,
  width: number,
  height: number
): Promise<{ x: number; y: number; w: number; h: number; detected: boolean }> {
  if (typeof window !== 'undefined' && window.FaceDetector) {
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
      const faces = await detector.detect(source);
      if (faces.length > 0) {
        const b = faces[0].boundingBox;
        const padX = b.width * 0.08;
        const padY = b.height * 0.1;
        return {
          x: Math.max(0, b.x - padX),
          y: Math.max(0, b.y - padY),
          w: Math.min(width - Math.max(0, b.x - padX), b.width + padX * 2),
          h: Math.min(height - Math.max(0, b.y - padY), b.height + padY * 2),
          detected: true,
        };
      }
    } catch {
      // Fallback to centered portrait crop
    }
  }

  // Centered square portrait crop matching the camera oval overlay
  const size = Math.min(width, height) * 0.62;
  return {
    x: (width - size) / 2,
    y: (height - size) / 2,
    w: size,
    h: size,
    detected: false,
  };
}

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (const v of vec) sumSq += v * v;
  const norm = Math.sqrt(sumSq) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export async function extractFaceDescriptor(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): Promise<FaceExtractionResult> {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
      ? source.naturalWidth
      : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
      ? source.naturalHeight
      : source.height;

  if (!srcW || !srcH) {
    throw new Error('Camera frame not ready. Please wait a second and try again.');
  }

  // Draw full frame onto working canvas for snapshot
  const snapCanvas = document.createElement('canvas');
  const maxSnap = 360;
  const scale = Math.min(1, maxSnap / Math.max(srcW, srcH));
  snapCanvas.width = Math.round(srcW * scale);
  snapCanvas.height = Math.round(srcH * scale);
  const snapCtx = snapCanvas.getContext('2d')!;
  snapCtx.drawImage(source, 0, 0, snapCanvas.width, snapCanvas.height);

  const box = await detectFaceBox(snapCanvas, snapCanvas.width, snapCanvas.height);

  // Crop & normalize face region to 16x16 grayscale for deterministic descriptor
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = 16;
  cropCanvas.height = 16;
  const cropCtx = cropCanvas.getContext('2d')!;
  cropCtx.drawImage(snapCanvas, box.x, box.y, box.w, box.h, 0, 0, 16, 16);

  const { data } = cropCtx.getImageData(0, 0, 16, 16);
  const gray: number[] = [];
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray.push(g);
    sum += g;
  }
  const mean = sum / gray.length;

  let varSum = 0;
  for (const g of gray) varSum += (g - mean) * (g - mean);
  const stdDev = Math.sqrt(varSum / gray.length);

  // Build 128-dim descriptor:
  // 64 dims = 8x8 downsampled zero-mean luminance
  // 64 dims = 8x8 gradient magnitude (captures facial structure edges invariant to lighting shifts)
  const grid8: number[] = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i0 = (y * 2) * 16 + x * 2;
      const avg = (gray[i0] + gray[i0 + 1] + gray[i0 + 16] + gray[i0 + 17]) / 4;
      grid8.push((avg - mean) / (stdDev || 1));
    }
  }

  const grad8: number[] = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const c = grid8[y * 8 + x];
      const right = x < 7 ? grid8[y * 8 + x + 1] : c;
      const down = y < 7 ? grid8[(y + 1) * 8 + x] : c;
      grad8.push(Math.hypot(right - c, down - c));
    }
  }

  const descriptor = l2Normalize([...grid8, ...grad8]);
  const snapshotDataUrl = snapCanvas.toDataURL('image/jpeg', 0.72);

  let qualityOk = true;
  let qualityMessage = box.detected ? 'Face detected clearly' : 'Framed portrait captured';
  if (mean < 28) {
    qualityOk = false;
    qualityMessage = 'Frame is too dark. Move toward better lighting.';
  } else if (mean > 240 || stdDev < 12) {
    qualityOk = false;
    qualityMessage = 'Image lacks contrast or camera is covered.';
  }

  return {
    descriptor,
    snapshotDataUrl,
    brightness: Math.round(mean),
    faceDetected: box.detected,
    qualityOk,
    qualityMessage,
  };
}

export function averageDescriptors(descriptors: number[][]): number[] {
  if (!descriptors.length) return [];
  const len = descriptors[0].length;
  const avg = new Array<number>(len).fill(0);
  for (const d of descriptors) {
    for (let i = 0; i < len; i++) avg[i] += d[i];
  }
  return l2Normalize(avg.map((v) => v / descriptors.length));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(na) * Math.sqrt(nb))));
}

/**
 * Simple 2-frame motion score (0 = identical static photo, >0.008 = live movement detected).
 */
export function computeMotionScore(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let diffSq = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    diffSq += d * d;
  }
  return Math.sqrt(diffSq);
}
