import { imageLimitMB } from '@/lib/profilePhoto'
import { NextRequest, NextResponse } from 'next/server'
import { requireOwner, apiFailure, ApiError } from '@/lib/server/owner-access'
import { detectUploadImage } from '@/lib/server/image-signature'
import { googleAccessToken, getFirebaseServerCredentials } from '@/lib/server/firebase-rest'

export async function POST(request: NextRequest) {
  try {
    await requireOwner(request)

    const formData = await request.formData()
    if (formData.get('url') || formData.get('externalUrl')) {
      throw new ApiError(400, 'EXTERNAL_URL_REJECTED', 'رفع الصور عبر روابط خارجية غير مسموح. يرجى رفع ملف الصورة مباشرة.')
    }

    const file = formData.get('file') as File | null
    const folder = formData.get('folder') || 'general'
    if (typeof folder !== 'string' || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(folder) || folder.length > 160) {
      throw new ApiError(400, 'INVALID_FOLDER', 'مسار رفع الصورة غير صالح')
    }

    if (!(file instanceof File) || file.size === 0) {
      throw new ApiError(400, 'NO_FILE', 'لم يتم إرسال أي ملف صورة')
    }

    const maxMB = imageLimitMB(folder)
    const maxBytes = maxMB * 1024 * 1024
    if (file.size > maxBytes) {
      throw new ApiError(413, 'FILE_TOO_LARGE', `حجم الصورة يجب ألا يتجاوز ${maxMB} ميجابايت`)
    }

    const fileNameLower = (file.name || '').toLowerCase()
    const mimeType = (file.type || '').toLowerCase()

    if (
      mimeType === 'image/heic' ||
      mimeType === 'image/heif' ||
      fileNameLower.endsWith('.heic') ||
      fileNameLower.endsWith('.heif')
    ) {
      throw new ApiError(400, 'HEIC_NOT_SUPPORTED', 'صيغة HEIC (صور iPhone) غير مدعومة مباشرة، يرجى اختيار صورة بصيغة JPEG أو PNG أو WebP')
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
    if (!allowedTypes.includes(mimeType)) {
      throw new ApiError(400, 'UNSUPPORTED_TYPE', 'صيغة الصورة غير مدعومة (فقط JPEG, PNG, WebP)')
    }

    // Inspect magic bytes
    const slice = file.slice(0, 16)
    const arrayBuffer = await slice.arrayBuffer()
    const bytes = new Uint8Array(arrayBuffer)

    // HEIC check
    if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
      throw new ApiError(400, 'HEIC_NOT_SUPPORTED', 'صيغة HEIC غير مدعومة مباشرة')
    }

    const detected = detectUploadImage(bytes)
    if (!detected) {
      throw new ApiError(400, 'INVALID_IMAGE_BYTES', 'محتوى الملف غير صالح أو تالف ولا يتطابق مع صورة JPEG أو PNG أو WebP')
    }

    const { project } = getFirebaseServerCredentials()
    const bucket = process.env.FIREBASE_STORAGE_BUCKET ||
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || `${project}.firebasestorage.app`
    const token = await googleAccessToken('storage')

    const objectName = `landing_assets/${folder}/${crypto.randomUUID()}.${detected.ext}`
    const downloadToken = crypto.randomUUID()
    const boundary = crypto.randomUUID()
    const metadata = JSON.stringify({
      name: objectName,
      contentType: detected.contentType,
      metadata: { firebaseStorageDownloadTokens: downloadToken },
    })
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: ${detected.contentType}\r\n\r\n`,
      file,
      `\r\n--${boundary}--\r\n`,
    ])
    const uploadUrl = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart&ifGenerationMatch=0`
    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
      signal: AbortSignal.timeout(15000),
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      console.error('Storage REST upload failed:', res.status, errText)
      throw new ApiError(500, 'UPLOAD_FAILED', 'تعذر رفع الصورة إلى خادم التخزين السحابي')
    }

    // Public Firebase Storage URL
    const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}?alt=media&token=${downloadToken}`

    return NextResponse.json({
      success: true,
      url: publicUrl,
      path: objectName
    })
  } catch (error) {
    return apiFailure(error)
  }
}
