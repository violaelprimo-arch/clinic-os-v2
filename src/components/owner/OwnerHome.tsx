'use client'

import type { ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Building,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  Globe,
  Inbox,
  Megaphone,
  Plus,
  Wallet,
} from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { doctorDisplayName } from '@/lib/utils'
import type { OwnerTab } from './OwnerNavigationContext'

export type OwnerBillingFilter = 'all' | 'unpaid' | 'expiring_soon'

export interface OwnerHomeProps {
  clinics: any[]
  requests: any[]
  /** Package price for a clinic (same rule as the billing page). */
  priceOf: (clinic: any) => number
  totalRemaining: number
  onNavigate: (tab: OwnerTab) => void
  onOpenBilling: (filter: OwnerBillingFilter) => void
  onOpenClinics: (filter: 'all' | 'active' | 'inactive') => void
  onAddClinic: () => void
  onEditClinic: (clinic: any) => void
  onRecordPayment: (clinic: any | null) => void
  onCreateFromRequest: (request: any) => void
  onExportBackup: () => void
}

const DAY = 86_400_000

function daysUntil(date?: string) {
  if (!date) return null
  const t = new Date(date).getTime()
  if (!Number.isFinite(t)) return null
  return Math.ceil((t - Date.now()) / DAY)
}

function paidOf(c: any, price: number) {
  return Number(c.paidAmount ?? (c.isPaid ? price : 0)) || 0
}

/** Owner landing page: platform numbers that matter and the work waiting today. */
export function OwnerHome(props: OwnerHomeProps) {
  const { isRtl, tDynamic } = useLanguage()
  const locale = isRtl ? 'ar-EG' : 'en-US'
  const currency = isRtl ? 'ج.م' : 'EGP'
  const fmt = (n: number) => n.toLocaleString(locale)
  const { clinics, requests, priceOf } = props

  const active = clinics.filter((c) => c.isActive !== false)
  const paused = clinics.length - active.length
  const newRequests = requests
    .filter((r) => r.status === 'new')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  const expiring = clinics
    .map((c) => ({ c, days: daysUntil(c.expirationDate) }))
    .filter((x) => x.days !== null && x.days <= 7 && x.c.isActive !== false)
    .sort((a, b) => (a.days ?? 0) - (b.days ?? 0))
  const unpaid = clinics
    .map((c) => {
      const price = priceOf(c)
      return { c, due: Math.max(0, price - paidOf(c, price)) }
    })
    .filter((x) => x.due > 0)
    .sort((a, b) => b.due - a.due)
  const recent = [...clinics]
    .sort((a, b) => String(b.createdAt || b.activationDate || '').localeCompare(String(a.createdAt || a.activationDate || '')))
    .slice(0, 5)

  const todo: { key: string; tone: 'blue' | 'amber' | 'rose'; icon: ReactNode; title: string; sub: string; action: string; run: () => void }[] = [
    ...newRequests.slice(0, 4).map((r) => ({
      key: 'r-' + r.id,
      tone: 'blue' as const,
      icon: <Inbox />,
      title: (isRtl ? 'طلب انضمام: ' : 'Join request: ') + (r.doctorName ? doctorDisplayName(r.doctorName, isRtl) : r.clinicName || ''),
      sub: [r.specialty, r.governorate].filter(Boolean).map((x: string) => tDynamic(x)).join(' · '),
      action: isRtl ? 'إنشاء العيادة' : 'Create clinic',
      run: () => props.onCreateFromRequest(r),
    })),
    ...expiring.slice(0, 4).map(({ c, days }) => ({
      key: 'e-' + c.id,
      tone: (days ?? 0) < 0 ? ('rose' as const) : ('amber' as const),
      icon: <CalendarClock />,
      title: c.clinicName || c.slug,
      sub:
        (days ?? 0) < 0
          ? isRtl ? `الاشتراك انتهى من ${Math.abs(days ?? 0)} يوم` : `Subscription ended ${Math.abs(days ?? 0)} days ago`
          : isRtl ? `الاشتراك ينتهي خلال ${days} يوم` : `Subscription ends in ${days} days`,
      action: isRtl ? 'تجديد / تعديل' : 'Renew / edit',
      run: () => props.onEditClinic(c),
    })),
    ...unpaid.slice(0, 4).map(({ c, due }) => ({
      key: 'u-' + c.id,
      tone: 'rose' as const,
      icon: <Wallet />,
      title: c.clinicName || c.slug,
      sub: isRtl ? `متبقي ${fmt(due)} ${currency}` : `${fmt(due)} ${currency} outstanding`,
      action: isRtl ? 'تسجيل سداد' : 'Record payment',
      run: () => props.onRecordPayment(c),
    })),
  ]

  const stats = [
    {
      key: 'clinics',
      icon: <Building />,
      label: isRtl ? 'العيادات النشطة' : 'Active clinics',
      value: fmt(active.length),
      sub: isRtl ? `من ${fmt(clinics.length)} عيادة${paused ? ` · ${fmt(paused)} موقوفة` : ''}` : `of ${fmt(clinics.length)}${paused ? ` · ${fmt(paused)} paused` : ''}`,
      tone: 'text-[#087CF4] bg-[#087CF4]/10',
      run: () => props.onOpenClinics('all'),
    },
    {
      key: 'requests',
      icon: <Inbox />,
      label: isRtl ? 'طلبات انضمام جديدة' : 'New join requests',
      value: fmt(newRequests.length),
      sub: isRtl ? 'في انتظار التواصل' : 'Waiting for a reply',
      tone: 'text-violet-600 bg-violet-500/10 dark:text-violet-300',
      run: () => props.onNavigate('clinic-requests'),
    },
    {
      key: 'expiring',
      icon: <CalendarClock />,
      label: isRtl ? 'اشتراكات تنتهي قريباً' : 'Expiring soon',
      value: fmt(expiring.length),
      sub: isRtl ? 'خلال 7 أيام أو منتهية' : 'Within 7 days or ended',
      tone: 'text-amber-600 bg-amber-500/10 dark:text-amber-300',
      run: () => props.onOpenBilling('expiring_soon'),
    },
    {
      key: 'due',
      icon: <Wallet />,
      label: isRtl ? 'مبالغ لم تُحصّل' : 'Outstanding',
      value: `${fmt(props.totalRemaining)}`,
      unit: currency,
      sub: isRtl ? `${fmt(unpaid.length)} عيادة لم تسدد بالكامل` : `${fmt(unpaid.length)} clinics not fully paid`,
      tone: 'text-rose-600 bg-rose-500/10 dark:text-rose-300',
      run: () => props.onOpenBilling('unpaid'),
    },
  ]

  const toneRing: Record<string, string> = {
    blue: 'bg-[#087CF4]/10 text-[#087CF4]',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-300',
    rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-300',
  }

  const quick = [
    { key: 'add', icon: <Plus />, label: isRtl ? 'إضافة عيادة' : 'Add clinic', run: props.onAddClinic, primary: true },
    { key: 'pay', icon: <CreditCard />, label: isRtl ? 'تسجيل سداد' : 'Record payment', run: () => props.onRecordPayment(null) },
    { key: 'campaigns', icon: <Megaphone />, label: isRtl ? 'حملة واتساب للأطباء' : 'Doctor WhatsApp campaign', run: () => props.onNavigate('campaigns') },
    { key: 'landing', icon: <Globe />, label: isRtl ? 'تعديل الموقع الرئيسي' : 'Edit the public website', run: () => props.onNavigate('landing') },
    { key: 'backup', icon: <Download />, label: isRtl ? 'تنزيل نسخة احتياطية' : 'Download a backup', run: props.onExportBackup },
  ]

  return (
    <div className="space-y-5" data-owner-page="home">
      <div className="motion-stagger grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={s.run}
            data-owner-stat={s.key}
            className="motion-enter motion-lift group flex cursor-pointer flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-start shadow-sm transition-colors hover:border-[#087CF4]/40 dark:border-white/10 dark:bg-card sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{s.label}</span>
              <span className={`grid size-9 place-items-center rounded-xl [&_svg]:size-[1.1rem] ${s.tone}`}>{s.icon}</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black tabular-nums text-[#061A38] dark:text-white sm:text-3xl">{s.value}</span>
              {s.unit && <span className="text-xs font-bold text-slate-500">{s.unit}</span>}
            </div>
            <span className="flex items-center justify-between gap-2 text-[0.6875rem] font-medium text-slate-500 dark:text-slate-400">
              <span className="truncate">{s.sub}</span>
              <ArrowLeft className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 ltr:rotate-180" />
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="motion-enter rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-card">
          <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 dark:border-white/10 sm:px-5">
            <h2 className="flex items-center gap-2 text-sm font-black text-[#061A38] dark:text-white">
              <AlertTriangle className="size-4 text-amber-500" />
              {isRtl ? 'يحتاج انتباهك' : 'Needs your attention'}
            </h2>
            {todo.length > 0 && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-black tabular-nums text-slate-600 dark:bg-white/10 dark:text-slate-300">
                {fmt(todo.length)}
              </span>
            )}
          </header>
          {todo.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <span className="grid size-12 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                <CheckCircle2 className="size-6" />
              </span>
              <p className="text-sm font-black text-[#061A38] dark:text-white">{isRtl ? 'كله تمام' : 'All clear'}</p>
              <p className="text-xs text-slate-500">
                {isRtl ? 'لا توجد طلبات جديدة أو اشتراكات منتهية أو مبالغ متأخرة.' : 'No new requests, ending subscriptions or overdue payments.'}
              </p>
            </div>
          ) : (
            <ul className="motion-stagger divide-y divide-slate-100 dark:divide-white/10">
              {todo.map((t) => (
                <li key={t.key} className="motion-enter flex items-center gap-3 px-4 py-3 sm:px-5">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-xl [&_svg]:size-4 ${toneRing[t.tone]}`}>{t.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-[#061A38] dark:text-white">{t.title}</p>
                    {t.sub && <p className="truncate text-[0.6875rem] text-slate-500 dark:text-slate-400">{t.sub}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={t.run}
                    className="motion-press shrink-0 cursor-pointer rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-[#087CF4] transition-colors hover:border-[#087CF4]/40 hover:bg-[#087CF4]/5 dark:border-white/10"
                  >
                    {t.action}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-5">
          <section className="motion-enter rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-card">
            <h2 className="mb-3 text-sm font-black text-[#061A38] dark:text-white">{isRtl ? 'إجراءات سريعة' : 'Quick actions'}</h2>
            <div className="space-y-2">
              {quick.map((q) => (
                <button
                  key={q.key}
                  type="button"
                  onClick={q.run}
                  data-primary={q.primary ? '' : undefined}
                  className={`motion-press flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-bold transition-colors [&_svg]:size-4 ${
                    q.primary
                      ? 'bg-[#087CF4] text-white hover:bg-[#0769D1]'
                      : 'border border-slate-200 text-slate-700 hover:border-[#087CF4]/40 hover:bg-[#F4FAFF] dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5'
                  }`}
                >
                  {q.icon}
                  <span className="flex-1">{q.label}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="motion-enter rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-card">
            <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-white/10">
              <h2 className="text-sm font-black text-[#061A38] dark:text-white">{isRtl ? 'أحدث العيادات' : 'Latest clinics'}</h2>
              <button type="button" onClick={() => props.onOpenClinics('all')} className="cursor-pointer text-xs font-bold text-[#087CF4] hover:underline">
                {isRtl ? 'عرض الكل' : 'View all'}
              </button>
            </header>
            {recent.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">{isRtl ? 'لا توجد عيادات بعد.' : 'No clinics yet.'}</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/10">
                {recent.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => props.onEditClinic(c)}
                      className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-start hover:bg-slate-50 dark:hover:bg-white/5"
                    >
                      <span className={`size-2 shrink-0 rounded-full ${c.isActive !== false ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-[#061A38] dark:text-white">{c.clinicName || c.slug}</span>
                        <span className="block truncate text-[0.6875rem] text-slate-500">
                          {c.doctorName ? doctorDisplayName(c.doctorName, isRtl) : c.slug}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
