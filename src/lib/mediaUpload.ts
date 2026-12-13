import { storage } from '@/lib/firebase'
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage'

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024 // 2MB strict limit (2,097,152 bytes)

export interface MediaValidationResult {
  valid: boolean
  error?: string
  /** English version of `error` for the LTR interface. */
  errorEn?: string
  /** True when the file is HEIC/HEIF, which some browsers can still decode and convert. */
  heic?: boolean
  format?: 'jpeg' | 'png' | 'webp'
}

/**
 * Validates image size and inspects file magic bytes (not just extension)
 * Strictly enforces 2MB limit and allowed formats: JPEG, PNG, WebP with safe HEIC detection.
 */
export async function validateMediaFile(
  file: File,
  maxSizeBytes = MAX_IMAGE_BYTES
): Promise<MediaValidationResult> {
  const maxMB = (maxSizeBytes / (1024 * 1024)).toFixed(1).replace('.0', '')

  if (file.size > maxSizeBytes) {
    return {
      valid: false,
      error: `حجم الصورة يجب ألا يتجاوز ${maxMB} ميجابايت`,
      errorEn: `The image must not exceed ${maxMB} MB`
    }
  }

  const fileNameLower = (file.name || '').toLowerCase()
  const mimeType = (file.type || '').toLowerCase()

  // Detect iPhone / Apple HEIC / HEIF format early
  if (
    mimeType === 'image/heic' ||
    mimeType === 'image/heif' ||
    fileNameLower.endsWith('.heic') ||
    fileNameLower.endsWith('.heif')
  ) {
    return {
      valid: false,
      error: 'صيغة HEIC (صور iPhone) غير مدعومة مباشرة، يرجى اختيار صورة بصيغة JPEG أو PNG أو WebP',
      errorEn: 'HEIC photos (iPhone) are not supported in this browser. Please choose a JPEG, PNG or WebP image.',
      heic: true
    }
  }

  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp']
  if (mimeType && !allowedMimes.includes(mimeType)) {
    return {
      valid: false,
      error: 'صيغة الصورة غير مدعومة، يرجى اختيار ملف JPEG أو PNG أو WebP',
      errorEn: 'Unsupported image format. Please choose a JPEG, PNG or WebP file.'
    }
  }

  try {
    const slice = file.slice(0, 16)
    const arrayBuffer = await slice.arrayBuffer()
    const bytes = new Uint8Array(arrayBuffer)

    // Check for HEIC/HEIF magic bytes (ftyp at offset 4)
    if (
      bytes[4] === 0x66 && // 'f'
      bytes[5] === 0x74 && // 't'
      bytes[6] === 0x79 && // 'y'
      bytes[7] === 0x70    // 'p'
    ) {
      return {
        valid: false,
        error: 'صيغة HEIC (صور iPhone) غير مدعومة مباشرة، يرجى اختيار صورة بصيغة JPEG أو PNG أو WebP',
      errorEn: 'HEIC photos (iPhone) are not supported in this browser. Please choose a JPEG, PNG or WebP image.',
      heic: true
      }
    }

    // JPEG: FF D8 FF
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
      return { valid: true, format: 'jpeg' }
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4E &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0D &&
      bytes[5] === 0x0A &&
      bytes[6] === 0x1A &&
      bytes[7] === 0x0A
    ) {
      return { valid: true, format: 'png' }
    }

    // WebP: RIFF (0-3) ... WEBP (8-11)
    const isRiff =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    const isWebp =
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50

    if (isRiff && isWebp) {
      return { valid: true, format: 'webp' }
    }

    return {
      valid: false,
      error: 'محتوى الملف غير صالح أو تالف ولا يتطابق مع نوع صورة معتمد (JPEG, PNG, WebP)',
      errorEn: 'The file is invalid or damaged and is not a supported image (JPEG, PNG, WebP).'
    }
  } catch {
    return {
      valid: false,
      error: 'تعذر فحص محتوى ملف الصورة',
      errorEn: 'Could not read the image file.'
    }
  }
}

/**
 * Compress and convert JPEG/PNG images to WebP in browser before upload
 * (max 1600px dimension, 0.85 quality) while falling back cleanly to the
 * original file if Canvas/WebP encoding is unavailable or larger.
 */
export async function optimizeImageToWebp(
  file: File,
  maxDimension = 1600,
  quality = 0.85,
): Promise<File> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return file
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type || '')) return file
  if (file.type === 'image/webp' && file.size <= 350 * 1024) return file

  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height, 1))
    const targetW = Math.max(1, Math.round(bitmap.width * scale))
    const targetH = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return file
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH)
    bitmap.close()

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', quality),
    )
    if (!blob || blob.size === 0 || blob.size >= file.size) {
      return file
    }
    const baseName = (file.name || 'image').replace(/\.[^.]+$/, '')
    return new File([blob], `${baseName}.webp`, { type: 'image/webp' })
  } catch {
    return file
  }
}

/**
 * Uploads any media asset to Firebase Storage and returns public HTTPS download URL
 */
export async function uploadMediaToStorage(
  rawFile: File,
  folder = 'general'
): Promise<string> {
  const file = await optimizeImageToWebp(rawFile)
  const cleanName = file.name
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '_')
    .replace(/_+/g, '_')
  const timestamp = Date.now()
  const storagePath = `landing_assets/${folder}/${timestamp}_${cleanName}`
  const storageRef = ref(storage, storagePath)

  try {
    await uploadBytes(storageRef, file, {
      contentType: file.type || 'image/jpeg',
      customMetadata: {
        folder,
        originalName: file.name,
        uploadedAt: new Date().toISOString()
      }
    })

    const downloadUrl = await getDownloadURL(storageRef)
    return downloadUrl
  } catch (clientErr) {
    console.warn('Client Storage upload failed, attempting fallback API upload:', clientErr)

    // Fallback to server-side API upload (/api/media/upload or /api/owner/upload)
    const formData = new FormData()
    formData.append('file', file)
    formData.append('folder', folder)

    let res = await fetch('/api/media/upload', {
      method: 'POST',
      body: formData
    })

    if (!res.ok && res.status === 404) {
      res = await fetch('/api/owner/upload', {
        method: 'POST',
        body: formData
      })
    }

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}))
      throw new Error(errJson.error || 'تعذر رفع الصورة إلى خادم التخزين')
    }

    const data = await res.json()
    return data.url
  }
}

/**
 * Best-effort deletion of media from storage
 */
export async function deleteMediaFromStorage(url: string): Promise<void> {
  if (!url || !url.includes('firebasestorage.googleapis.com')) return
  try {
    const storageRef = ref(storage, url)
    await deleteObject(storageRef)
  } catch (e) {
    console.warn('Media deletion notice:', e)
  }
}
