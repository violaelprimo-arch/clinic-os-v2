'use client'

import React, { useMemo, useState } from 'react'
import { useLabText } from '@/components/clinic/lab/LabKit'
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
  const { L } = useLabText()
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

  return (
    <div className="space-y-2.5">
      <div className="flex gap-1 rounded-2xl border border-border/60 bg-background/60 p-1" role="tablist">
        {([
          { id: 'pending', label: L('مستنية', 'Waiting'), count: pending.length, icon: ClipboardList },
          { id: 'final', label: L('جاهزة', 'Ready'), count: finals.length, icon: Printer },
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
              className="relative min-h-9 flex-1 rounded-xl px-2 text-[0.6875rem] font-black cursor-pointer"
            >
              {active && (
                <motion.span
                  layoutId={`lab-result-tab-${kind}`}
                  className={"absolute inset-0 rounded-xl bg-[#0B1E45] shadow-sm dark:bg-white"}
                  transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className={`relative flex items-center justify-center gap-1 ${active ? 'text-white dark:text-[#0B1E45]' : 'text-muted-foreground'}`}>
                <Icon className="w-3.5 h-3.5" />
                <span className="whitespace-nowrap">{t.label}</span>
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
          placeholder={L('ابحث بالاسم أو الكود', 'Search name or code')}
          className="h-10 w-full rounded-2xl border border-border/80 bg-background/80 px-3 text-xs focus:border-primary focus:outline-none"
        />
      )}

      <div className="space-y-1.5 max-h-72 lg:max-h-[36rem] overflow-y-auto">
        {list.length === 0 ? (
          <p className="text-xs text-muted-foreground py-6 text-center leading-relaxed">
            {tab === 'pending'
              ? kind === 'radiology'
                ? L('مفيش أشعة مستنية تقرير. الطلب بيظهر هنا بعد تسجيل إن المريض عمل الأشعة.', 'No scans are waiting for a report. An order shows here once the scan is marked as done.')
                : L('مفيش تحاليل مستنية نتيجة. الطلب بيظهر هنا بعد تسجيل إتمام سحب العينة.', 'No tests are waiting for a result. An order shows here once its sample is collected.')
              : L('لسه مفيش نتائج معتمدة.', 'No approved results yet.')}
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
                    className={`w-full p-3 text-start rounded-2xl border transition-all cursor-pointer ${
                      active ? 'border-primary bg-primary/10 shadow-xs' : 'border-border hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs truncate">
                        <span className="font-mono text-primary me-1">#{ord.labQueueNumber || '-'}</span>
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
                            {delivered ? L('اتسلمت', 'Delivered') : L('معتمدة', 'Approved')}
                          </span>
                          {onPrint && (
                            <button
                              type="button"
                              aria-label={L('طباعة', 'Print')}
                              onClick={(e) => {
                                e.stopPropagation()
                                onPrint(ord.id)
                              }}
                              className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[0.625rem] font-bold text-amber-700 dark:text-amber-300">
                          {ord.status === 'ready_for_review' ? L('مسودة', 'Draft') : L('جديد', 'New')}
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
