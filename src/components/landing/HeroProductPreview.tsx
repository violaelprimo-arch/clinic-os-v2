'use client'

import React, { useEffect, useState } from 'react'
import { Check } from 'lucide-react'

/**
 * Lightweight, illustrative product preview for the landing hero.
 * Pure HTML/CSS (no WebGL, no images) so it paints instantly; the only
 * motion is a ticking timer and CSS entrance/float animations.
 * All names and numbers are sample content, not real patients.
 */
export function HeroProductPreview({ isRtl, animate = true }: { isRtl: boolean; animate?: boolean }) {
  const [seconds, setSeconds] = useState(7 * 60 + 42)
  useEffect(() => {
    if (!animate) return
    const id = window.setInterval(() => setSeconds((s) => (s >= 14 * 60 ? 5 * 60 : s + 1)), 1000)
    return () => window.clearInterval(id)
  }, [animate])
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const rows = [
    { n: 17, name: L('منى السيد', 'Mona El-Sayed'), svc: L('كشف', 'Consultation'), pay: L('لم يُدفع', 'Unpaid'), paid: false, urgent: true },
    { n: 18, name: L('يوسف خالد', 'Youssef Khaled'), svc: L('استشارة', 'Follow-up'), pay: L('مدفوع', 'Paid'), paid: true },
    { n: 19, name: L('هالة مصطفى', 'Hala Mostafa'), svc: L('كشف', 'Consultation'), pay: L('مدفوع', 'Paid'), paid: true },
    { n: 20, name: L('عمر حسن', 'Omar Hassan'), svc: L('متابعة', 'Review'), pay: L('مدفوع', 'Paid'), paid: true },
  ]
  const kpis = [
    { label: L('حجوزات النهارده', 'Bookings today'), value: '24', sub: L('١٨ أونلاين', '18 online'), tone: 'text-slate-900', spark: '#087CF4' },
    { label: L('في الانتظار', 'Waiting'), value: '6', sub: L('أطول انتظار ١٨ د', 'Longest wait 18m'), tone: 'text-amber-500' },
    { label: L('خلصوا', 'Done'), value: '15', sub: L('متوسط ١٤ د', 'Avg. 14 min'), tone: 'text-emerald-600' },
    { label: L('المحصّل', 'Collected'), value: '7,450', sub: L('ج.م', 'EGP'), tone: 'text-slate-900', spark: '#10B981' },
  ]
  const nav = [L('لوحة الاستقبال', 'Reception'), L('مساحة الدكتور', 'Doctor'), L('حجز جديد', 'New booking'), L('سجل المرضى', 'Patients'), L('الحسابات', 'Accounts'), L('التقارير', 'Reports')]

  return (
    <div className="relative mx-auto max-w-5xl" dir={isRtl ? 'rtl' : 'ltr'} aria-hidden="true">
      {/* glow */}
      <div className="pointer-events-none absolute -inset-x-10 -top-10 bottom-0 rounded-[48px] bg-[#087CF4]/25 blur-3xl" />

      <div className="hero-preview-enter relative overflow-hidden rounded-[22px] border border-white/10 bg-[#0B1E45] shadow-[0_40px_120px_-30px_rgba(2,12,40,0.9)]">
        <div className="flex">
          {/* sidebar */}
          <div className="hidden w-44 shrink-0 flex-col gap-1 bg-gradient-to-b from-[#0B1E45] to-[#06132E] p-3 sm:flex">
            <img src="/brand/yalla-clinic/logo-dark-bg.webp" alt="" className="mb-3 h-6 w-auto self-start" />
            {nav.map((item, i) => (
              <span
                key={item}
                className={`rounded-lg px-3 py-2 text-[11px] font-bold ${
                  i === 0 ? 'relative bg-white/[0.09] text-white before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full before:bg-[#02CFF3]' : 'text-white/50'
                }`}
              >
                {item}
              </span>
            ))}
          </div>

          {/* content */}
          <div className="min-w-0 flex-1 space-y-3 bg-[#F4F7FC] p-3 sm:p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-black text-slate-900">{L('صباح الخير، د. سارة', 'Good morning, Dr. Sara')}</p>
                <p className="text-[10px] font-semibold text-slate-500">{L('فرع مدينة نصر', 'Nasr City branch')}</p>
              </div>
              <span className="rounded-lg bg-[#087CF4] px-3 py-1.5 text-[10px] font-black text-white">+ {L('حجز جديد', 'New booking')}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {kpis.map((k, i) => (
                <div key={k.label} className="hero-preview-pop rounded-xl border border-slate-200/70 bg-white p-2.5" style={{ animationDelay: `${200 + i * 70}ms` }}>
                  <p className="text-[9px] font-bold text-slate-500">{k.label}</p>
                  <p className={`font-mono text-xl font-black ${k.tone}`}>{k.value}</p>
                  <div className="flex items-center justify-between">
                    <p className="text-[9px] font-semibold text-slate-400">{k.sub}</p>
                    {k.spark && (
                      <svg viewBox="0 0 60 16" className="h-3 w-12">
                        <polyline fill="none" stroke={k.spark} strokeWidth="2" strokeLinecap="round" points="0,12 10,10 20,13 30,7 40,8 50,4 60,5" />
                      </svg>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-2 md:grid-cols-[1fr_190px]">
              <div className="overflow-hidden rounded-xl border border-slate-200/70 bg-white">
                <div className="grid grid-cols-[28px_1fr_70px_60px] gap-2 bg-slate-50 px-3 py-1.5 text-[9px] font-black text-slate-400">
                  <span>{L('الدور', 'No.')}</span>
                  <span>{L('المريض', 'Patient')}</span>
                  <span>{L('الخدمة', 'Service')}</span>
                  <span>{L('الدفع', 'Payment')}</span>
                </div>
                {rows.map((r, i) => (
                  <div
                    key={r.n}
                    className={`hero-preview-row grid grid-cols-[28px_1fr_70px_60px] items-center gap-2 border-t border-slate-100 px-3 py-2 text-[10px] ${r.urgent ? 'bg-amber-50' : ''}`}
                    style={{ animationDelay: `${450 + i * 80}ms` }}
                  >
                    <span className="font-mono font-black text-[#087CF4]">{r.n}</span>
                    <span className="flex min-w-0 items-center gap-1.5 truncate font-black text-slate-800">
                      {r.name}
                      {r.urgent && <span className="rounded-full bg-rose-100 px-1.5 text-[8px] text-rose-600">{L('عاجل', 'Priority')}</span>}
                    </span>
                    <span className="truncate font-semibold text-slate-500">{r.svc}</span>
                    <span className={`w-fit rounded-full px-2 py-0.5 text-[9px] font-black ${r.paid ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-100 text-amber-700'}`}>{r.pay}</span>
                  </div>
                ))}
              </div>

              <div className="relative overflow-hidden rounded-xl bg-gradient-to-b from-[#0B1E45] to-[#071530] p-3 text-white">
                <div className="pointer-events-none absolute -bottom-10 -start-10 h-28 w-28 rounded-full bg-[#02CFF3]/25 blur-2xl" />
                <div className="flex items-center justify-between text-[9px] font-bold text-white/60">
                  <span>{L('جوه الكشف دلوقتي', 'In the room')}</span>
                  <span className="font-mono text-sm font-black text-[#02CFF3] tabular-nums" dir="ltr">{clock}</span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#087CF4] font-mono text-base font-black">16</span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black">{L('محمد عبد الرحمن', 'Mohamed Abdelrahman')}</p>
                    <p className="text-[9px] text-white/55">{L('كشف • ٤٢ سنة • مدفوع', 'Consultation • 42 • Paid')}</p>
                  </div>
                </div>
                <div className="mt-3 rounded-lg bg-white py-2 text-center text-[10px] font-black text-[#071530]">
                  {L('إنهاء ودخول التالي #17', 'Finish & call next #17')}
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-center text-[9px] font-bold text-white/80">
                  <span className="rounded-md bg-white/10 py-1.5">{L('نداء', 'Recall')}</span>
                  <span className="rounded-md bg-white/10 py-1.5">{L('تخطي', 'Skip')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* floating: patient phone turn */}
      <div className="hero-float-a absolute -top-6 start-[-8px] hidden w-48 rounded-2xl border border-white/10 bg-[#0E2347]/90 p-3 text-white shadow-2xl backdrop-blur-md sm:block lg:-start-14">
        <p className="text-[10px] font-bold text-white/55">{L('موبايل المريض', 'Patient phone')}</p>
        <p className="mt-1 flex items-baseline gap-1.5">
          <span className="text-[11px] font-bold text-white/70">{L('دورك', 'Your turn')}</span>
          <span className="font-mono text-3xl font-black text-[#02CFF3]">#19</span>
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="hero-progress h-full w-2/3 rounded-full bg-gradient-to-r from-[#087CF4] to-[#02CFF3]" />
        </div>
        <p className="mt-1.5 text-[10px] font-semibold text-white/55">{L('قدامك ٢ • تقريباً ٢٥ دقيقة', '2 ahead • about 25 min')}</p>
      </div>

      {/* floating: WhatsApp Rx sent */}
      <div className="hero-float-b absolute -bottom-6 end-[-8px] hidden items-center gap-2.5 rounded-2xl border border-white/10 bg-[#0E2347]/90 p-3 text-white shadow-2xl backdrop-blur-md sm:flex lg:-end-12">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500">
          <Check className="h-4 w-4" />
        </span>
        <div>
          <p className="text-[11px] font-black">{L('اتبعتت الروشتة على واتساب', 'Prescription sent on WhatsApp')}</p>
          <p className="text-[10px] text-white/55">{L('محمد عبد الرحمن • من ثانيتين', 'Mohamed A. • 2 seconds ago')}</p>
        </div>
      </div>
    </div>
  )
}

export default HeroProductPreview
