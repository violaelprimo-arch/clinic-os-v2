'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, Loader2, RotateCcw, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
import { ownerFeaturesRequest } from '@/lib/owner-api'
import { OWNER_FEATURES, clinicFeatureValue, clinicFeatureValues, clinicOwnChoices, getOwnerFeature, type OwnerFeature } from '@/lib/feature-registry'
import { FeatureSwitchList } from './FeatureSwitchList'

const ALL = '__all__'

/** Show or hide any feature, for every clinic or for one clinic. Changes save as soon as a switch moves. */
export function OwnerFeaturesManager({ clinics, packages, onClinicChange, initialClinicId = '' }: {
  clinics: any[]
  packages: any[]
  onClinicChange: (clinicId: string, data: Record<string, unknown>) => void
  initialClinicId?: string
}) {
  const { isRtl, tDynamic } = useLanguage()
  const [scope, setScope] = useState(initialClinicId || ALL)
  const [hidden, setHidden] = useState<string[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    setFailed(false)
    ownerFeaturesRequest()
      .then((data) => setHidden(data.hiddenFeatures || []))
      .catch(() => setFailed(true))
  }, [])
  useEffect(load, [load])

  const clinic = scope === ALL ? null : clinics.find((c) => c.id === scope) || null
  const plan = clinic ? packages.find((p) => p.name === clinic.packageName) : null
  const nameOf = (f: OwnerFeature) => (isRtl ? f.labelAr : f.labelEn)

  const values = useMemo<Record<string, boolean>>(
    () => (clinic
      ? clinicFeatureValues(clinic)
      : Object.fromEntries(OWNER_FEATURES.map((x) => [x.id, !(hidden || []).includes(x.id)]))),
    [clinic, hidden],
  )
  const custom = useMemo(() => (clinic && plan ? Object.keys(clinicOwnChoices(clinic, plan)) : []), [clinic, plan])
  const offCounts = useMemo(() => {
    const out: Record<string, number> = {}
    for (const x of OWNER_FEATURES) out[x.id] = clinics.filter((c) => !clinicFeatureValue(c, x.id)).length
    return out
  }, [clinics])

  const change = async (id: string, on: boolean) => {
    const feature = getOwnerFeature(id)
    if (!feature) return
    if (!clinic && !on) {
      const ok = await confirmDialog({
        title: isRtl ? `إخفاء «${feature.labelAr}» عن كل العيادات؟` : `Hide “${feature.labelEn}” for every clinic?`,
        description: isRtl
          ? 'هتختفي فورًا من لوحات العيادات وصفحات المرضى. البيانات مش بتتمسح، وترجع زي ما كانت لما تظهرها.'
          : 'It disappears right away from clinic panels and patient pages. No data is deleted; showing it again brings everything back.',
        confirmLabel: isRtl ? 'إخفاء عن الكل' : 'Hide for all',
        tone: 'warning',
      })
      if (!ok) return
    }
    setBusy(id)
    try {
      if (clinic) {
        const data = await ownerFeaturesRequest({ scope: 'clinic', clinicId: clinic.id, features: { [id]: on } })
        if (data.clinic) onClinicChange(clinic.id, data.clinic)
      } else {
        const data = await ownerFeaturesRequest({ scope: 'platform', feature: id, enabled: on })
        setHidden(data.hiddenFeatures || [])
      }
      toast.success(on
        ? (isRtl ? `«${nameOf(feature)}» ظاهرة دلوقتي` : `“${nameOf(feature)}” is visible now`)
        : (isRtl ? `«${nameOf(feature)}» اتخفت` : `“${nameOf(feature)}” is hidden`))
    } catch (error) {
      toast.error(serverMessage((error as Error).message, isRtl) || (isRtl ? 'التغيير متحفظش، جرّب تاني' : 'The change was not saved. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  const resetToPlan = async () => {
    if (!clinic) return
    const ok = await confirmDialog({
      title: isRtl ? 'رجوع لإعدادات الباقة؟' : 'Go back to the plan?',
      description: isRtl
        ? `كل مميزات ${clinic.clinicName || 'العيادة'} هترجع زي باقة «${clinic.packageName}».`
        : `All features of ${clinic.clinicName || 'this clinic'} will follow the “${tDynamic(clinic.packageName)}” plan.`,
      confirmLabel: isRtl ? 'رجّع' : 'Reset',
      tone: 'warning',
    })
    if (!ok) return
    setBusy('reset')
    try {
      const data = await ownerFeaturesRequest({ scope: 'clinic', clinicId: clinic.id, reset: true })
      if (data.clinic) onClinicChange(clinic.id, data.clinic)
      toast.success(isRtl ? 'رجعت لإعدادات الباقة' : 'Now following the plan')
    } catch (error) {
      toast.error(serverMessage((error as Error).message, isRtl) || (isRtl ? 'متحفظش، جرّب تاني' : 'Not saved. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-5" data-owner-page="features">
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-card sm:flex-row sm:items-center">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#087CF4]/10 text-[#087CF4]">
          {clinic ? <Building2 className="size-5" /> : <Users className="size-5" />}
        </span>
        <label className="min-w-0 flex-1">
          <span className="block text-xs font-bold text-slate-500 dark:text-slate-400">{isRtl ? 'التحكم في' : 'Control'}</span>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="mt-1 h-10 w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-[#061A38] dark:border-white/10 dark:bg-[#07162D] dark:text-white sm:max-w-md"
          >
            <option value={ALL}>{isRtl ? 'كل العيادات' : 'All clinics'}</option>
            {clinics.map((c) => (
              <option key={c.id} value={c.id}>{c.clinicName || c.slug || c.id}{c.slug ? ` (${c.slug})` : ''}</option>
            ))}
          </select>
        </label>
        {clinic && (
          <Button type="button" variant="outline" onClick={resetToPlan} disabled={busy !== null || !plan} className="h-10 cursor-pointer rounded-xl text-sm font-bold">
            <RotateCcw className="size-4" />
            {isRtl ? 'رجّع لإعدادات الباقة' : 'Reset to plan'}
          </Button>
        )}
      </section>

      <p className="text-sm text-slate-600 dark:text-slate-300">
        {clinic
          ? (isRtl ? 'التغيير هنا للعيادة دي بس ويتحفظ فورًا.' : 'Changes here apply to this clinic only and save right away.')
          : (isRtl ? 'اقفل أي ميزة تختفي من كل العيادات فورًا. لعيادة واحدة، اختارها من فوق.' : 'Turn a feature off and it disappears from every clinic right away. For one clinic, pick it above.')}
      </p>

      {failed ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <p className="font-bold">{isRtl ? 'المميزات مفتحتش' : 'Features could not be loaded'}</p>
          <Button type="button" variant="outline" onClick={load} className="mt-3 h-9 cursor-pointer rounded-xl text-sm font-bold">
            {isRtl ? 'جرّب تاني' : 'Try again'}
          </Button>
        </div>
      ) : hidden === null ? (
        <div className="grid min-h-40 place-items-center rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-card" role="status">
          <Loader2 className="size-6 animate-spin text-[#087CF4]" aria-label={isRtl ? 'جاري التحميل' : 'Loading'} />
        </div>
      ) : (
        <FeatureSwitchList
          values={values}
          onChange={change}
          platformHidden={clinic ? hidden : []}
          custom={custom}
          busy={busy}
          renderNote={clinic ? undefined : (feature) => {
            const n = offCounts[feature.id]
            if (hidden.includes(feature.id)) return isRtl ? 'مخفية عن الكل' : 'Hidden for all'
            if (!n) return ''
            return isRtl ? `مقفولة في ${n} من ${clinics.length}` : `Off in ${n} of ${clinics.length}`
          }}
        />
      )}
    </div>
  )
}
