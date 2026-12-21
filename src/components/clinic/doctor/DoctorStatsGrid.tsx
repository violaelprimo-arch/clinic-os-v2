'use client'

import React from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { useLanguage } from '@/context/LanguageContext'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import {
  Activity,
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Flame,
  Hourglass,
  Users,
} from 'lucide-react'

export interface DoctorStatsSummary {
  todayTotal: number
  waitingCount: number
  completedCount: number
  currentTurnNumber: number | string | null
  urgentCount: number
  priorityNextCount: number
  averageExamMinutes: number | null
}

export function DoctorStatsGrid({
  stats,
  compact = false,
}: {
  stats: DoctorStatsSummary
  compact?: boolean
}) {
  const reduceMotion = useReducedMotion()
  const { isRtl } = useLanguage()

  const cards = [
    {
      id: 'total',
      label: (isRtl ? 'حجوزات اليوم' : 'Today'),
      value: String(stats.todayTotal),
      icon: Users,
      tone: 'text-[#086BFA] bg-[#086BFA]/10 border-[#086BFA]/20',
    },
    {
      id: 'waiting',
      label: (isRtl ? 'في الانتظار' : 'Waiting'),
      value: String(stats.waitingCount),
      icon: Hourglass,
      tone: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
    },
    {
      id: 'completed',
      label: (isRtl ? 'تم الكشف' : 'Completed'),
      value: String(stats.completedCount),
      icon: CheckCircle2,
      tone: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    },
    {
      id: 'current',
      label: (isRtl ? 'الدور الحالي' : 'Current turn'),
      value: stats.currentTurnNumber ? `#${stats.currentTurnNumber}` : '—',
      icon: Activity,
      tone: 'text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/25',
    },
    {
      id: 'urgent',
      label: (isRtl ? 'حالات مستعجلة' : 'Urgent cases'),
      value: String(stats.urgentCount),
      icon: Flame,
      tone: 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/20',
    },
    {
      id: 'priority',
      label: (isRtl ? 'أولوية قصوى / إعادة' : 'Priority'),
      value: String(stats.priorityNextCount),
      icon: AlertTriangle,
      tone: 'text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/20',
    },
    {
      id: 'avg',
      label: (isRtl ? 'متوسط مدة الكشف' : 'Avg. visit'),
      value: stats.averageExamMinutes !== null ? `${stats.averageExamMinutes} ${isRtl ? 'د' : 'min'}` : '—',
      icon: Clock,
      tone: 'text-teal-600 dark:text-teal-400 bg-teal-500/10 border-teal-500/20',
    },
  ]

  if (compact) return null

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
      {cards.map((card, idx) => {
        const Icon = card.icon
        return (
          <motion.div
            key={card.id}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: reduceMotion ? 0 : idx * 0.03 }}
            className="yalla-card p-3.5 border border-border/80 flex items-center justify-between gap-2.5"
          >
            <div className="min-w-0">
              <span className="text-[0.6875rem] font-bold text-muted-foreground block truncate">
                {card.label}
              </span>
              <span className="text-lg sm:text-xl font-black text-foreground font-mono mt-0.5 block">
                {card.id === 'current' || card.id === 'avg' ? (
                  card.value
                ) : (
                  <AnimatedNumber value={Number(card.value) || 0} />
                )}
              </span>
            </div>
            <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${card.tone}`}>
              <Icon className="w-4.5 h-4.5" />
            </div>
          </motion.div>
        )
      })}
    </div>
  )
}
