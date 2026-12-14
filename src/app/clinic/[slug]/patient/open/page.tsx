'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { Loader2, ShieldAlert } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { PatientHeroAura } from '@/components/clinic/patient/YallaPatientMotion'
import { serverMessage } from '@/lib/utils'

/**
 * Landing page of the booking QR code / "open my file" button.
 * The link carries the patient code plus a signed, expiring token; the
 * server checks it and opens a short patient session, then the portal loads.
 */
export default function OpenPatientFilePage() {
  const router = useRouter()
  const params = useParams()
  const slug = (params?.slug as string) || ''
  const { isRtl, dir } = useLanguage()
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const search = new URLSearchParams(window.location.search)
    const patientCode = (search.get('c') || '').trim()
    const token = (search.get('t') || '').trim()
    setCode(patientCode)
    // Drop the token from the address bar and history once read.
    window.history.replaceState(null, '', window.location.pathname)

    if (!patientCode || !token) {
      router.replace(`/clinic/${slug}/patient/login${patientCode ? `?code=${encodeURIComponent(patientCode)}` : ''}`)
      return
    }

    void (async () => {
      try {
        const res = await fetch('/api/patient/code-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ slug, mode: 'qr', patientCode, token }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.success) {
          setError(serverMessage(data.error, isRtl) || (isRtl ? 'الرابط ده مش صالح' : 'This link is not valid'))
          return
        }
        localStorage.setItem('patient_auth', JSON.stringify({
          phone: data.patient.phone,
          name: data.patient.name,
          age: data.patient.age,
          patientCode: data.patient.patientCode,
          clinic_id: data.patient.clinic_id,
          clinicSlug: slug,
        }))
        router.replace(`/clinic/${slug}/patient`)
      } catch {
        setError(isRtl ? 'تعذر فتح الملف، تأكد من الإنترنت وجرّب تاني' : 'Could not open the file. Check your connection and try again.')
      }
    })()
  }, [slug, router, isRtl])

  return (
    <div dir={dir} className="min-h-screen relative overflow-hidden bg-[#F1F7FC] dark:bg-[#050d1a] flex items-center justify-center p-4">
      <PatientHeroAura />
      <div className="relative z-10 w-full max-w-sm rounded-[28px] bg-white/95 p-6 text-center shadow-2xl ring-1 ring-[#087BFF]/15 dark:bg-[#081526]/95 dark:ring-slate-800">
        {error ? (
          <div className="space-y-4">
            <ShieldAlert className="mx-auto size-10 text-amber-500" />
            <p className="text-sm font-black text-slate-900 dark:text-white">{error}</p>
            <Link
              href={`/clinic/${slug}/patient/login${code ? `?code=${encodeURIComponent(code)}` : ''}`}
              className="motion-press flex h-11 w-full items-center justify-center rounded-2xl bg-[#087CF4] text-sm font-black text-white hover:bg-[#0769D1]"
            >
              {isRtl ? 'ادخل بالكود ورقم الموبايل' : 'Sign in with code and mobile'}
            </Link>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-4">
            <Loader2 className="size-8 animate-spin text-[#087CF4]" />
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">{isRtl ? 'بنفتح ملفك الطبي…' : 'Opening your medical file…'}</p>
          </div>
        )}
      </div>
    </div>
  )
}
