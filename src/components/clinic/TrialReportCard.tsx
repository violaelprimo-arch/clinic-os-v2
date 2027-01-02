'use client'

import { useEffect, useState } from 'react'
import { CalendarCheck2, ClipboardList, Eye, MoonStar, Stethoscope, Users } from 'lucide-react'
import { trialReportWindow, type TrialReport } from '@/lib/trial-report'

/**
 * "What your trial did" for the doctor, in the last two days of the free trial
 * and a week after. Real counts only, zeros included.
 */
export function TrialReportCard({ slug, clinic, isRtl, onSubscribe }: { slug: string; clinic: any; isRtl: boolean; onSubscribe?: () => void }) {
  const [report, setReport] = useState<TrialReport | null>(null)
  const visible = Boolean(trialReportWindow(clinic)?.visible)

  useEffect(() => {
    if (!visible) return
    let alive = true
    fetch(`/api/clinic/${encodeURIComponent(slug)}/trial-report`, { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (alive && json?.report) setReport(json.report) })
      .catch(() => {})
    return () => { alive = false }
  }, [slug, visible])

  if (!visible || !report) return null
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const items = [
    { icon: CalendarCheck2, value: report.onlineBookings, label: L('حجز أونلاين من غير مكالمة', 'online bookings with no phone call') },
    { icon: MoonStar, value: report.nightBookings, label: L('منهم بين 9 بالليل و9 الصبح', 'of them between 9 PM and 9 AM') },
    { icon: Eye, value: report.trackedPatients, label: L('حجز صاحبه تابع دوره من موبايله', 'bookings where the patient followed their turn') },
    { icon: Users, value: report.patients, label: L('مريض اتسجل', 'patients booked') },
    { icon: Stethoscope, value: report.completedVisits, label: L('كشف خلص', 'visits completed') },
    { icon: ClipboardList, value: report.prescriptions, label: L('روشتة اتكتبت', 'prescriptions written') },
  ]
  const ends = report.daysLeft > 1 ? L('التجربة بتخلص بعد يومين', 'Your trial ends in two days')
    : report.daysLeft === 1 ? L('التجربة بتخلص بكرة', 'Your trial ends tomorrow')
      : report.daysLeft === 0 ? L('آخر يوم في التجربة', 'Last day of your trial')
        : L('التجربة خلصت', 'Your trial has ended')

  return (
    <section aria-label={L('نتيجة التجربة', 'Trial result')} className="yalla-card mx-4 mt-4 border border-[#087CF4]/25 p-4 md:mx-6 2xl:mx-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-foreground">{L('عملت إيه في التجربة؟', 'What did your trial do?')}</h2>
          <p className="text-xs text-muted-foreground">{ends}. {L('الأرقام من حجوزات عيادتك نفسها.', 'The numbers come from your own clinic.')}</p>
        </div>
        {onSubscribe && <button type="button" onClick={onSubscribe} className="motion-press yalla-gradient-btn min-h-11 rounded-xl px-5 text-sm font-bold text-white">{L('كمّل واشترك', 'Keep going')}</button>}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {items.map(({ icon: Icon, value, label }) => (
          <div key={label} className="flex flex-col-reverse justify-end rounded-xl bg-secondary/50 p-3">
            <dt className="mt-1 text-xs leading-5 text-muted-foreground">{label}</dt>
            <dd className="flex items-center gap-2 text-2xl font-black tabular-nums text-foreground"><Icon className="h-4 w-4 text-[#087CF4]" aria-hidden="true" />{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
