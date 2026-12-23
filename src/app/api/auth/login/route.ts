import { NextRequest, NextResponse } from 'next/server'
import { queryDocuments, queryDocumentsByField, writeDocument, createDocument } from '@/lib/server/firebase-rest'
import { verifyPassword, hashPassword, createSessionToken } from '@/lib/auth-crypto'
import { createClinicFirebaseCustomToken } from '@/lib/server/firebase-clinic-custom-token'
import { SINGLE_CLINIC_SLUG } from '@/lib/single-clinic'
import { ApiError, assertSameOrigin } from '@/lib/server/owner-access'
import { createLoginGuard, DUMMY_PASSWORD_HASH } from '@/lib/server/login-guard'
import { recordSecurityEvent } from '@/lib/server/security-events'

const WRONG_CREDENTIALS = 'اسم المستخدم أو البريد الإلكتروني أو كلمة المرور غير صحيحة'

/** Replace a legacy hash with the current one after a correct password. */
async function upgradeAccountHash(clinic: any, field: 'assistants' | 'labAccounts', account: any, password: string) {
  if (String(account.passwordHash || '').startsWith('pbkdf2:')) return
  const passwordHash = await hashPassword(password)
  const accounts = clinic[field].map((item: any) => {
    if (item !== account) return item
    const { password: _legacy, ...rest } = item
    return { ...rest, passwordHash }
  })
  await writeDocument(`clinics/${clinic.id}`, { [field]: accounts }, true)
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req)
    const body = (await req.json().catch(() => null)) || {}
    const { email, username, identifier, password, slug: rawSlug } = body
    const loginIdentifier = String(identifier || username || email || '').trim().toLowerCase()
    if (!loginIdentifier || !password || loginIdentifier.length > 254 ||
        typeof password !== 'string' || password.length > 1024) {
      return NextResponse.json({ error: 'يرجى إدخال اسم المستخدم أو البريد الإلكتروني وكلمة المرور' }, { status: 400 })
    }
    // Resolve the clinic on the trusted server. Client Firestore reads were
    // denied after hardening Firestore rules and caused valid logins to fail.
    // Username is an alias only; passwords remain salted hashes in Firestore.
    const slug = typeof rawSlug === 'string' && rawSlug.trim()
      ? rawSlug.trim().toLowerCase() : null
    if (slug && !/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)) {
      return NextResponse.json({ error: 'رابط عيادة غير صالح' }, { status: 400 })
    }
    const guard = createLoginGuard(req, 'clinic-login', loginIdentifier)
    const locked = await guard.begin()
    if (locked) return locked
    const groups = slug
      ? [await queryDocumentsByField('clinics', 'slug', slug)]
      : await Promise.all(['doctorEmail', 'assistantEmail', 'doctorUsername', 'assistantUsername']
          .map(field => queryDocumentsByField('clinics', field, loginIdentifier)))
    // Old secondary-assistant accounts predate the indexed alias fields.
    const candidates = groups.flat()
    const clinics = candidates.length ? [...new Map(candidates.map(c => [c.id, c])).values()]
      : await queryDocuments('clinics')
    const matchingClinics = clinics.filter((c: any) => {
      if (slug && c.slug !== slug) return false
      const values = [
        c.doctorEmail, c.assistantEmail, c.doctorUsername, c.assistantUsername,
        ...(Array.isArray(c.assistants) ? c.assistants.flatMap((a: any) => [a.email, a.username]) : []),
        ...(Array.isArray(c.labAccounts) ? c.labAccounts.flatMap((l: any) => [l.email, l.username]) : [])
      ]
      return values.some(v => typeof v === 'string' && v.trim().toLowerCase() === loginIdentifier)
    })
    // Fail closed when username/email aliases are ambiguous across tenants.
    if (matchingClinics.length !== 1) {
      await Promise.all([verifyPassword(password, DUMMY_PASSWORD_HASH), guard.fail()])
      return NextResponse.json({ error: WRONG_CREDENTIALS }, { status: 401 })
    }
    const clinic = matchingClinics[0] as any
    const clinicId = String(clinic.id)
    const effectiveSlug = String(clinic.slug || slug || SINGLE_CLINIC_SLUG)
    // Check Doctor
    const isDoctorEmail = [clinic.doctorEmail, clinic.doctorUsername].some((v: unknown) => typeof v === 'string' && v.trim().toLowerCase() === loginIdentifier)
    let isDoctorMatch = false
    if (isDoctorEmail) {
      const storedHash = clinic.doctorPasswordHash || clinic.doctorPassword
      isDoctorMatch = await verifyPassword(password, storedHash)

      // If matched and hash was not stored, automatically upgrade to hash
      if (isDoctorMatch && (!clinic.doctorPasswordHash || !String(clinic.doctorPasswordHash).startsWith('pbkdf2:'))) {
        const newHash = await hashPassword(password)
        await writeDocument(`clinics/${clinicId}`, { doctorPasswordHash: newHash, doctorPassword: null }, true)
      }
    }

    // Check Assistant
    const isAssEmail = [clinic.assistantEmail, clinic.assistantUsername].some((v: unknown) => typeof v === 'string' && v.trim().toLowerCase() === loginIdentifier)
    let isAssMatch = false
    if (isAssEmail) {
      const storedHash = clinic.assistantPasswordHash || clinic.assistantPassword
      isAssMatch = await verifyPassword(password, storedHash)

      if (isAssMatch && (!clinic.assistantPasswordHash || !String(clinic.assistantPasswordHash).startsWith('pbkdf2:'))) {
        const newHash = await hashPassword(password)
        await writeDocument(`clinics/${clinicId}`, { assistantPasswordHash: newHash, assistantPassword: null }, true)
      }
    }

    // Check secondary assistants array
    let matchedSecondaryAss: any = null
    if (!isDoctorMatch && !isAssMatch && Array.isArray(clinic.assistants)) {
      for (const ass of clinic.assistants) {
        if (ass.isActive !== false && [ass.email, ass.username].some((v: unknown) => typeof v === 'string' && v.trim().toLowerCase() === loginIdentifier)) {
          const matched = await verifyPassword(password, ass.passwordHash || ass.password)
          if (matched) {
            matchedSecondaryAss = ass
            break
          }
        }
      }
    }

    // Check dedicated Lab accounts array
    let matchedLabAccount: any = null
    if (!isDoctorMatch && !isAssMatch && !matchedSecondaryAss && Array.isArray(clinic.labAccounts)) {
      for (const labAcc of clinic.labAccounts) {
        if (labAcc.isActive !== false && [labAcc.email, labAcc.username].some((v: unknown) => typeof v === 'string' && v.trim().toLowerCase() === loginIdentifier)) {
          const matched = await verifyPassword(password, labAcc.passwordHash || labAcc.password)
          if (matched) {
            matchedLabAccount = labAcc
            break
          }
        }
      }
    }

    if (!isDoctorMatch && !isAssMatch && !matchedSecondaryAss && !matchedLabAccount) {
      await guard.fail(clinicId)
      return NextResponse.json({ error: WRONG_CREDENTIALS }, { status: 401 })
    }

    await guard.succeed()
    if (matchedSecondaryAss || matchedLabAccount) {
      await upgradeAccountHash(clinic, matchedLabAccount ? 'labAccounts' : 'assistants', matchedLabAccount || matchedSecondaryAss, password)
        .catch(() => console.warn('Legacy staff hash was not upgraded'))
    }
    const role: 'doctor' | 'assistant' | 'lab' = isDoctorMatch ? 'doctor' : matchedLabAccount ? 'lab' : 'assistant'
    const userName = isDoctorMatch
      ? (clinic.doctorName || 'دكتور العيادة')
      : matchedLabAccount
      ? (matchedLabAccount.name || 'مسؤول المعمل والأشعة')
      : (matchedSecondaryAss?.name || 'مساعد العيادة')

    const assignedBranchId = isDoctorMatch
      ? undefined
      : matchedLabAccount
      ? (matchedLabAccount.branchId || undefined)
      : (matchedSecondaryAss?.branchId || clinic.assistantBranchId || undefined)
    const assignedBranchName = isDoctorMatch
      ? undefined
      : matchedLabAccount
      ? (matchedLabAccount.branchName || undefined)
      : (matchedSecondaryAss?.branchName || clinic.assistantBranchName || undefined)

    const isMustChangePassword = isDoctorMatch && clinic.mustChangePassword === true

    const resolvedEmail = isDoctorMatch
      ? clinic.doctorEmail
      : matchedLabAccount
      ? (matchedLabAccount.email || '')
      : (matchedSecondaryAss?.email || clinic.assistantEmail || '')
    const resolvedUsername = isDoctorMatch
      ? (clinic.doctorUsername || undefined)
      : matchedLabAccount
      ? (matchedLabAccount.username || undefined)
      : (matchedSecondaryAss?.username || clinic.assistantUsername || undefined)

    // Create cryptographically signed session token
    const token = await createSessionToken({
      role,
      email: resolvedEmail,
      username: resolvedUsername,
      name: userName,
      clinicId,
      slug: effectiveSlug,
      branchId: assignedBranchId,
      branchName: assignedBranchName,
      mustChangePassword: isMustChangePassword,
      credentialsVersion: Number(clinic.credentialsVersion || 0),
    })

    // Custom tokens are generated only after the server verified the password.
    const firebaseCustomToken = await createClinicFirebaseCustomToken({
        clinicId,
        role,
        branchId: assignedBranchId,
        credentialsVersion: Number(clinic.credentialsVersion || 0),
        accountKey: isDoctorMatch ? 'doctor' : matchedLabAccount ? (
          String(matchedLabAccount.id || matchedLabAccount.email || matchedLabAccount.username)
        ) : (
          matchedSecondaryAss
            ? String(matchedSecondaryAss.id || matchedSecondaryAss.email || matchedSecondaryAss.username)
            : 'primary-assistant'
        )
      })

    // Record audit log
    await createDocument('audit_logs', {
      action: 'AUTH_LOGIN',
      actorName: userName,
      actorRole: role,
      clinicId,
      details: { identifierType: loginIdentifier.includes('@') ? 'email' : 'username', branchId: assignedBranchId, universal: !slug }
    }).catch(() => console.warn('Login audit could not be saved'))

    const defaultDashboardPath =
      role === 'doctor'
        ? (clinic.isActive === false ? `/clinic/${effectiveSlug}/admin/patients` : `/clinic/${effectiveSlug}/admin/doctor`)
        : role === 'lab'
        ? `/clinic/${effectiveSlug}/lab`
        : `/clinic/${effectiveSlug}/admin`
    const canonicalDashboardUrl = defaultDashboardPath

    const response = NextResponse.json({
      success: true,
      firebaseCustomToken,
      redirectUrl: canonicalDashboardUrl,
      user: {
        role,
        name: userName,
        email: resolvedEmail,
        clinicId,
        slug: effectiveSlug,
        branchId: assignedBranchId,
        branchName: assignedBranchName,
        mustChangePassword: isMustChangePassword
      }
    })

    // Set secure HTTP-only cookie
    response.cookies.set('clinic_session', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60, // 7 days
      domain: process.env.NODE_ENV === 'production' ? '.yalla-clinic.com' : undefined
    })

    return response
  } catch (err: any) {
    if (err instanceof ApiError) return NextResponse.json({ error: err.message }, { status: err.status })
    recordSecurityEvent({ type: 'SERVER_ERROR', request: req, route: 'auth/login' })
    console.error('[clinic-login] Login request failed:', err instanceof Error ? err.message : 'UNKNOWN')
    return NextResponse.json({ error: 'تعذر تسجيل الدخول مؤقتاً. يرجى إعادة المحاولة.' }, { status: 503 })
  }
}
