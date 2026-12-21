'use client'

import React, { useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { CheckCircle2, ClipboardList, Printer } from 'lucide-react'
import {
  isLabOrderPendingResult,
  isLabOrderResultFinal,
  type LabOrder,
} from '@/lib/clinic-erp'

export type LabResultListTab = 'pending' | 'final'

/**
 * Orders sidebar of the result editors (lab tests and radiology).
 * "Waiting for result": the patient did the test, nothing approved yet.
 * "Ready to print": approved results, kept here so they can be printed again.
 * Orders the patient has not done yet are not listed at all.
 */
export function LabResultQueueList(props: {
  orders: LabOrder[]
  selectedOrderId: string
  onSelect: (orderId: string) => void
  tab: LabResultListTab
  onTabChange: (tab: LabResultListTab) => void
  displayName: (order: LabOrder) => string
  kind: 'lab' | 'radiology'
  onPrint?: (orderId: string) => void
}) {
  const { orders, selectedOrderId, onSelect, tab, onTabChange, displayName, kind, onPrint } = props
  const reduceMotion = useReducedMotion()
  const [query, setQuery] = useState('')

  const pending = useMemo(() => orders.filter((o) => isLabOrderPendingResult(o)), [orders])
  const finals = useMemo(
    () =>
      orders
        .filter((o) => isLabOrderResultFinal(o))
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))),
    [orders],
  )
  const list = useMemo(() => {
    const base = tab === 'pending' ? pending : finals
    const q = query.trim().toLowerCase()
    if (!q) return base
    return base.filter((o) =>
      `${o.orderNumber || ''} ${o.patientName || ''} ${o.patientCode || ''}`.toLowerCase().includes(q),
    )
  }, [tab, pending, finals, query])

  const accent = kind === 'radiology' ? 'bg-cyan-600' : 'bg-primary'

  return (
    <div className="space-y-2.5">
      <div className="flex gap-1 rounded-xl bg-muted p-1" role="tablist">
        {([
          { id: 'pending', label: 'بانتظار النتيجة', count: pending.length, icon: ClipboardList },
          { id: 'final', label: 'جاهزة للطباعة', count: finals.length, icon: Printer },
        ] as const).map((t) => {
          const active = tab === t.id
          const Icon = t.icon
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(t.id)}
              className="relative flex-1 rounded-lg px-2 py-1.5 text-[0.6875rem] font-black cursor-pointer"
            >
              {active && (
                <motion.span
                  layoutId={`lab-result-tab-${kind}`}
                  className={`absolute inset-0 rounded-lg ${accent} shadow-sm`}
                  transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className={`relative flex items-center justify-center gap-1 ${active ? 'text-white' : 'text-muted-foreground'}`}>
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                <span className={`rounded-full px-1.5 font-mono text-[0.625rem] ${active ? 'bg-white/20' : 'bg-background'}`}>{t.count}</span>
              </span>
            </button>
          )
        })}
      </div>

      {(pending.length + finals.length) > 6 && (
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="بحث بالاسم أو الكود أو رقم الطلب..."
          className="w-full h-8 rounded-lg border border-border bg-background px-2.5 text-[0.6875rem]"
        />
      )}

      <div className="space-y-1.5 max-h-[560px] overflow-y-auto">
        {list.length === 0 ? (
          <p className="text-xs text-muted-foreground py-6 text-center leading-relaxed">
            {tab === 'pending'
              ? kind === 'radiology'
                ? 'مفيش أشعة مستنية تقرير. الطلب بيظهر هنا بعد تسجيل إن المريض عمل الأشعة.'
                : 'مفيش تحاليل مستنية نتيجة. الطلب بيظهر هنا بعد تسجيل إتمام سحب العينة.'
              : 'لسه مفيش نتائج معتمدة.'}
          </p>
        ) : (
          <AnimatePresence initial={false}>
            {list.map((ord) => {
              const active = ord.id === selectedOrderId
              const delivered = ord.status === 'delivered'
              return (
                <motion.div
                  key={ord.id}
                  layout={!reduceMotion}
                  initial={reduceMotion ? false : { opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -24, height: 0, marginTop: 0 }}
                  transition={{ duration: 0.22 }}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(ord.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelect(ord.id)
                      }
                    }}
                    className={`w-full text-right p-3 rounded-2xl border transition-all cursor-pointer ${
                      active ? 'border-primary bg-primary/10 shadow-xs' : 'border-border hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs truncate">
                        <span className="font-mono text-primary ml-1">#{ord.labQueueNumber || '-'}</span>
                        {displayName(ord)}
                      </span>
                      {tab === 'final' ? (
                        <span className="inline-flex items-center gap-1">
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[0.625rem] font-bold ${
                              delivered ? 'bg-muted text-muted-foreground' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            {delivered ? 'اتسلمت' : 'معتمدة'}
                          </span>
                          {onPrint && (
                            <button
                              type="button"
                              aria-label="طباعة"
                              onClick={(e) => {
                                e.stopPropagation()
                                onPrint(ord.id)
                              }}
                              className="rounded-lg p-1 text-muted-foreground hover:bg-primary/10 hover:text-primary cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[0.625rem] font-bold text-amber-700 dark:text-amber-300">
                          {ord.status === 'ready_for_review' ? 'مسودة' : 'جديد'}
                        </span>
                      )}
                    </div>
                    <p className="text-[0.6875rem] text-muted-foreground mt-1 truncate">
                      {(ord.tests || []).map((t) => t.testName).join('، ')}
                    </p>
                  </div>
                </motion.div>
              )
            })}
          </AnimatePresence>
        )}
      </div>
    </div>
  )
}
