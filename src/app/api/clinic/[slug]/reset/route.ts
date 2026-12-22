import { NextRequest, NextResponse } from 'next/server'
import { verifyPassword } from '@/lib/auth-crypto'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { FirestoreQuotaError, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { wipeClinicDataServer } from '@/lib/server/clinic-data-reset'
import { auditClinicDeletion, refreshQueueAfterDeletion } from '@/lib/server/clinic-data-reset-sync'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }
const MAX_FAILS = 5
const LOCK_MS = 15 * 60 * 1000

/**
 * "Start fresh": deletes every patient, visit, Rx, invoice, finance, lab,
 * inventory and counter record of the signed-in doctor's clinic. The clinic
 * account, logins, settings, branches, services and templates are kept.
 * Doctor only, and the doctor must type their current password again.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
  }
  const { slug } = await params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
  if (staff.user.role !== 'doctor') {
    return NextResponse.json({ error: 'DOCTOR_ROLE_REQUIRED' }, { status: 403, headers: noStore })
  }

  if (!isClinicFeatureEnabled(staff.clinic, 'clinicReset')) {
    return NextResponse.json({ error: 'FEATURE_DISABLED' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!password || password.length > 1024 || body?.confirm !== true) {
    return NextResponse.json({ error: 'PASSWORD_REQUIRED' }, { status: 400, headers: noStore })
  }

  const guardPath = `clinic_reset_guards/${staff.clinicId}`
  try {
    const guard = await readDocument(guardPath).catch(() => null)
    const lockedUntil = Number(guard?.lockedUntil || 0)
    if (lockedUntil > Date.now()) {
      return NextResponse.json(
        { error: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: Math.ceil((lockedUntil - Date.now()) / 1000) },
        { status: 429, headers: noStore },
      )
    }

    // Read the clinic fresh: the cached meta may lag a just-changed password.
    const clinic = (await readDocument(`clinics/${staff.clinicId}`)) || staff.clinic
    const stored = clinic?.doctorPasswordHash || clinic?.doctorPassword
    if (typeof stored !== 'string' || !(await verifyPassword(password, stored))) {
      const fails = Number(guard?.fails || 0) + 1
      await writeDocument(guardPath, {
        clinicId: staff.clinicId,
        fails: fails >= MAX_FAILS ? 0 : fails,
        lockedUntil: fails >= MAX_FAILS ? Date.now() + LOCK_MS : 0,
        updatedAt: new Date().toISOString(),
      }).catch(() => null)
      return NextResponse.json({ error: 'WRONG_PASSWORD' }, { status: 401, headers: noStore })
    }
    if (guard) await writeDocument(guardPath, { clinicId: staff.clinicId, fails: 0, lockedUntil: 0, updatedAt: new Date().toISOString() }).catch(() => null)

    const result = await wipeClinicDataServer({ clinicId: staff.clinicId })
    await refreshQueueAfterDeletion(staff.clinicId, result)
    await auditClinicDeletion({
      clinicId: staff.clinicId,
      action: 'CLINIC_DATA_RESET',
      actorName: String(clinic?.doctorName || 'doctor'),
      actorRole: 'doctor',
      details: { deleted: result.deletedByCollection, total: result.totalDeleted },
    })
    return NextResponse.json(
      { success: true, deleted: result.deletedByCollection, total: result.totalDeleted },
      { headers: noStore },
    )
  } catch (err: any) {
    console.error('Clinic reset error:', err?.message || err)
    const status = err instanceof FirestoreQuotaError ? 503 : 500
    return NextResponse.json({ error: status === 503 ? 'FIRESTORE_BUSY' : 'RESET_FAILED' }, { status, headers: noStore })
  }
}
