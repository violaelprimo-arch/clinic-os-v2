'use client'

import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'

/**
 * Picks which clinic services can be booked on one working day.
 * value [] = every service (the default). Tapping a service while "all" is on
 * narrows the day to that service only (e.g. Friday = emergencies only).
 */
export function DayServicesPicker({
  services,
  value,
  onChange,
}: {
  services: Array<{ id: string | number; name: string }>
  value: unknown
  onChange: (serviceIds: string[]) => void
}) {
  const { isRtl, tDynamic } = useLanguage()
  if (!Array.isArray(services) || services.length < 2) return null

  const allIds = services.map((s) => String(s.id))
  const dayIds = (Array.isArray(value) ? value.map(String) : []).filter((id) => allIds.includes(id))
  const isAll = dayIds.length === 0
  const set = (ids: string[]) => onChange(ids.length === allIds.length ? [] : ids)

  const chip = 'px-2.5 py-1 rounded-full text-[0.6875rem] font-bold border transition-colors cursor-pointer'
  const off = 'bg-background text-muted-foreground border-border hover:border-primary/50'

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2 w-full">
      <span className="text-[0.6875rem] font-bold text-muted-foreground me-1">
        {isRtl ? 'الخدمات المتاحة في هذا اليوم:' : 'Services offered this day:'}
      </span>
      <button type="button" aria-pressed={isAll} onClick={() => set([])} className={`${chip} ${isAll ? 'bg-primary text-primary-foreground border-primary' : off}`}>
        {isRtl ? 'كل الخدمات' : 'All services'}
      </button>
      {services.map((s) => {
        const sid = String(s.id)
        const on = !isAll && dayIds.includes(sid)
        return (
          <button
            key={sid}
            type="button"
            aria-pressed={on}
            onClick={() => {
              if (isAll) return set([sid])
              if (!on) return set([...dayIds, sid])
              if (dayIds.length <= 1) {
                toast.error(isRtl ? 'لازم تفضل خدمة واحدة على الأقل في يوم العمل' : 'Keep at least one service on a working day')
                return
              }
              set(dayIds.filter((x) => x !== sid))
            }}
            className={`${chip} ${on ? 'bg-primary/10 text-primary border-primary' : off}`}
          >
            {tDynamic(s.name)}
          </button>
        )
      })}
    </div>
  )
}
