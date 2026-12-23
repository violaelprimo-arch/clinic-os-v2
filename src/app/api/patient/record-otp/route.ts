import { NextRequest, NextResponse } from 'next/server'
import { readDocument, queryDocumentsByField, queryDocumentsByFields } from '@/lib/server/firebase-rest'
import { createSessionToken, verifySessionToken, hashPassword, verifyPassword } from '@/lib/auth-crypto'
import { assertSameOrigin, ApiError } from '@/lib/server/owner-access'
import { limitAction } from '@/lib/server/login-guard'
import { getClientIp } from '@/lib/server/edge-resilience'
import { maskPhoneNumber, normalizePhone } from '@/lib/server/record-access'
import { recordSecurityEvent } from '@/lib/server/security-events'
import { generateSixDigitCode, sendPatientCodeOnWhatsApp } from '@/lib/server/patient-code-delivery'

const noStore = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' }
const HOUR = 60 * 60_000

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req)
    const body = await req.json().catch(() => ({}))
    const { action, slug, recordId, recordType, phone, code, challengeToken } = body

    if (!slug || !recordId || !recordType || !['prescription', 'invoice'].includes(recordType)) {
      return NextResponse.json({ error: 'بيانات الطلب غير مكتملة' }, { status: 400 })
    }

    const decodedId = decodeURIComponent(String(recordId))
    if (!/^[^/.\s]{1,200}$/.test(decodedId) || typeof slug !== 'string') {
      return NextResponse.json({ error: 'بيانات الطلب غير صالحة' }, { status: 400 })
    }

    const limited = await limitAction('record-otp-ip', getClientIp(req), 40, HOUR) ||
      (action === 'request-otp' ? await limitAction('record-otp-send', `${slug}|${decodedId}`, 6, HOUR) : null)
    if (limited) {
      recordSecurityEvent({ type: 'OTP_LOCKED', request: req, route: 'patient/record-otp' })
      return limited
    }

    // 1. Resolve clinic
    const [clinic] = await queryDocumentsByField('clinics', 'slug', slug, 1)
    if (!clinic) {
      return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404 })
    }

    // 2. Resolve target record
    let recordPhone = ''
    let recordPatientName = 'المريض'
    let recordPatientId = ''

    if (recordType === 'prescription') {
      let appt: any = await readDocument(`appointments/${decodedId}`)
      let prescription: any = await readDocument(`prescriptions/rx-${decodedId}`)
      if (!prescription) {
        prescription = await readDocument(`prescriptions/${decodedId}`)
      }
      if (!appt && prescription) {
        appt = {
          id: (prescription.appointment_id || decodedId) as string,
          clinic_id: prescription.clinic_id,
          phone: prescription.patientPhone || prescription.phone,
          patientName: prescription.patientName,
          patientId: prescription.patientId
        }
      }

      if (!appt || (appt.clinic_id !== clinic.id && appt.clinicId !== clinic.id)) {
        return NextResponse.json({ error: 'الروشتة غير موجودة' }, { status: 404 })
      }

      recordPhone = appt.phone || prescription?.patientPhone || ''
      recordPatientName = prescription?.patientName || appt.patientName || 'المريض'
      recordPatientId = appt.patientId || appt.patient_id || prescription?.patientId || ''
    } else {
      // Invoice
      let appt: any = await readDocument(`appointments/${decodedId}`)
      if (!appt) {
        [appt] = await queryDocumentsByFields('appointments', { clinic_id: String(clinic.id), invoiceNumber: decodedId }, 1)
      }

      if (!appt || (appt.clinic_id !== clinic.id && appt.clinicId !== clinic.id)) {
        return NextResponse.json({ error: 'الفاتورة غير موجودة' }, { status: 404 })
      }

      recordPhone = appt.phone || ''
      recordPatientName = appt.patientName || 'المريض'
      recordPatientId = appt.patientId || appt.patient_id || ''
    }

    const normalizedRecordPhone = normalizePhone(recordPhone)
    if (!normalizedRecordPhone) {
      return NextResponse.json({ error: 'لا يوجد رقم هاتف مسجل لهذا السجل الطبي، يرجى التواصل مع العيادة' }, { status: 400 })
    }

    // -------------------------------------------------------------
    // ACTION: REQUEST OTP
    // -------------------------------------------------------------
    if (action === 'request-otp') {
      if (!phone) {
        return NextResponse.json({ error: 'يرجى إدخال رقم الهاتف المسجل لتأكيد الهوية' }, { status: 400 })
      }

      const inputPhone = normalizePhone(phone)
      if (inputPhone !== normalizedRecordPhone) {
        return NextResponse.json({
          error: 'رقم الهاتف المدخل غير مطابق للرقم المسجل بالسجل الطبي'
        }, { status: 400 })
      }

      // Generate 6-digit OTP
      const otpCode = generateSixDigitCode()
      const hashedOtp = await hashPassword(otpCode)
      const expiresAt = Date.now() + 10 * 60 * 1000 // 10 minutes

      // Sign challenge token (stateless & tamper-proof)
      const challengeToken = await createSessionToken({
        role: 'otp_challenge',
        clinicId: clinic.id,
        slug,
        recordId: decodedId,
        recordType,
        phone: normalizedRecordPhone,
        hashedOtp,
        expiresAt
      })

      const recordTitle = recordType === 'prescription' ? 'الروشتة الطبية' : 'الفاتورة الإلكترونية'
      const whatsappMsg = `مرحباً بك في ${clinic.clinicName || 'Yalla Clinic'}.\nرمز التحقق الخاص بك لفتح ${recordTitle} هو: *${otpCode}*\nصلاحية الرمز 10 دقائق. يُرجى عدم مشاركته مع أي شخص.`
      // Outside production the code is shown on screen instead of being sent.
      const showCode = process.env.NODE_ENV !== 'production'
      const sent = showCode || await sendPatientCodeOnWhatsApp({
        clinicId: String(clinic.id),
        phone: normalizedRecordPhone,
        message: whatsappMsg,
        idempotencyKey: `record_otp_${crypto.randomUUID()}`,
      })
      if (!sent) {
        return NextResponse.json(
          { error: 'تعذر إرسال رمز التحقق على واتساب حالياً. اطلب من استقبال العيادة يبعتلك الرابط مرة تانية.', code: 'OTP_NOT_DELIVERED' },
          { status: 503, headers: noStore },
        )
      }

      return NextResponse.json({
        success: true,
        message: 'تم إرسال رمز التحقق على واتساب رقمك المسجل',
        maskedPhone: maskPhoneNumber(normalizedRecordPhone),
        challengeToken,
        demoCode: showCode ? otpCode : undefined,
      }, { headers: noStore })
    }

    // -------------------------------------------------------------
    // ACTION: VERIFY OTP
    // -------------------------------------------------------------
    if (action === 'verify-otp') {
      if (!code || !challengeToken) {
        return NextResponse.json({ error: 'يرجى إدخال رمز التحقق' }, { status: 400 })
      }

      const challengeSession = await verifySessionToken(challengeToken)
      if (!challengeSession.valid || !challengeSession.payload) {
        return NextResponse.json({ error: 'جلسة التحقق غير صالحة أو منتهية، يرجى طلب رمز جديد' }, { status: 400 })
      }

      const payload = challengeSession.payload
      if (
        payload.role !== 'otp_challenge' ||
        payload.clinicId !== clinic.id ||
        payload.recordId !== decodedId ||
        payload.recordType !== recordType
      ) {
        return NextResponse.json({ error: 'رمز التحقق غير متطابق مع هذا السجل الطبي' }, { status: 400 })
      }

      if (Date.now() > Number(payload.expiresAt || 0)) {
        return NextResponse.json({ error: 'انتهت صلاحية رمز التحقق، يرجى طلب رمز جديد' }, { status: 400 })
      }

      // 5 tries per code, and a used code can never be replayed.
      const tries = await limitAction('record-otp-verify', String(challengeToken), 5, 15 * 60_000)
      if (tries) {
        recordSecurityEvent({ type: 'OTP_LOCKED', request: req, route: 'patient/record-otp', clinicId: String(clinic.id) })
        return tries
      }
      const isValidCode = await verifyPassword(String(code).trim(), String(payload.hashedOtp))
      if (!isValidCode) {
        return NextResponse.json({ error: 'رمز التحقق غير صحيح، يرجى التأكد وإعادة المحاولة' }, { status: 400 })
      }

      if (await limitAction('record-otp-used', String(challengeToken), 1, 15 * 60_000)) {
        return NextResponse.json({ error: 'الرمز ده اتستخدم قبل كده، اطلب رمز جديد' }, { status: 400 })
      }

      // Success: Issue trusted patient session cookie (valid 30 days)
      const patientToken = await createSessionToken({
        role: 'patient',
        name: recordPatientName,
        phone: payload.phone,
        clinicId: clinic.id,
        slug,
        patientId: recordPatientId || decodedId
      })

      const response = NextResponse.json({
        success: true,
        message: 'تم تأكيد الهوية بنجاح',
      }, {
        headers: {
          'Cache-Control': 'private, no-store',
          'X-Robots-Tag': 'noindex, nofollow'
        }
      })

      // Set HttpOnly Secure patient_session cookie
      response.cookies.set('patient_session', patientToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 30 * 24 * 60 * 60 // 30 days
      })

      return response
    }

    return NextResponse.json({ error: 'إجراء غير مدعوم' }, { status: 400 })
  } catch (error: any) {
    if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('record-otp error:', error instanceof Error ? error.message : 'UNKNOWN')
    return NextResponse.json({ error: 'تعذر التحقق حالياً. حاول مرة أخرى.' }, { status: 500 })
  }
}
