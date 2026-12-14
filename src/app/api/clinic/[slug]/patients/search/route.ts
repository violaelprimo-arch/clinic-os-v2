import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { getPhoneSearchVariants, normalizePhoneDigits } from '@/lib/countryPhoneHelper'
import {
  normalizeLabPermissions,
  normalizePatientPrivacySettings,
  normalizeSearchText,
  redactPatientForStaff,
} from '@/lib/clinic-erp'
import { matchesBranchFilter } from '@/lib/financial-reporting'
import { FirestoreQuotaError, queryAllDocumentsByField, writeDocument } from '@/lib/server/firebase-rest'
import { allocateOrGetClinicPatientServer, allocatePatientCodeServer } from '@/lib/server/erp-store'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) {
      return NextResponse.json({ error: 'غير مصرح بالوصول' }, { status: 401, headers: noStore })
    }

    const clinicId = staff.clinicId
    const privacy = normalizePatientPrivacySettings(staff.clinic?.patientPrivacy)
    const labPerms = normalizeLabPermissions(staff.clinic?.labPermissions)
    const staffRole = String(staff.user.role || 'assistant')
    const assistantBranchId =
      staffRole === 'assistant' && staff.user.branchId ? String(staff.user.branchId) : ''
    const canSearchPhone =
      (staffRole !== 'assistant' || privacy.showPatientPhone) &&
      (staffRole !== 'lab' || labPerms.showPatientPhone)
    const canSearchName =
      (staffRole !== 'assistant' || privacy.showPatientName) &&
      (staffRole !== 'lab' || labPerms.showPatientName)

    const { searchParams } = new URL(req.url)
    const phoneInput = searchParams.get('phone') || ''
    const generalQuery = searchParams.get('q') || ''
    // Plain listing (no query) may ask for more rows so the records page can show
    // every patient's code; searches stay at 25.
    const isListing = !generalQuery.trim() && !phoneInput.trim()
    const requestedLimit = Number(searchParams.get('limit') || 0)
    const listLimit = isListing && Number.isFinite(requestedLimit) && requestedLimit > 25 ? Math.min(Math.floor(requestedLimit), 500) : 25

    const phoneVariants = phoneInput ? getPhoneSearchVariants(phoneInput) : []
    const normalizedDigits = phoneInput ? normalizePhoneDigits(phoneInput).replace(/[^0-9]/g, '') : ''
    const rawQuery = (generalQuery || phoneInput).trim()
    const qNorm = normalizeSearchText(rawQuery)
    const qDigits = rawQuery.replace(/[^0-9]/g, '')

    const patientMap = new Map<
      string,
      {
        id?: string
        patientCode?: string
        name: string
        phone: string
        age?: string | null
        gender?: string | null
        dob?: string | null
        residence?: any
        lastVisit?: string | null
        visitsCount: number
        lastService?: string
      }
    >()

    const [appts1, appts2, patientAccounts, codePatients] = await Promise.all([
      queryAllDocumentsByField('appointments', 'clinic_id', clinicId),
      queryAllDocumentsByField('appointments', 'clinicId', clinicId),
      queryAllDocumentsByField('patient_accounts', 'clinic_id', clinicId).catch(() => []),
      queryAllDocumentsByField('clinic_patients', 'clinicId', clinicId),
    ])

    const seenAppts = new Set<string>()
    const allAppts: any[] = []
    for (const a of [...appts1, ...appts2]) {
      if (a?.id && !seenAppts.has(a.id)) {
        seenAppts.add(a.id)
        allAppts.push(a)
      }
    }

    const matchesRecordQuery = (nameRaw: unknown, phoneRaw: unknown, patientCodeRaw?: unknown) => {
      const pStr = String(phoneRaw || '').trim()
      const dPhoneNorm = normalizePhoneDigits(pStr).replace(/[^0-9]/g, '')
      const dNameNorm = normalizeSearchText(String(nameRaw || ''))
      const codeStr = String(patientCodeRaw || '').trim()

      if (phoneInput) {
        if (!canSearchPhone) return false
        if (dPhoneNorm === normalizedDigits || phoneVariants.includes(pStr)) return true
        if (normalizedDigits.length >= 7 && dPhoneNorm.endsWith(normalizedDigits.slice(-7))) return true
        return false
      }
      if (generalQuery) {
        if (codeStr && (codeStr === qDigits || codeStr.includes(qDigits))) return true
        if (canSearchName && qNorm && dNameNorm.includes(qNorm)) return true
        if (canSearchPhone && qDigits.length >= 3 && dPhoneNorm.includes(qDigits)) return true
        return false
      }
      return true
    }

    for (const d of allAppts) {
      if (!d.patientName || !d.phone) continue
      if (assistantBranchId && !matchesBranchFilter(String(d.branchId || d.branch_id || ''), assistantBranchId)) continue
      if (!matchesRecordQuery(d.patientName, d.phone, d.patientCode)) continue

      const dPhoneNorm = normalizePhoneDigits(String(d.phone)).replace(/[^0-9]/g, '')
      const cleanName = String(d.patientName).trim()
      const key = `${dPhoneNorm}__${cleanName.toLowerCase()}`

      if (!patientMap.has(key)) {
        patientMap.set(key, {
          name: cleanName,
          phone: String(d.phone).trim(),
          patientCode: d.patientCode ? String(d.patientCode) : undefined,
          age: d.age ? String(d.age) : null,
          gender: d.gender ? String(d.gender) : null,
          dob: d.dob || d.birthDate ? String(d.dob || d.birthDate) : null,
          residence: d.patientResidenceSnapshot || d.residence || null,
          lastVisit: d.date ? String(d.date) : null,
          visitsCount: 1,
          lastService: d.serviceName ? String(d.serviceName) : undefined,
        })
      } else {
        const existing = patientMap.get(key)!
        existing.visitsCount += 1
        if (d.patientCode && !existing.patientCode) existing.patientCode = String(d.patientCode)
        if (d.age && !existing.age) existing.age = String(d.age)
        if (d.gender && !existing.gender) existing.gender = String(d.gender)
        if ((d.dob || d.birthDate) && !existing.dob) existing.dob = String(d.dob || d.birthDate)
        if ((d.patientResidenceSnapshot || d.residence) && !existing.residence) {
          existing.residence = d.patientResidenceSnapshot || d.residence
        }
        if (d.date && (!existing.lastVisit || new Date(String(d.date)) > new Date(existing.lastVisit))) {
          existing.lastVisit = String(d.date)
          existing.lastService = d.serviceName ? String(d.serviceName) : existing.lastService
        }
      }
    }

    for (const d of patientAccounts) {
      if (!d.name || !d.phone) continue
      if (assistantBranchId && d.branchId && !matchesBranchFilter(String(d.branchId), assistantBranchId)) continue
      if (!matchesRecordQuery(d.name, d.phone, d.patientCode)) continue

      const dPhoneNorm = normalizePhoneDigits(String(d.phone)).replace(/[^0-9]/g, '')
      const cleanName = String(d.name).trim()
      const key = `${dPhoneNorm}__${cleanName.toLowerCase()}`
      if (!patientMap.has(key)) {
        patientMap.set(key, {
          name: cleanName,
          phone: String(d.phone).trim(),
          age: d.age ? String(d.age) : null,
          gender: d.gender ? String(d.gender) : null,
          dob: d.dob || d.birthDate ? String(d.dob || d.birthDate) : null,
          residence: d.residence || null,
          lastVisit: null,
          visitsCount: 1,
          lastService: undefined,
        })
      }
    }

    for (const cp of codePatients) {
      if (cp.archived) continue
      if (assistantBranchId && cp.branchId && !matchesBranchFilter(String(cp.branchId), assistantBranchId)) continue
      const cpPhoneNorm = normalizePhoneDigits(String(cp.phone || '')).replace(/[^0-9]/g, '')
      const cpNameNorm = normalizeSearchText(String(cp.name || ''))
      const cpCode = String(cp.patientCode || '').trim()

      const matched =
        !qNorm ||
        (rawQuery && String(cp.id) === rawQuery) ||
        (cpCode && (cpCode === qDigits || cpCode.includes(qDigits))) ||
        (canSearchName && qNorm && cpNameNorm.includes(qNorm)) ||
        (canSearchPhone && qDigits.length >= 4 && cpPhoneNorm.includes(qDigits))

      if (matched) {
        const key = `${cpPhoneNorm}__${String(cp.name || '').trim().toLowerCase()}`
        const existing = patientMap.get(key)
        if (!existing) {
          patientMap.set(key, {
            id: cp.id,
            patientCode: cpCode,
            name: String(cp.name || '').trim(),
            phone: String(cp.phone || '').trim(),
            age: cp.age ? String(cp.age) : null,
            gender: cp.gender ? String(cp.gender) : null,
            dob: cp.birthDate ? String(cp.birthDate) : null,
            residence: cp.residence || null,
            lastVisit: null,
            visitsCount: 0,
            lastService: undefined,
          })
        } else {
          if (!existing.id) existing.id = cp.id
          if (!existing.patientCode && cpCode) existing.patientCode = cpCode
        }
      }
    }

    const sortedPatients = Array.from(patientMap.values())
      .sort((a, b) => {
        if (a.lastVisit && b.lastVisit) {
          return new Date(b.lastVisit).getTime() - new Date(a.lastVisit).getTime()
        }
        return b.visitsCount - a.visitsCount
      })
      .slice(0, listLimit)

    // Ensure every returned patient has a strictly unique, non-phone numeric patientCode (sequential, race-free)
    let maxNumericCode = 10000
    for (const cp of codePatients) {
      const n = Number(cp.patientCode)
      if (Number.isFinite(n) && n >= 10000 && n < 999999999) {
        if (n > maxNumericCode) maxNumericCode = n
      }
    }

    const assignedCodesInResponse = new Set<string>()
    const ensuredPatients: any[] = []

    for (const [index, p] of sortedPatients.entries()) {
      let code = String(p.patientCode || '').trim()
      const phoneDigits = normalizePhoneDigits(String(p.phone || '')).replace(/[^0-9]/g, '')
      const isPhoneLike = Boolean(phoneDigits && code === phoneDigits)
      const isValid = /^\d{4,10}$/.test(code) && !isPhoneLike

      // Codes are only allocated for the first 25 rows so a long listing never turns into hundreds of writes.
      if (index >= 25 && (!isValid || assignedCodesInResponse.has(code))) {
        p.patientCode = isValid && !assignedCodesInResponse.has(code) ? code : undefined
        ensuredPatients.push(redactPatientForStaff(p, staffRole, privacy, labPerms))
        continue
      }

      if (!isValid || assignedCodesInResponse.has(code)) {
        let docId = p.id
        if (p.name && p.phone) {
          try {
            const allocated = await allocateOrGetClinicPatientServer({
              clinicId,
              name: p.name,
              phone: p.phone,
              age: p.age,
              birthDate: p.dob,
              gender: p.gender,
              residence: p.residence,
            })
            if (allocated) {
              docId = docId || allocated.id
              code = String(allocated.patientCode || '').trim()
            }
          } catch {}
        }

        // If still invalid or already assigned to another patient (e.g. legacy duplicate in DB), assign a guaranteed unique code
        if (!/^\d{4,10}$/.test(code) || isPhoneLike || assignedCodesInResponse.has(code)) {
          // Same allocator as bookings: 4-digit codes first, never reused.
          code = await allocatePatientCodeServer(clinicId).catch(() => {
            do {
              maxNumericCode += 1
            } while (assignedCodesInResponse.has(String(maxNumericCode)))
            return String(maxNumericCode)
          })
          if (docId) {
            await writeDocument(
              `clinic_patients/${docId}`,
              { patientCode: code, updatedAt: new Date().toISOString() },
              true,
            ).catch(() => null)
          }
        }
        p.id = docId
      }

      p.patientCode = code
      assignedCodesInResponse.add(code)
      const numCode = Number(code)
      if (Number.isFinite(numCode) && numCode > maxNumericCode && numCode < 999999999) {
        maxNumericCode = numCode
      }

      ensuredPatients.push(redactPatientForStaff(p, staffRole, privacy, labPerms))
    }

    return NextResponse.json(
      {
        success: true,
        count: ensuredPatients.length,
        privacyApplied: staffRole === 'assistant',
        patients: ensuredPatients,
      },
      { headers: noStore },
    )
  } catch (error: any) {
    console.error('Patient search API error:', error)
    const status = error instanceof FirestoreQuotaError ? 503 : 500
    return NextResponse.json(
      { error: status === 503 ? 'قاعدة البيانات مزدحمة مؤقتاً' : 'حدث خطأ أثناء البحث عن المرضى' },
      { status, headers: noStore },
    )
  }
}
