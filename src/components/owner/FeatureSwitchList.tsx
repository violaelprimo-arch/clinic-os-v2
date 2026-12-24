'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { useLanguage } from '@/context/LanguageContext'
import { FEATURE_GROUPS, OWNER_FEATURES, featureChain, type OwnerFeature } from '@/lib/feature-registry'

export interface FeatureSwitchListProps {
  /** Switch position per feature id. */
  values: Record<string, boolean>
  onChange: (id: string, on: boolean) => void
  /** Ids hidden for every clinic; their switches are locked here. */
  platformHidden?: string[]
  /** Ids whose value differs from the plan. */
  custom?: string[]
  /** Ids the clinic's plan does not include; they are shown crossed out. */
  outsidePlan?: string[]
  /** Only features that a subscription plan can include. */
  planOnly?: boolean
  busy?: string | null
  /** Extra note at the end of a row, e.g. how many clinics have it off. */
  renderNote?: (feature: OwnerFeature) => string
}

/** Grouped feature switches, shared by the Features page, the clinic editor and the plan form. */
export function FeatureSwitchList({
  values, onChange, platformHidden = [], custom = [], outsidePlan = [], planOnly = false, busy = null, renderNote,
}: FeatureSwitchListProps) {
  const { isRtl } = useLanguage()
  const [search, setSearch] = useState('')
  const [openSettings, setOpenSettings] = useState(false)
  const q = search.trim().toLowerCase()

  const groups = useMemo(() => FEATURE_GROUPS.map((group) => ({
    ...group,
    items: OWNER_FEATURES.filter((x) =>
      x.group === group.id &&
      (!planOnly || !x.notInPlan) &&
      (!q || `${x.labelAr} ${x.labelEn} ${x.hintAr} ${x.hintEn}`.toLowerCase().includes(q))),
  })).filter((g) => g.items.length > 0), [planOnly, q])

  const row = (feature: OwnerFeature) => {
    const [, ...parents] = featureChain(feature.id)
    const lockedAll = featureChain(feature.id).some((id) => platformHidden.includes(id))
    const parentOff = parents.some((id) => values[id] === false)
    const on = values[feature.id] !== false && !lockedAll && !parentOff
    const outside = outsidePlan.includes(feature.id)
    const label = isRtl ? feature.labelAr : feature.labelEn
    const depth = feature.group === 'settings' ? Math.max(0, parents.length - 1) : parents.length
    const note = lockedAll
      ? (isRtl ? 'مخفية عن كل العيادات' : 'Hidden for all clinics')
      : parentOff
        ? (isRtl ? 'مقفولة مع الميزة الأساسية' : 'Off with its main feature')
        : renderNote?.(feature) || ''
    return (
      <li key={feature.id} data-feature={feature.id} data-outside-plan={outside || undefined} className={`flex items-center gap-3 py-2.5 ${depth ? 'ps-5' : ''}`}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={`text-sm font-bold ${on ? 'text-[#061A38] dark:text-white' : 'text-slate-500 dark:text-slate-400'} ${outside && !on ? 'line-through decoration-rose-500 decoration-2' : ''}`}>{label}</span>
            {outside && !lockedAll && (
              <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[0.6875rem] font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                {on ? (isRtl ? 'مفتوحة زيادة عن الباقة' : 'Extra, outside the plan') : (isRtl ? 'برا الباقة' : 'Not in plan')}
              </span>
            )}
            {custom.includes(feature.id) && !outside && !lockedAll && (
              <span className="rounded-md bg-[#087CF4]/10 px-1.5 py-0.5 text-[0.6875rem] font-bold text-[#0769D1] dark:text-[#7CC0FF]">
                {isRtl ? 'مختلفة عن الباقة' : 'Differs from plan'}
              </span>
            )}
          </span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">{isRtl ? feature.hintAr : feature.hintEn}</span>
        </span>
        {note && <span className="hidden shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400 sm:block">{note}</span>}
        <Switch
          checked={on}
          disabled={lockedAll || parentOff || busy === feature.id}
          onCheckedChange={(next) => onChange(feature.id, next)}
          aria-label={label}
        />
      </li>
    )
  }

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={isRtl ? 'دوّر على ميزة' : 'Search features'}
          aria-label={isRtl ? 'بحث في المميزات' : 'Search features'}
          className="h-10 rounded-xl ps-9 text-sm"
        />
      </div>

      {groups.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
          {isRtl ? 'مفيش ميزة بالاسم ده' : 'No feature matches that name'}
        </p>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        {groups.map((group) => {
          const isSettings = group.id === 'settings'
          const offCount = group.items.filter((x) => values[x.id] === false).length
          const title = isRtl ? group.labelAr : group.labelEn
          const expanded = !isSettings || openSettings || Boolean(q)
          return (
            <section key={group.id} className={`rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-card ${isSettings ? 'xl:col-span-2' : ''}`}>
              {isSettings ? (
                <button
                  type="button"
                  onClick={() => setOpenSettings((v) => !v)}
                  aria-expanded={expanded}
                  className="flex w-full cursor-pointer items-center gap-2 py-1 text-start"
                >
                  <span className="flex-1 text-sm font-black text-[#061A38] dark:text-white">{title}</span>
                  <span className="text-xs text-slate-500">
                    {offCount ? (isRtl ? `${offCount} مخفي` : `${offCount} hidden`) : (isRtl ? 'كله ظاهر' : 'All visible')}
                  </span>
                  <ChevronDown className={`size-4 text-slate-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                </button>
              ) : (
                <h3 className="py-1 text-sm font-black text-[#061A38] dark:text-white">{title}</h3>
              )}
              {expanded && (
                <ul className={isSettings ? 'grid gap-x-8 lg:grid-cols-2' : 'divide-y divide-slate-100 dark:divide-white/5'}>
                  {group.items.map(row)}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
