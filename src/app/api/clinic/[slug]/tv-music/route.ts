import { NextRequest, NextResponse } from 'next/server'
import { getClinicDoctorAccount } from '@/lib/server/clinic-credential-access'
import { requireOwner } from '@/lib/server/owner-access'
import { getFirebaseServerCredentials, googleAccessToken, queryDocumentsByField } from '@/lib/server/firebase-rest'
import { isClinicSuspended } from '@/lib/clinicAccessPolicy'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { detectAudioType, MAX_TV_MUSIC_BYTES } from '@/lib/tv-media'

export const dynamic = 'force-dynamic'

const EXTENSION = { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/wav': 'wav' } as const

/** The platform owner edits the same settings from the clinic editor. */
async function resolveAccount(req: NextRequest, slug: string) {
  const account = await getClinicDoctorAccount(req, slug)
  if (account.ok) return account
  const isOwner = await requireOwner(req).then(() => true, () => false)
  if (!isOwner) return account
  const clinic = (await queryDocumentsByField('clinics', 'slug', slug, 1))[0]
  return clinic ? { ok: true as const, clinic, clinicId: String(clinic.id) } : account
}

const fail = (status: number, code: string, error: string) => NextResponse.json({ error, code }, { status })

/** POST (multipart, field "file"): stores the doctor's own background music for the waiting-room screen. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const account = await resolveAccount(req, slug)
    if (!account.ok) return fail(account.status, 'UNAUTHORIZED', account.error)
    if (isClinicSuspended(account.clinic) || !isClinicFeatureEnabled(account.clinic, 'tvScreen')) {
      return fail(403, 'TV_NOT_AVAILABLE', 'شاشة النداء غير متاحة في الاشتراك الحالي')
    }

    const tooLarge = `حجم الملف يجب ألا يتجاوز ${MAX_TV_MUSIC_BYTES / 1024 / 1024} ميجابايت`
    // Refuse before buffering the body; 64 KB covers the multipart wrapper.
    if (Number(req.headers.get('content-length') || 0) > MAX_TV_MUSIC_BYTES + 65536) {
      return fail(413, 'FILE_TOO_LARGE', tooLarge)
    }
    const file = (await req.formData().catch(() => null))?.get('file')
    if (!(file instanceof File) || file.size === 0) return fail(400, 'NO_FILE', 'لم يتم إرسال ملف الموسيقى')
    if (file.size > MAX_TV_MUSIC_BYTES) return fail(413, 'FILE_TOO_LARGE', tooLarge)

    const type = detectAudioType(new Uint8Array(await file.slice(0, 16).arrayBuffer()))
    if (!type) return fail(400, 'UNSUPPORTED_AUDIO', 'الملف ليس ملف صوت مدعومًا (MP3 أو M4A أو OGG أو WAV)')

    const { project } = getFirebaseServerCredentials()
    const bucket =
      process.env.FIREBASE_STORAGE_BUCKET ||
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
      `${project}.firebasestorage.app`
    const token = await googleAccessToken('storage')
    const objectName = `clinics/${account.clinicId}/tv_music/${crypto.randomUUID()}.${EXTENSION[type]}`
    const downloadToken = crypto.randomUUID()
    const boundary = crypto.randomUUID()
    const metadata = JSON.stringify({
      name: objectName,
      contentType: type,
      cacheControl: 'public, max-age=31536000, immutable',
      metadata: { firebaseStorageDownloadTokens: downloadToken },
    })
    const res = await fetch(
      `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart&ifGenerationMatch=0`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: new Blob([
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
          `--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
          file,
          `\r\n--${boundary}--\r\n`,
        ]),
        signal: AbortSignal.timeout(45000),
      },
    )
    if (!res.ok) {
      console.error('TV music upload failed:', res.status)
      return fail(502, 'STORAGE_FAILED', 'تعذر رفع الموسيقى، حاول مرة أخرى')
    }
    return NextResponse.json({
      success: true,
      url: `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}?alt=media&token=${downloadToken}`,
    })
  } catch (err) {
    console.error('TV music upload error:', err instanceof Error ? err.message : err)
    return fail(500, 'UPLOAD_FAILED', 'تعذر رفع الموسيقى، حاول مرة أخرى')
  }
}
