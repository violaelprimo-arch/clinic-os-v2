'use client'

import { useEffect, useState } from 'react'
import { PremiumLanding } from '@/components/clinic/PremiumLanding'
import { useLanguage } from '@/context/LanguageContext'
import { getPublicBookingServices } from '@/lib/public-booking-services'
import { normalizeBookingPageConfig } from '@/lib/booking-page-config'

/**
 * Isolated same-origin preview. It never writes to Firebase and never
 * fetches private clinic credentials. All content comes from the owner's
 * unsaved public-facing draft via a checked parent message.
 */
export default function OwnerClinicPreviewPage() {
  const [draft, setDraft] = useState<Record<string, any> | null>(null)
  const { isRtl } = useLanguage()

  useEffect(() => {
    if (window.parent === window) return
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin ||
          event.source !== window.parent ||
          event.data?.type !== 'OWNER_CLINIC_PREVIEW' ||
          !event.data?.clinic || typeof event.data.clinic !== 'object' ||
          Array.isArray(event.data.clinic)) return
      const clinic = event.data.clinic as Record<string, any>
      // Only allow public presentation fields into the preview component.
      setDraft({
        id: String(clinic.id || 'unsaved'),
        slug: String(clinic.slug || 'preview'),
        clinicName: String(clinic.clinicName || ''),
        doctorName: String(clinic.doctorName || ''),
        doctorTitle: String(clinic.doctorTitle || ''),
        specialty: String(clinic.specialty || ''),
        heroImage: String(clinic.heroImage || ''),
        heroSubtitle: String(clinic.heroSubtitle || ''),
        certificationTitle: String(clinic.certificationTitle || ''),
        certificationEntity: String(clinic.certificationEntity || ''),
        doctorRating: clinic.doctorRating || null,
        experienceYears: clinic.experienceYears || null,
        logoUrl: String(clinic.logoUrl || ''),
        primaryColor: String(clinic.primaryColor || '#087CF4'),
        secondaryColor: String(clinic.secondaryColor || '#0284C7'),
        clinicAddress: String(clinic.clinicAddress || ''),
        clinicPhone: String(clinic.clinicPhone || ''),
        mapsLink: String(clinic.mapsLink || ''),
        branches: Array.isArray(clinic.branches) ? clinic.branches : [],
        services: Array.isArray(clinic.services) ? clinic.services : undefined,
        bookingPageConfig: normalizeBookingPageConfig(clinic.bookingPageConfig),
      })
    }
    window.addEventListener('message', onMessage)
    window.parent.postMessage({ type: 'OWNER_CLINIC_PREVIEW_READY' }, window.location.origin)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  if (!draft) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 font-bold" dir="rtl">
        جاري تحميل معاينة صفحة الحجز…
      </div>
    )
  }

  return (
    // Preview is visual only, to prevent submitting any real appointment.
    <div className="[&_a]:pointer-events-none [&_button]:pointer-events-none">
      <PremiumLanding clinic={draft} services={getPublicBookingServices(draft, isRtl)} isPreview />
    </div>
  )
}
