'use client'

import { useState } from 'react'
import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import { OwnerSection } from './OwnerFormParts'

interface SecurityEvent {
  id: string
  type: string
  route: string
  clinicId: string
  source: string
  createdAt: string
}

const LABELS: Record<string, { ar: string; en: string }> = {
  LOGIN_FAILED: { ar: 'محاولة دخول غلط', en: 'Failed login' },
  LOGIN_LOCKED: { ar: 'قفل دخول مؤقت', en: 'Login temporarily locked' },
  OTP_LOCKED: { ar: 'محاولات كتير على كود تحقق', en: 'Too many verification code attempts' },
  PATIENT_LOOKUP_LOCKED: { ar: 'محاولات كتير على أكواد المرضى', en: 'Too many patient code attempts' },
  PASSWORD_CHANGED: { ar: 'تغيير كلمة سر', en: 'Password changed' },
  PERMISSIONS_CHANGED: { ar: 'تغيير صلاحيات', en: 'Permissions changed' },
  UPLOAD_REJECTED: { ar: 'رفع ملف ممنوع', en: 'Upload rejected' },
  WEBHOOK_REJECTED: { ar: 'طلب خارجي بدون توقيع صحيح', en: 'Unsigned external request' },
  SERVER_ERROR: { ar: 'خطأ في السيرفر', en: 'Server error' },
}

/** Closed sections stay mounted, so the log is read only when the owner asks. */
function SecurityEventList() {
  const { isRtl } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [events, setEvents] = useState<SecurityEvent[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const response = await fetch('/api/owner/security-events', { cache: 'no-store' })
      if (!response.ok) throw new Error('LOAD_FAILED')
      const data = (await response.json()) as { events: SecurityEvent[] }
      setEvents(data.events)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-3">
      <Button type="button" variant="outline" disabled={loading} onClick={() => void load()} className="h-10 cursor-pointer rounded-xl text-sm font-bold">
        {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
        {events ? L('تحديث', 'Refresh') : L('عرض السجل', 'Show log')}
      </Button>
      {failed && <p role="alert" className="text-sm font-bold text-rose-600">{L('مقدرناش نفتح السجل، جرّب تاني.', 'Could not open the log. Try again.')}</p>}
      {!failed && events?.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">{L('مفيش أي نشاط مشبوه متسجل.', 'No suspicious activity recorded.')}</p>}
      {!failed && Boolean(events?.length) && (
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-white/5 dark:border-white/10">
          {events?.map((event) => (
            <li key={event.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
              <span className="font-bold text-[#061A38] dark:text-white">{LABELS[event.type] ? L(LABELS[event.type].ar, LABELS[event.type].en) : event.type}</span>
              <time dateTime={event.createdAt} className="text-xs text-slate-500 dark:text-slate-400">
                {new Date(event.createdAt).toLocaleString(isRtl ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })}
              </time>
              <span dir="ltr" className="w-full truncate text-start text-xs text-slate-500 dark:text-slate-400">
                {[event.route, event.clinicId, event.source && `#${event.source}`].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function OwnerSecurityLog() {
  const { isRtl } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  return (
    <OwnerSection
      collapsible
      defaultOpen={false}
      icon={ShieldCheck}
      title={L('سجل الأمان', 'Security log')}
      hint={L('آخر 100 نشاط مشبوه. الرمز # بيميّز المصدر من غير ما يكشف عنوانه', 'Last 100 suspicious events. The # tag tells sources apart without revealing their address')}
    >
      <SecurityEventList />
    </OwnerSection>
  )
}
