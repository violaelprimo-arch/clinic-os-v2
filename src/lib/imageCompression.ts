/**
 * Client-side image optimisation before upload.
 *
 * Every uploaded photo (logos, doctor photos, landing images, payment
 * receipts) is decoded in the browser, scaled down to a sensible maximum
 * dimension and re-encoded as WebP. A typical 4 MB phone photo becomes
 * roughly 150–400 KB, which keeps Storage small and pages fast.
 *
 * Browsers that cannot encode WebP (old Safari) fall back to JPEG. If the
 * optimised result is not smaller than the original, the original is kept.
 */

export interface OptimizeImageOptions {
  /** Longest side in pixels after scaling. */
  maxDimension?: number
  /** Encoder quality between 0 and 1. */
  quality?: number
  /** Keep PNG transparency (logos) by never falling back to JPEG. */
  preserveTransparency?: boolean
}

export interface OptimizedImage {
  file: File
  originalBytes: number
  optimizedBytes: number
  converted: boolean
}

const DEFAULTS: Required<OptimizeImageOptions> = {
  maxDimension: 1600,
  quality: 0.82,
  preserveTransparency: false,
}

/** Raw files above this size are refused before decoding to protect memory. */
export const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024

function baseName(name: string) {
  const cleaned = (name || 'image').replace(/\.[^.]+$/, '').trim()
  return cleaned || 'image'
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      // imageOrientation keeps phone photos upright (EXIF rotation).
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions)
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
    } catch {
      // fall through to <img> decoding (e.g. HEIC on Safari)
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'))
      el.src = url
    })
    return { source: img, width: img.naturalWidth, height: img.naturalHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
}

/**
 * Re-encode an image as WebP (or JPEG fallback) no larger than maxDimension.
 * Throws IMAGE_DECODE_FAILED when the browser cannot read the file at all.
 */
export async function optimizeImageForUpload(file: File, options: OptimizeImageOptions = {}): Promise<OptimizedImage> {
  const opts = { ...DEFAULTS, ...options }
  if (typeof document === 'undefined') {
    return { file, originalBytes: file.size, optimizedBytes: file.size, converted: false }
  }

  const decoded = await decode(file)
  try {
    const scale = Math.min(1, opts.maxDimension / Math.max(decoded.width, decoded.height))
    const width = Math.max(1, Math.round(decoded.width * scale))
    const height = Math.max(1, Math.round(decoded.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return { file, originalBytes: file.size, optimizedBytes: file.size, converted: false }
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(decoded.source, 0, 0, width, height)

    let blob = await toBlob(canvas, 'image/webp', opts.quality)
    // Some browsers silently return PNG when WebP encoding is unsupported.
    if (!blob || blob.type !== 'image/webp') {
      blob = opts.preserveTransparency
        ? await toBlob(canvas, 'image/png', 1)
        : await toBlob(canvas, 'image/jpeg', opts.quality)
    }
    if (!blob) return { file, originalBytes: file.size, optimizedBytes: file.size, converted: false }

    const knownType = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    if (blob.size >= file.size && knownType && scale === 1) {
      return { file, originalBytes: file.size, optimizedBytes: file.size, converted: false }
    }

    const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'
    const optimized = new File([blob], `${baseName(file.name)}.${ext}`, {
      type: blob.type,
      lastModified: Date.now(),
    })
    return { file: optimized, originalBytes: file.size, optimizedBytes: optimized.size, converted: true }
  } finally {
    decoded.close?.()
  }
}

export function formatBytes(bytes: number, isRtl: boolean) {
  if (bytes < 1024 * 1024) {
    const kb = Math.max(1, Math.round(bytes / 1024))
    return isRtl ? `${kb} ك.ب` : `${kb} KB`
  }
  const mb = (bytes / (1024 * 1024)).toFixed(1)
  return isRtl ? `${mb} م.ب` : `${mb} MB`
}
