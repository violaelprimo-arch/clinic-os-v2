'use client'

import React from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Hash,
  Pause,
  Play,
  RotateCcw,
  Users,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import type { QueueTransitionAction } from '@/lib/server/queue-transition'

export interface CollapsibleQueueSidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
  waitingPatients: any[]
  activeAndPausedPatients: any[]
  skippedPatients: any[]
  completedPatients: any[]
  selectedAppointmentId: string | null
  onSelectAppointment: (appt: any) => void
  onTransition: (appointmentId: string, action: QueueTransitionAction) => Promise<void>
  isBusy: boolean
  stats?: { completedCount: number; averageExamMinutes: number | null; todayTotal: number }
}

function formatWaitLabel(createdAt: string | undefined, isRtl: boolean): string {
  if (!createdAt) return ''
  const ts = Date.parse(createdAt)
  if (!Number.isFinite(ts)) return ''
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (mins < 60) return isRtl ? `انتظر ${mins} د` : `Waiting ${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return isRtl ? `انتظر ${h}س ${m}د` : `Waiting ${h}h ${m}m`
}

export function CollapsibleQueueSidebar({
  collapsed,
  onToggleCollapse,
  waitingPatients,
  activeAndPausedPatients,
  skippedPatients,
  completedPatients,
  selectedAppointmentId,
  onSelectAppointment,
  onTransition,
  isBusy,
  stats,
}: CollapsibleQueueSidebarProps) {
  const { isRtl, tDynamic } = useLanguage()
  if (collapsed) {
    return (
      <div className="yalla-card p-2.5 border border-border flex lg:flex-col items-center justify-between lg:justify-start gap-3">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={onToggleCollapse}
          className="h-9 px-2.5 rounded-xl cursor-pointer gap-1"
          title={(isRtl ? 'إظهار قائمة الطابور' : 'Show queue')}
        >
          <ChevronLeft className="w-4 h-4 hidden lg:inline" />
          <Users className="w-4 h-4 text-[#086BFA]" />
          <span className="text-xs font-black lg:hidden">{isRtl ? 'الطابور' : 'Queue'} ({waitingPatients.length})</span>
        </Button>
        <Badge className="bg-[#086BFA]/10 text-[#086BFA] border-[#086BFA]/20 text-[0.6875rem] font-mono font-black">
          {waitingPatients.length}
        </Badge>
      </div>
    )
  }

  return (
    <aside className="yalla-card p-4 border border-border space-y-4">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <Users className="w-4.5 h-4.5 text-[#086BFA]" />
          <h3 className="text-sm font-black text-foreground">{isRtl ? 'طابور العيادة المباشر' : 'Live clinic queue'}</h3>
          <Badge variant="outline" className="text-[0.625rem] font-mono">
            {waitingPatients.length} {isRtl ? 'منتظر' : 'waiting'}
          </Badge>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={onToggleCollapse}
          className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground rounded-lg cursor-pointer"
          title={(isRtl ? 'طي قائمة الطابور' : 'Collapse queue')}
        >
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      {/* Active & Paused section */}
      {activeAndPausedPatients.length > 0 && (
        <div className="space-y-2">
          <p className="text-[0.6875rem] font-black text-[#086BFA] uppercase tracking-wide">
            {isRtl ? 'داخل الغرفة / متوقف مؤقتاً' : 'In room / paused'}
          </p>
          {activeAndPausedPatients.map((item) => {
            const isPaused = item.status === 'paused'
            const isSelected = selectedAppointmentId === item.id
            return (
              <div
                key={item.id}
                onClick={() => onSelectAppointment(item)}
                className={`p-3 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                  isSelected
                    ? 'border-[#086BFA] bg-[#086BFA]/8'
                    : isPaused
                    ? 'border-amber-400/50 bg-amber-50/40 dark:bg-amber-950/15'
                    : 'border-emerald-400/40 bg-emerald-50/40 dark:bg-emerald-950/15'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-lg bg-[#086BFA] text-white text-[0.6875rem] font-mono font-black shrink-0">
                      #{item.queue_number}
                    </span>
                    <span className="text-xs font-black text-foreground truncate">
                      {item.patientName}
                    </span>
                  </div>
                  <Badge className={`text-[0.625rem] font-bold shrink-0 ${isPaused ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300' : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'}`}>
                    {isPaused ? (
                      <span className="inline-flex items-center gap-1"><Pause className="w-2.5 h-2.5" /> {isRtl ? 'متوقف' : 'Paused'}</span>
                    ) : (
                      (isRtl ? 'بالداخل' : 'Inside')
                    )}
                  </Badge>
                </div>
                {isPaused && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBusy}
                    onClick={(e) => {
                      e.stopPropagation()
                      void onTransition(item.id, 'resume')
                    }}
                    className="w-full h-7 text-[0.6875rem] font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-lg cursor-pointer gap-1"
                  >
                    <Play className="w-3 h-3" />
                    <span>{isRtl ? 'استئناف الكشف' : 'Resume consultation'}</span>
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Waiting Queue */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[0.6875rem] font-black text-muted-foreground">{isRtl ? 'قائمة الانتظار' : 'Waiting list'} ({waitingPatients.length})</p>
        </div>

        {waitingPatients.length === 0 ? (
          <div className="p-4 rounded-2xl border border-dashed border-border text-center text-xs text-muted-foreground">
            {isRtl ? 'لا توجد حالات منتظرة حالياً' : 'No patients waiting right now'}
          </div>
        ) : (
          <div className="space-y-2 max-h-[380px] overflow-y-auto pe-1">
            {waitingPatients.map((item, idx) => {
              const isSelected = selectedAppointmentId === item.id
              const waitLabel = formatWaitLabel(item.createdAt, isRtl)
              return (
                <div
                  key={item.id}
                  onClick={() => onSelectAppointment(item)}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer space-y-1.5 ${
                    isSelected
                      ? 'border-[#086BFA] bg-[#086BFA]/8 shadow-2xs'
                      : 'border-border/80 bg-secondary/20 hover:bg-secondary/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`px-2 py-0.5 rounded-lg text-[0.6875rem] font-mono font-black shrink-0 ${idx === 0 ? 'bg-[#086BFA]/15 text-[#086BFA] border border-[#086BFA]/30' : 'bg-muted text-foreground'}`}>
                        <Hash className="w-3 h-3 inline" />
                        {item.queue_number}
                      </span>
                      <span className="text-xs font-bold text-foreground truncate">
                        {item.patientName}
                      </span>
                    </div>
                    {idx === 0 && (
                      <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25 text-[0.625rem] font-black">
                        {isRtl ? 'التالي' : 'Next'}
                      </Badge>
                    )}
                    {item.isUrgent && (
                      <Flame className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[0.65625rem] text-muted-foreground">
                    <span className="truncate">{tDynamic(item.serviceName) || (isRtl ? 'كشف' : 'Consultation')}</span>
                    {waitLabel && (
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" />
                        {waitLabel}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Skipped / No-Show Requeue */}
      {skippedPatients.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-border/70">
          <p className="text-[0.6875rem] font-black text-amber-600 dark:text-amber-400">
            {isRtl ? 'تم تخطيهم / لم يحضروا' : 'Skipped / no-show'} ({skippedPatients.length})
          </p>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {skippedPatients.map((item) => (
              <div
                key={item.id}
                onClick={() => onSelectAppointment(item)}
                className="p-2 rounded-xl border border-border/70 bg-muted/30 flex items-center justify-between gap-2 cursor-pointer text-xs"
              >
                <span className="truncate font-semibold">
                  #{item.queue_number} — {item.patientName}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isBusy}
                  onClick={(e) => {
                    e.stopPropagation()
                    void onTransition(item.id, 'requeue')
                  }}
                  className="h-6 px-2 text-[0.625rem] font-bold text-primary hover:bg-primary/10 rounded-lg shrink-0 cursor-pointer gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{isRtl ? 'إعادة' : 'Requeue'}</span>
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Day summary */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#0B1E45] p-4 text-white">
        <div>
          <span className="block text-[0.6875rem] font-bold text-white/55">{isRtl ? 'خلصوا' : 'Done'}</span>
          <span className="block font-mono text-2xl font-black tabular-nums">
            {stats?.completedCount ?? completedPatients.length}
            {stats?.todayTotal ? <span className="text-sm text-white/40"> / {stats.todayTotal}</span> : null}
          </span>
        </div>
        <div className="text-end">
          <span className="block text-[0.6875rem] font-bold text-white/55">{isRtl ? 'متوسط الكشف' : 'Avg. visit'}</span>
          <span className="block font-mono text-2xl font-black tabular-nums">
            {stats?.averageExamMinutes ?? '—'}
            <span className="text-sm text-white/50"> {isRtl ? 'د' : 'min'}</span>
          </span>
        </div>
      </div>
    </aside>
  )
}
