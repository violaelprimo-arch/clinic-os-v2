import { NextRequest, NextResponse } from 'next/server'
import { trialSubmissionSchema } from '@/lib/landing-config'
import { createDocument, writeDocument } from '@/lib/server/firebase-rest'
import { referralFieldsForTrialRequest } from '@/lib/server/referral-service'
import { requestDeviceId, requestIpHash } from '@/lib/server/referral-http'
import { readReferralSettings } from '@/lib/server/referral-store'
import { scheduleBackgroundTask } from '@/lib/server/background-task'
import { sendTrialSupportAlert } from '@/lib/server/trial-support-alert'
import { readLandingConfig } from '@/lib/server/landing-store'
import {
  ApiError,
  apiFailure,
  assertSameOrigin,
  enforceSubmissionLimit,
  readJson,
} from '@/lib/server/owner-access'

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request)
    const rawBody = await readJson(request)
    const result = trialSubmissionSchema.safeParse(rawBody)
    if (!result.success) {
      const fieldErrors: Record<string, string> = {}
      for (const issue of result.error.issues) {
        const field = String(issue.path[0] || 'general')
        if (!fieldErrors[field]) {
          fieldErrors[field] = issue.message
        }
      }
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_TRIAL',
          error: 'راجع اسم الطبيب والعيادة والتخصص ورقم الهاتف والبريد.',
          fieldErrors,
        },
        { status: 400 },
      )
    }

    // Anti-spam honeypot detection
    if (result.data.website && result.data.website.length > 0) {
      throw new ApiError(400, 'SPAM_DETECTED', 'تم اكتشاف نشاط غير صالح.')
    }

    const config = await readLandingConfig().catch(
      () => ({ trialDaysCount: 7, visibility: { showTrialBanner: true } } as any),
    )
    if (
      config?.visibility?.showTrialBanner === false &&
      !result.data.governorate &&
      !result.data.address
    ) {
      throw new ApiError(403, 'TRIAL_CLOSED', 'طلبات التجربة غير متاحة حاليًا.')
    }
    await enforceSubmissionLimit(request, 'trial')

    const { website: _website, ...data } = result.data

    // Generate readable sequential request number
    const randomSuffix = Math.floor(10000 + Math.random() * 90000)
    const requestNumber = `REQ-${new Date().getFullYear()}-${randomSuffix}`
    const now = new Date().toISOString()

    // Signup from a referral invite page: keep the token (and anti-abuse
    // fingerprints) so the owner's "create clinic" step can link it.
    const referral = await referralFieldsForTrialRequest(
      (rawBody as any)?.referralToken,
      await requestIpHash(request),
      requestDeviceId(request, (rawBody as any)?.deviceId),
    ).catch(() => ({} as Record<string, string>))
    const referralTrialDays = 'referralToken' in referral ? (await readReferralSettings()).inviteeTrialDays : 0

    const requestPayload = {
      ...data,
      ...referral,
      requestNumber,
      trialDays: referralTrialDays || config.trialDaysCount || 7,
      status: 'new' as const,
      internalNotes: '',
      rejectionReason: '',
      createdClinicId: null,
      createdClinicSlug: null,
      createdAt: now,
      updatedAt: now,
    }

    // Save request to Firestore
    const requestId = await createDocument('trial_requests', requestPayload)

    // Create persistent owner notification
    try {
      await createDocument('notifications', {
        recipientType: 'owner',
        recipientTarget: 'owner',
        title: 'طلب عيادة جديد',
        body: `طلب عيادة جديد (${requestNumber}) من د. ${data.doctorName} - ${data.clinicName} (${data.specialty})`,
        type: 'new_clinic_request',
        requestId: requestId || requestNumber,
        requestNumber,
        doctorName: data.doctorName,
        clinicName: data.clinicName,
        phone: data.phone,
        email: data.email,
        isRead: false,
        read: false,
        createdAt: now,
      })
    } catch (notifErr) {
      console.warn('Could not persist owner notification')
    }

    // WhatsApp alert to the support number(s); never delays or fails the request.
    const savedId = requestId || ''
    const ownerPanelUrl = `${request.nextUrl.origin}/owner`
    scheduleBackgroundTask(async () => {
      const outcome = await sendTrialSupportAlert(
        {
          requestId: savedId || requestNumber,
          requestNumber,
          doctorName: data.doctorName,
          clinicName: data.clinicName,
          specialty: data.specialty,
          phone: data.phone,
          email: data.email,
          governorate: data.governorate,
          city: data.city,
          address: data.address,
          mapsLink: data.mapsLink,
          expectedPatientsPerDay: data.expectedPatientsPerDay,
          wantsTraining: data.wantsTraining,
          wantsDataTransfer: data.wantsDataTransfer,
          doctorPhotoUrl: data.doctorPhotoUrl,
          branchPhotoUrl: data.branchPhotoUrl,
        },
        ownerPanelUrl,
      )
      if (outcome.status !== 'sent') {
        console.warn('Trial support alert not delivered:', outcome.status, outcome.error || '')
      }
      if (savedId) {
        await writeDocument(
          `trial_requests/${savedId}`,
          {
            supportAlert: {
              status: outcome.status,
              delivered: outcome.delivered,
              recipients: outcome.recipients,
              error: outcome.error || '',
              at: new Date().toISOString(),
            },
          },
          true,
        )
      }
    }, 'trial-support-alert')

    return NextResponse.json(
      {
        success: true,
        requestNumber,
        requestId,
        message: 'تم إرسال طلب تسجيل العيادة بنجاح! سيتواصل معك فريقنا قريباً.',
      },
      { status: 201 },
    )
  } catch (error) {
    return apiFailure(error)
  }
}
