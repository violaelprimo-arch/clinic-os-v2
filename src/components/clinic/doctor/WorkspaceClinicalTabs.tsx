'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  buildLastVisitSummary,
  buildVitalsSeries,
  EMPTY_CASE_HISTORY,
  summarizeLabResult,
  type CaseHistory,
} from '@/lib/doctor-case-history'
import { VitalsTrendChart } from '@/components/clinic/doctor/VitalsTrendChart'
import dynamic from 'next/dynamic'
import { motion, useReducedMotion } from 'framer-motion'
import Link from 'next/link'
import {
  Activity,
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileSignature,
  FileText,
  FlaskConical,
  HeartPulse,
  History,
  Loader2,
  Lock,
  Pill,
  Plus,
  Save,
  Scan,
  Search,
  Sparkles,
  Star,
  Stethoscope,
} from 'lucide-react'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { db } from '@/lib/firebase'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { useEgyptianDrugs, type EgyptianDrug } from '@/hooks/useEgyptianDrugs'
import { buildLabOrderIdempotencyKey } from '@/lib/prescription-draft'

const PrescriptionEditor = dynamic(
  () => import('@/components/clinic/PrescriptionEditor').then((m) => m.PrescriptionEditor),
  { ssr: false, loading: () => <ClinicLoading size="md" label="جاري تحميل محرر الروشتة الطبية..." /> },
)

const PatientLabResultsSection = dynamic(
  () => import('@/components/clinic/PatientLabResultsSection').then((m) => m.PatientLabResultsSection),
  { ssr: false, loading: () => <ClinicLoading size="sm" label="جاري تحميل نتائج التحاليل..." /> },
)

const VisitDetailsModal = dynamic(
  () => import('@/components/clinic/VisitDetailsModal').then((m) => m.VisitDetailsModal),
  { ssr: false },
)

export type WorkspaceTabKey =
  | 'exam'
  | 'prescription'
  | 'history'
  | 'drugs'
  | 'labs'
  | 'vitals'
  | 'followup'

export const WORKSPACE_TABS: Array<{
  key: WorkspaceTabKey
  label: string
  labelEn: string
  shortcut: string
  icon: any
}> = [
  { key: 'exam', label: 'الكشف', labelEn: 'Exam', shortcut: 'Alt+1', icon: Stethoscope },
  { key: 'prescription', label: 'الروشتة', labelEn: 'Prescription', shortcut: 'Alt+2', icon: FileSignature },
  { key: 'history', label: 'السجل', labelEn: 'History', shortcut: 'Alt+3', icon: History },
  { key: 'drugs', label: 'الأدوية', labelEn: 'Drugs', shortcut: 'Alt+4', icon: Pill },
  { key: 'labs', label: 'التحاليل', labelEn: 'Labs', shortcut: 'Alt+5', icon: FlaskConical },
  { key: 'vitals', label: 'القياسات', labelEn: 'Vitals', shortcut: 'Alt+6', icon: HeartPulse },
  { key: 'followup', label: 'المتابعة', labelEn: 'Follow-up', shortcut: 'Alt+7', icon: CalendarClock },
]

export interface WorkspaceClinicalTabsProps {
  slug: string
  clinic: any
  selectedPatient: any | null
  activeTab: WorkspaceTabKey
  onTabChange: (tab: WorkspaceTabKey) => void
  focusMode: boolean
  isBusyQueue: boolean
  onDirtyChange: (dirty: boolean) => void
  onSavedSuccess: (res: { prescriptionId: string; appointmentId?: string }) => void
  onSaveAndComplete: () => Promise<void>
  onSaveAndCallNext: () => Promise<void>
  onPatientClinicalPatch?: (appointmentId: string, patch: Record<string, any>) => void
  /** Allergies / chronic diseases as currently written in the prescription (display-only mirror). */
  onRxFlagsChange?: (flags: { allergies: string; chronicDiseases: string }) => void
  onHistoryLastVisitLoaded?: (lastDate: string | null) => void
  /** Last visit, last lab result and vitals trend for the case summary. */
  onCaseHistory?: (history: CaseHistory) => void
  /** Small tools shown at the end of the tab bar (queue, focus, shortcuts). */
  tabsEnd?: React.ReactNode
}

export function WorkspaceClinicalTabs({
  slug,
  clinic,
  selectedPatient,
  activeTab,
  onTabChange,
  focusMode,
  isBusyQueue,
  onDirtyChange,
  onSavedSuccess,
  onSaveAndComplete,
  onSaveAndCallNext,
  onPatientClinicalPatch,
  onRxFlagsChange,
  onHistoryLastVisitLoaded,
  onCaseHistory,
  tabsEnd,
}: WorkspaceClinicalTabsProps) {
  const { isRtl, tDynamic } = useLanguage()
  const reduceMotion = useReducedMotion()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const clinicId = String(clinic?.id || '')
  const patientPhone = String(selectedPatient?.phone || '').trim()
  const patientId = String(selectedPatient?.patientId || selectedPatient?.patient_id || '').trim()
  const apptId = String(selectedPatient?.id || '').trim()

  const isDrugsEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'drugs'), [clinic])
  const isLabEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'lab'), [clinic])
  const isPrescriptionsEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'prescriptions'), [clinic])

  // Synchronized live clinical summary mirrored from PrescriptionEditor + Vitals tab
  const [liveSummary, setLiveSummary] = useState({
    diagnosis: '',
    chiefComplaint: '',
    medicalHistory: '',
    followUpDate: '',
    drugsCount: 0,
    radiologyCount: 0,
    allergies: '',
    chronicDiseases: '',
  })

  // Stable callback: the editor's summary effect depends on its identity.
  // Avoid scheduling another render when the summary has not changed.
  const handleClinicalSummarySync = useCallback((patch: Partial<typeof liveSummary>) => {
    setLiveSummary((prev) => {
      const next = { ...prev, ...patch }
      return (Object.keys(next) as Array<keyof typeof next>).every((key) => next[key] === prev[key])
        ? prev
        : next
    })
  }, [])

  useEffect(() => {
    onRxFlagsChange?.({ allergies: liveSummary.allergies, chronicDiseases: liveSummary.chronicDiseases })
  }, [liveSummary.allergies, liveSummary.chronicDiseases, onRxFlagsChange])

  // Patient Clinical Flags & Vitals state (synced cleanly per patient selection)
  const [allergiesDraft, setAllergiesDraft] = useState('')
  const [chronicDraft, setChronicDraft] = useState('')
  const [vitalsDraft, setVitalsDraft] = useState({
    bloodPressureSystolic: '',
    bloodPressureDiastolic: '',
    heartRate: '',
    temperature: '',
    glucoseLevel: '',
    weightKg: '',
  })
  const [externalVitalsForRx, setExternalVitalsForRx] = useState<any | null>(null)
  const [followUpDraft, setFollowUpDraft] = useState('')
  const [savingClinicalMeta, setSavingClinicalMeta] = useState(false)

  // Patient History records
  const [patientVisits, setPatientVisits] = useState<any[]>([])
  const vitalsSeries = useMemo(() => buildVitalsSeries(patientVisits), [patientVisits])
  const [loadingVisits, setLoadingVisits] = useState(false)
  const [selectedHistoryVisit, setSelectedHistoryVisit] = useState<any | null>(null)

  // Lab catalog for quick lab order in Labs tab
  const [labTestsCatalog, setLabTestsCatalog] = useState<any[]>([])
  const [quickLabTestIds, setQuickLabTestIds] = useState<string[]>([])
  const [sendingQuickLab, setSendingQuickLab] = useState(false)

  // Drug directory tab state
  const { searchDrugs, syncDrugLive } = useEgyptianDrugs()
  const [tabDrugSearch, setTabDrugSearch] = useState('')
  const [syncingDrugTab, setSyncingDrugTab] = useState(false)
  const favoriteDrugs: string[] = useMemo(() => {
    if (Array.isArray(clinic?.favorite_drugs)) return clinic.favorite_drugs
    if (Array.isArray(clinic?.favoriteDrugs)) return clinic.favoriteDrugs
    return []
  }, [clinic])

  // Sync local quick fields whenever active patient changes
  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (cancelled) return
      const v = selectedPatient?.vitalSigns || {}
      setVitalsDraft({
        bloodPressureSystolic: v.bloodPressureSystolic ? String(v.bloodPressureSystolic) : '',
        bloodPressureDiastolic: v.bloodPressureDiastolic ? String(v.bloodPressureDiastolic) : '',
        heartRate: v.heartRate ? String(v.heartRate) : '',
        temperature: v.temperature ? String(v.temperature) : '',
        glucoseLevel: v.glucoseLevel ? String(v.glucoseLevel) : '',
        weightKg: v.weightKg ? String(v.weightKg) : '',
      })
      setExternalVitalsForRx(selectedPatient?.vitalSigns || null)
      setAllergiesDraft(
        Array.isArray(selectedPatient?.allergies)
          ? selectedPatient.allergies.join('، ')
          : String(selectedPatient?.allergies || ''),
      )
      setChronicDraft(
        Array.isArray(selectedPatient?.chronicDiseases)
          ? selectedPatient.chronicDiseases.join('، ')
          : String(selectedPatient?.chronicDiseases || ''),
      )
      setFollowUpDraft(String(selectedPatient?.followUpDate || selectedPatient?.nextVisitDate || ''))
      setQuickLabTestIds([])
    })
    return () => {
      cancelled = true
    }
  }, [selectedPatient?.id])

  // Load real patient visit history when patient phone changes
  useEffect(() => {
    if (!clinicId || (!patientPhone && !patientId)) {
      Promise.resolve().then(() => {
        setPatientVisits([])
        onHistoryLastVisitLoaded?.(null)
        onCaseHistory?.(EMPTY_CASE_HISTORY)
      })
      return
    }

    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) setLoadingVisits(true)
    })

    const loadHistory = async () => {
      try {
        const cleanDigits = patientPhone.replace(/\D/g, '').slice(-9)
        const snap = await getDocs(
          query(collection(db, 'appointments'), where('clinic_id', '==', clinicId)),
        )
        if (cancelled) return
        const matched = snap.docs
          .map((d): Record<string, any> => ({ id: d.id, ...(d.data() as Record<string, any>) }))
          .filter((a) => {
            if (patientId && (a.patientId === patientId || a.patient_id === patientId)) return true
            if (cleanDigits) {
              const aDigits = String(a.phone || '').replace(/\D/g, '').slice(-9)
              if (aDigits && aDigits === cleanDigits) return true
            }
            return false
          })
          .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))

        setPatientVisits(matched)
        const priorCompleted = matched.find((m) => m.id !== apptId && m.status === 'completed')
        onHistoryLastVisitLoaded?.(priorCompleted?.date || null)
        const base: CaseHistory = {
          lastVisit: buildLastVisitSummary(matched, apptId),
          lastLab: null,
          vitals: buildVitalsSeries(matched),
          visitsCount: matched.filter((m) => m.id !== apptId && m.status === 'completed').length,
        }
        onCaseHistory?.(base)
        // Latest lab / imaging result for this patient (small, patient-filtered response).
        try {
          const params = new URLSearchParams({ historyOnly: '1' })
          if (patientId) params.set('patientId', patientId)
          if (patientPhone) params.set('patientPhone', patientPhone)
          const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab?${params.toString()}`, { credentials: 'same-origin' })
          if (cancelled || !res.ok) return
          const data = await res.json().catch(() => null)
          const latest = Array.isArray(data?.results) ? data.results[0] : null
          if (!cancelled && latest) onCaseHistory?.({ ...base, lastLab: summarizeLabResult(latest) })
        } catch {
          // Lab history is optional for the summary.
        }
      } catch {
        if (!cancelled) setPatientVisits([])
      } finally {
        if (!cancelled) setLoadingVisits(false)
      }
    }

    void loadHistory()
    return () => {
      cancelled = true
    }
  }, [clinicId, patientPhone, patientId, apptId])

  // Load clinic Lab Tests catalog when Lab feature enabled
  useEffect(() => {
    if (!slug || !isLabEnabled) return
    let cancelled = false
    fetch(`/api/clinic/${encodeURIComponent(slug)}/lab?historyOnly=0`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.tests)) {
          setLabTestsCatalog(data.tests.filter((t: any) => t && t.isActive !== false))
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [slug, isLabEnabled])

  const previousVitalsRecord = useMemo(() => {
    return patientVisits.find((v) => v.id !== apptId && v.vitalSigns) || null
  }, [patientVisits, apptId])

  const saveClinicalPatch = async (extraPatch: Record<string, any>, successMsg: string) => {
    if (!apptId) {
      toast.info((isRtl ? 'اختر مريضاً من الطابور أولاً لحفظ التعديلات في ملف الزيارة' : 'Select a patient from the queue first to save changes to the visit record'))
      return false
    }
    setSavingClinicalMeta(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/appointments/manage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          appointmentId: apptId,
          action: 'save_clinical_vitals',
          ...extraPatch,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'SAVE_FAILED')
      onPatientClinicalPatch?.(apptId, extraPatch)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('yalla:workspace-sync-clinical', {
            detail: { slug, ...extraPatch },
          }),
        )
      }
      toast.success(successMsg)
      return true
    } catch {
      toast.error((isRtl ? 'تعذر حفظ البيانات السريرية — أعد المحاولة' : 'Unable to save clinical data — please try again'))
      return false
    } finally {
      setSavingClinicalMeta(false)
    }
  }

  const handleSaveVitalsFromTab = async () => {
    const vPayload = {
      bloodPressureSystolic: vitalsDraft.bloodPressureSystolic ? Number(vitalsDraft.bloodPressureSystolic) || vitalsDraft.bloodPressureSystolic : null,
      bloodPressureDiastolic: vitalsDraft.bloodPressureDiastolic ? Number(vitalsDraft.bloodPressureDiastolic) || vitalsDraft.bloodPressureDiastolic : null,
      heartRate: vitalsDraft.heartRate ? Number(vitalsDraft.heartRate) || vitalsDraft.heartRate : null,
      temperature: vitalsDraft.temperature ? Number(vitalsDraft.temperature) || vitalsDraft.temperature : null,
      glucoseLevel: vitalsDraft.glucoseLevel ? Number(vitalsDraft.glucoseLevel) || vitalsDraft.glucoseLevel : null,
      weightKg: vitalsDraft.weightKg ? Number(vitalsDraft.weightKg) || vitalsDraft.weightKg : null,
      recordedAt: new Date().toISOString(),
    }
    setExternalVitalsForRx(vPayload)
    await saveClinicalPatch({ vitalSigns: vPayload }, (isRtl ? 'تم حفظ القياسات الحيوية ومزامنتها مع الروشتة ✅' : 'Vital signs saved and synced with the prescription ✅'))
  }

  const handleQuickAddDrugToRx = (d: EgyptianDrug | string) => {
    if (typeof d === 'string') {
      window.dispatchEvent(
        new CustomEvent('yalla:workspace-add-drug', {
          detail: { slug, name: d, dosage: 'قرص كل 12 ساعة', duration: 'لمدة 5 أيام', notes: '' },
        }),
      )
      toast.success(isRtl ? `تمت إضافة ${d} إلى الروشتة الحالية` : `${d} added to the current prescription`)
      return
    }
    const tradeEn = (d.commercial_name_en || d.name || '').trim()
    const tradeAr = (d.commercial_name_ar || d.nameAr || '').trim()
    const displayName =
      tradeEn && tradeAr && tradeEn.toLowerCase() !== tradeAr.toLowerCase()
        ? `${tradeEn} (${tradeAr})`
        : tradeEn || tradeAr || 'مستحضر دوائي'
    const priceText = (d.price_egp || d.price) ? `السعر: ${d.price_egp || d.price} ج.م` : ''
    window.dispatchEvent(
      new CustomEvent('yalla:workspace-add-drug', {
        detail: {
          slug,
          name: displayName,
          dosage: 'قرص كل 12 ساعة بعد الأكل',
          duration: 'لمدة 5 أيام',
          notes: priceText,
        },
      }),
    )
    toast.success(isRtl ? `تمت إضافة «${displayName}» للروشتة الحالية` : `"${displayName}" added to the current prescription`)
  }

  const handleCreateQuickLabOrder = async () => {
    if (!selectedPatient) {
      toast.error((isRtl ? 'اختر مريضاً أولاً لإرسال طلب التحليل' : 'Select a patient first to send a lab request'))
      return
    }
    if (quickLabTestIds.length === 0) {
      toast.error((isRtl ? 'اختر تحليلاً واحداً على الأقل' : 'Select at least one test'))
      return
    }
    setSendingQuickLab(true)
    try {
      const chosenTests = labTestsCatalog
        .filter((lt) => quickLabTestIds.includes(lt.id))
        .map((lt) => ({
          testId: lt.id,
          testName: lt.name,
          testCode: lt.code,
          price: lt.price,
          sampleType: lt.sampleType,
          prepInstructions: lt.prepInstructions,
        }))
      const idempotencyKey = buildLabOrderIdempotencyKey({
        clinicId,
        appointmentId: apptId,
        prescriptionId: selectedPatient.prescription_id || '',
        testIds: chosenTests.map((t) => String(t.testId)),
      })
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'create_order',
          patientId,
          patientName: selectedPatient.patientName,
          patientPhone: selectedPatient.phone || '',
          appointmentId: apptId,
          prescriptionId: selectedPatient.prescription_id || '',
          idempotencyKey,
          tests: chosenTests,
          paymentStatus: 'unpaid',
          assignLabQueue: false,
        }),
      })
      if (!res.ok) throw new Error('LAB_ORDER_FAILED')
      toast.success((isRtl ? 'تم إرسال طلب التحليل للمعمل وربطه بالزيارة' : 'Lab request sent and linked to the visit'))
      setQuickLabTestIds([])
    } catch {
      toast.error((isRtl ? 'تعذر إنشاء طلب التحليل — أعد المحاولة' : 'Unable to create the lab request — please try again'))
    } finally {
      setSendingQuickLab(false)
    }
  }

  const drugMatches = useMemo(() => {
    if (!tabDrugSearch.trim()) return []
    return searchDrugs(tabDrugSearch, 20)
  }, [tabDrugSearch, searchDrugs])

  return (
    <div className="space-y-4">
      {/* Tabs: one pill marker slides to the active tab */}
      {!focusMode && <div className="yc-dx-tabbar"><div className="yc-dx-tabs" role="tablist" aria-label={isRtl ? 'أقسام الكشف' : 'Consultation sections'}>
        {WORKSPACE_TABS.map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.key
          const badgeCount =
            tab.key === 'prescription' && liveSummary.drugsCount > 0
              ? liveSummary.drugsCount
              : tab.key === 'history' && patientVisits.length > 0
              ? patientVisits.length
              : tab.key === 'labs' && liveSummary.radiologyCount > 0
              ? liveSummary.radiologyCount
              : null

          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-active={active ? '' : undefined}
              onClick={() => onTabChange(tab.key)}
              title={tab.shortcut}
              className="yc-dx-tab motion-press"
            >
              {active && (
                <motion.span
                  layoutId="yc-dx-tab-marker"
                  className="yc-dx-tab-marker"
                  transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 40 }}
                />
              )}
              <Icon />
              <span>{isRtl ? tab.label : tab.labelEn}</span>
              {badgeCount !== null && <span className="yc-dx-tab-count">{badgeCount}</span>}
            </button>
          )
        })}
      </div>{tabsEnd && <div className="yc-dx-tabbar-end">{tabsEnd}</div>}</div>}

      {/* TAB 1: الكشف الطبي (Clinical Exam Overview & Flags) */}
      {activeTab === 'exam' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 yc-sec motion-enter p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                <ClipboardList className="w-4.5 h-4.5 text-[#086BFA]" />
                <span>{isRtl ? 'ملخص الكشف والتقييم الطبي السريع' : 'Consultation summary & quick assessment'}</span>
              </h3>
              {isPrescriptionsEnabled && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onTabChange('prescription')}
                  className="h-8 text-xs font-black yalla-gradient-btn text-white rounded-xl cursor-pointer gap-1.5"
                >
                  <FileSignature className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'فتح محرر الروشتة' : 'Open prescription editor'}</span>
                </Button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-secondary/40 border border-border/80 space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground block">{isRtl ? 'الشكوى الرئيسية' : 'Chief complaint'}</span>
                <p className="font-bold text-foreground">
                  {liveSummary.chiefComplaint || selectedPatient?.chiefComplaint || (isRtl ? 'لم تُسجل بعد — أضفها من تبويب الروشتة' : 'Not recorded yet — add it from the Prescription tab')}
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-secondary/40 border border-border/80 space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground block">{isRtl ? 'التشخيص السريري' : 'Clinical diagnosis'}</span>
                <p className="font-bold text-foreground">
                  {liveSummary.diagnosis || selectedPatient?.diagnosis || (isRtl ? 'قيد التشخيص' : 'Pending diagnosis')}
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'حساسية الأدوية' : 'Drug allergies'}</span>
                </Label>
                <Input
                  value={allergiesDraft}
                  onChange={(e) => setAllergiesDraft(e.target.value)}
                  placeholder={(isRtl ? 'مثال: حساسية بنسلين، سلفا...' : 'e.g. penicillin, sulfa...')}
                  className="h-9 text-xs rounded-xl bg-background border-border"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'الأمراض المزمنة' : 'Chronic diseases'}</span>
                </Label>
                <Input
                  value={chronicDraft}
                  onChange={(e) => setChronicDraft(e.target.value)}
                  placeholder={(isRtl ? 'مثال: ضغط الدم، السكري، الربو...' : 'e.g. hypertension, diabetes, asthma...')}
                  className="h-9 text-xs rounded-xl bg-background border-border"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/70">
              <Button
                type="button"
                size="sm"
                disabled={savingClinicalMeta || !apptId}
                onClick={() =>
                  void saveClinicalPatch(
                    { allergies: allergiesDraft, chronicDiseases: chronicDraft },
                    (isRtl ? 'تم تحديث المحاذير الطبية للمريض ومزامنتها مع فحص التعارض الدوائي ✅' : 'Patient\'s medical alerts updated and synced with the drug interaction check ✅'),
                  )
                }
                className="h-9 px-4 text-xs font-black bg-[#086BFA] hover:bg-[#087CF4] text-white rounded-xl cursor-pointer gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isRtl ? 'حفظ الحساسية والأمراض المزمنة' : 'Save allergies & chronic diseases'}</span>
              </Button>

              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => onTabChange('vitals')} className="h-8 text-xs rounded-xl cursor-pointer">
                  {isRtl ? 'القياسات الحيوية' : 'Vital signs'}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => onTabChange('labs')} className="h-8 text-xs rounded-xl cursor-pointer">
                  {isRtl ? 'التحاليل والأشعة' : 'Labs & imaging'}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => onTabChange('history')} className="h-8 text-xs rounded-xl cursor-pointer">
                  {isRtl ? 'سجل المريض' : 'Patient history'} ({patientVisits.length})
                </Button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 yc-sec motion-enter p-5 space-y-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2 border-b border-border pb-3">
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600" />
              <span>{isRtl ? 'مؤشرات الجلسة الحالية' : 'Current session indicators'}</span>
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35">
                <span className="text-muted-foreground font-bold">{isRtl ? 'الأدوية المكتوبة بالروشتة' : 'Medications on the prescription'}</span>
                <Badge className="bg-[#086BFA]/10 text-[#086BFA] font-mono">{liveSummary.drugsCount}</Badge>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35">
                <span className="text-muted-foreground font-bold">{isRtl ? 'الأشعة المطلوبة' : 'Requested imaging'}</span>
                <Badge className="bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono">{liveSummary.radiologyCount}</Badge>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35">
                <span className="text-muted-foreground font-bold">{isRtl ? 'موعد المتابعة القادم' : 'Next follow-up'}</span>
                <span className="font-mono font-bold text-foreground">
                  {liveSummary.followUpDate || followUpDraft || (isRtl ? 'غير محدد' : 'Not set')}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35">
                <span className="text-muted-foreground font-bold">{isRtl ? 'زيارات المريض المسجلة سابقاً' : 'Patient\'s previous visits'}</span>
                <Badge variant="outline" className="font-mono">{patientVisits.length}</Badge>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: الروشتة الطبية — Always kept mounted to preserve drafts/voice/zoom state across tab switches */}
      <div className={activeTab === 'prescription' ? 'block' : 'hidden'}>
        {isPrescriptionsEnabled ? (
          <PrescriptionEditor
            slug={slug}
            embeddedInWorkspace={true}
            focusMode={focusMode}
            activeAppointment={selectedPatient}
            externalVitals={externalVitalsForRx}
            onClinicalSummarySync={handleClinicalSummarySync}
            onDirtyChange={onDirtyChange}
            onSavedSuccess={onSavedSuccess}
            onSaveAndComplete={onSaveAndComplete}
            onSaveAndCallNext={onSaveAndCallNext}
            hasActiveQueuePatient={Boolean(selectedPatient && ['in_progress', 'examining', 'paused'].includes(String(selectedPatient.status || '')))}
            isTransitioningQueue={isBusyQueue}
          />
        ) : (
          <div className="yc-sec motion-enter p-8 text-center space-y-2">
            <Lock className="w-8 h-8 text-amber-500 mx-auto" />
            <h3 className="text-sm font-black text-foreground">{isRtl ? 'نظام الروشتات الطبية غير مفعل في باقة العيادة الحالية' : 'Prescriptions are not included in the clinic\'s current plan'}</h3>
          </div>
        )}
      </div>

      {/* TAB 3: سجل المريض (Visits, Previous Prescriptions & Full Medical Profile Link) */}
      {activeTab === 'history' && (
        <div className="yc-sec motion-enter p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <History className="w-4.5 h-4.5 text-[#086BFA]" />
              <span>{isRtl ? 'التاريخ المرضي والزيارات السابقة للمريض' : 'Patient\'s medical history & previous visits'}</span>
            </h3>
            {selectedPatient && (
              <Link
                href={`/clinic/${encodeURIComponent(slug)}/admin/patients/${encodeURIComponent(selectedPatient.id || selectedPatient.phone || 'profile')}?name=${encodeURIComponent(selectedPatient.patientName || '')}&phone=${encodeURIComponent(selectedPatient.phone || '')}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 text-xs font-black text-[#086BFA] hover:underline"
              >
                <span>{isRtl ? 'فتح الملف الكامل في صفحة مستقلة' : 'Open full record in a separate page'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>

          {!selectedPatient ? (
            <p className="text-xs text-muted-foreground py-6 text-center">
              {isRtl ? 'اختر مريضاً من الطابور لعرض سجل زياراته الطبية السابقة.' : 'Select a patient from the queue to view their previous visits.'}
            </p>
          ) : loadingVisits ? (
            <div className="flex items-center justify-center py-8 gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin text-[#086BFA]" />
              <span>{isRtl ? 'جاري تحميل زيارات المريض السابقة...' : 'Loading the patient\'s previous visits...'}</span>
            </div>
          ) : patientVisits.length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center">
              {isRtl ? 'لا توجد زيارات سابقة مسجلة لهذا المريض.' : 'No previous visits recorded for this patient.'}
            </p>
          ) : (
            <div className="space-y-2.5">
              {patientVisits.map((visit) => (
                <div
                  key={visit.id}
                  className="p-3.5 rounded-2xl border border-border bg-secondary/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-black text-xs text-[#086BFA]">{visit.date}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {tDynamic(visit.serviceName) || (isRtl ? 'كشف' : 'Consultation')}
                      </Badge>
                      {visit.id === apptId && (
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]">
                          {isRtl ? 'الزيارة الحالية' : 'Current visit'}
                        </Badge>
                      )}
                      {visit.status && (
                        <span className="text-[10px] text-muted-foreground">
                          ({visit.status === 'completed' ? (isRtl ? 'مكتملة' : 'Completed') : visit.status === 'in_progress' ? (isRtl ? 'جارية' : 'In progress') : visit.status})
                        </span>
                      )}
                    </div>
                    {(visit.chiefComplaint || visit.diagnosis) && (
                      <p className="text-xs font-bold text-foreground truncate">
                        {visit.chiefComplaint ? `${isRtl ? 'الشكوى:' : 'Complaint:'} ${visit.chiefComplaint} • ` : ''}
                        {visit.diagnosis ? `${isRtl ? 'التشخيص:' : 'Diagnosis:'} ${visit.diagnosis}` : ''}
                      </p>
                    )}
                    {Array.isArray(visit.drugs) && visit.drugs.length > 0 && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        {isRtl ? 'الأدوية:' : 'Medications:'} {visit.drugs.map((d: any) => d.name).filter(Boolean).join('، ')}
                      </p>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedHistoryVisit(visit)}
                    className="h-8 text-xs font-bold rounded-xl shrink-0 cursor-pointer"
                  >
                    {isRtl ? 'عرض تفاصيل الزيارة' : 'View visit details'}
                  </Button>
                </div>
              ))}
            </div>
          )}

          {selectedHistoryVisit && (
            <VisitDetailsModal
              visit={selectedHistoryVisit}
              clinic={clinic}
              onClose={() => setSelectedHistoryVisit(null)}
            />
          )}
        </div>
      )}

      {/* TAB 4: دليل الأدوية السريع (Quick Add to Open Prescription) */}
      {activeTab === 'drugs' && (
        <div className="yc-sec motion-enter p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <Pill className="w-4.5 h-4.5 text-[#086BFA]" />
              <span>{isRtl ? 'دليل الأدوية المعتمد — إضافة فورية للروشتة' : 'Approved drug guide — add instantly to the prescription'}</span>
            </h3>
            <Link
              href={`/clinic/${encodeURIComponent(slug)}/admin/drugs`}
              className="text-xs font-bold text-[#086BFA] hover:underline flex items-center gap-1"
            >
              <span>{isRtl ? 'فتح الدليل الكامل' : 'Open full guide'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>

          {!isDrugsEnabled ? (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>{isRtl ? 'ميزة دليل الأدوية مقفولة في باقة العيادة الحالية.' : 'The drug guide is locked in the clinic\'s current plan.'}</span>
            </div>
          ) : (
            <>
              {favoriteDrugs.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                    <span>{isRtl ? 'الأدوية المفضلة للطبيب' : 'Doctor\'s favorite medications'}</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {favoriteDrugs.map((fav) => (
                      <button
                        key={fav}
                        type="button"
                        onClick={() => handleQuickAddDrugToRx(fav)}
                        className="px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-xs font-bold text-amber-800 dark:text-amber-300 cursor-pointer flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{fav}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute start-3 top-3 text-muted-foreground" />
                  <Input
                    value={tabDrugSearch}
                    onChange={(e) => setTabDrugSearch(e.target.value)}
                    placeholder={(isRtl ? 'ابحث باسم الدواء التجاري أو المادة الفعالة (عربي / إنجليزي)...' : 'Search by brand name or active ingredient (Arabic / English)...')}
                    className="h-10 ps-9 text-xs rounded-xl bg-background border-border"
                  />
                </div>
                <Button
                  type="button"
                  disabled={!tabDrugSearch.trim() || syncingDrugTab}
                  onClick={async () => {
                    setSyncingDrugTab(true)
                    try {
                      const found = await syncDrugLive(tabDrugSearch)
                      if (found.length > 0) toast.success(isRtl ? `تم العثور على ${found.length} مستحضر` : `Found ${found.length} products`)
                      else toast.info((isRtl ? 'لم يتم العثور على نتائج مطابقة' : 'No matching results found'))
                    } finally {
                      setSyncingDrugTab(false)
                    }
                  }}
                  variant="outline"
                  className="h-10 text-xs font-bold rounded-xl cursor-pointer gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#086BFA]" />
                  <span>{syncingDrugTab ? (isRtl ? 'جاري البحث...' : 'Searching...') : (isRtl ? 'بحث مباشر' : 'Live search')}</span>
                </Button>
              </div>

              {tabDrugSearch.trim() && (
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {drugMatches.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-4">
                      {isRtl ? 'لا توجد نتائج محلية مطابقة — جرب زر «بحث مباشر».' : 'No local matches — try "Live search".'}
                    </p>
                  ) : (
                    drugMatches.map((d, idx) => {
                      const tradeEn = d.commercial_name_en || d.name || ''
                      const tradeAr = d.commercial_name_ar || d.nameAr || ''
                      return (
                        <div
                          key={d.id || idx}
                          className="p-3 rounded-xl border border-border bg-secondary/20 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-black text-foreground truncate" dir="ltr">
                              {tradeEn} {tradeAr ? `• ${tradeAr}` : ''}
                            </p>
                            {(d.scientific_name || d.activeIngredient || d.price_egp) && (
                              <p className="text-[11px] text-muted-foreground truncate">
                                {d.scientific_name || d.activeIngredient || ''}
                                {d.price_egp ? ` • ${d.price_egp} ${currency}` : ''}
                              </p>
                            )}
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              handleQuickAddDrugToRx(d)
                              onTabChange('prescription')
                            }}
                            className="h-8 text-[11px] font-black bg-[#086BFA] hover:bg-[#087CF4] text-white rounded-xl cursor-pointer shrink-0 gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isRtl ? 'إضافة للروشتة' : 'Add to prescription'}</span>
                          </Button>
                        </div>
                      )
                    })
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 5: التحاليل والأشعة */}
      {activeTab === 'labs' && (
        <div className="space-y-4">
          {!isLabEnabled ? (
            <div className="yc-sec motion-enter p-6 text-xs text-muted-foreground flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-500" />
              <span>{isRtl ? 'نظام التحاليل المعملية غير مفعل في باقة العيادة الحالية. يمكنك طلب الأشعة من تبويب الروشتة.' : 'Lab tests are not included in the clinic\'s current plan. You can request imaging from the Prescription tab.'}</span>
            </div>
          ) : (
            <div className="yc-sec motion-enter p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                  <FlaskConical className="w-4.5 h-4.5 text-teal-600" />
                  <span>{isRtl ? 'طلب تحاليل معملية سريعة للمريض' : 'Quick lab request for the patient'}</span>
                </h3>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {quickLabTestIds.length} {isRtl ? 'محدد' : 'selected'}
                </Badge>
              </div>
              {labTestsCatalog.length === 0 ? (
                <p className="text-xs text-muted-foreground">{isRtl ? 'لا توجد تحاليل مسجلة في كتالوج المعمل بعد.' : 'No tests in the lab catalog yet.'}</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {labTestsCatalog.map((lt) => {
                      const checked = quickLabTestIds.includes(lt.id)
                      return (
                        <button
                          key={lt.id}
                          type="button"
                          onClick={() =>
                            setQuickLabTestIds((prev) =>
                              checked ? prev.filter((x) => x !== lt.id) : [...prev, lt.id],
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            checked
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-background text-foreground border-border hover:border-teal-400'
                          }`}
                        >
                          {checked ? '✓ ' : '+ '}
                          {lt.name} {lt.price ? `(${lt.price} ${currency})` : ''}
                        </button>
                      )
                    })}
                  </div>
                  <div className="flex items-center gap-2 pt-2">
                    <Button
                      type="button"
                      disabled={sendingQuickLab || quickLabTestIds.length === 0 || !selectedPatient}
                      onClick={() => void handleCreateQuickLabOrder()}
                      className="h-9 px-4 text-xs font-black bg-teal-600 hover:bg-teal-700 text-white rounded-xl cursor-pointer"
                    >
                      {sendingQuickLab ? (isRtl ? 'جاري الإرسال...' : 'Sending...') : (isRtl ? 'إرسال طلب التحليل للمعمل' : 'Send lab request')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => onTabChange('prescription')}
                      className="h-9 text-xs font-bold rounded-xl cursor-pointer gap-1.5"
                    >
                      <Scan className="w-3.5 h-3.5 text-indigo-600" />
                      <span>{isRtl ? 'إضافة أشعة داخل الروشتة' : 'Add imaging to the prescription'}</span>
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {selectedPatient?.phone && (
            <PatientLabResultsSection
              slug={slug}
              patientPhone={selectedPatient.phone}
              patientName={selectedPatient.patientName}
            />
          )}
        </div>
      )}

      {/* TAB 6: القياسات الحيوية */}
      {activeTab === 'vitals' && (
        <div className="space-y-4">
        <div className="yc-sec motion-enter p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <HeartPulse className="w-4.5 h-4.5 text-rose-500" />
              <span>{isRtl ? 'العلامات والقياسات الحيوية للمريض' : 'Patient\'s vital signs'}</span>
            </h3>
            {previousVitalsRecord?.vitalSigns && (
              <Badge variant="outline" className="text-[11px] font-mono">
                {isRtl ? 'آخر قياس مسجل' : 'Last recorded'} ({previousVitalsRecord.date}):
                {previousVitalsRecord.vitalSigns.bloodPressureSystolic
                  ? ` BP ${previousVitalsRecord.vitalSigns.bloodPressureSystolic}/${previousVitalsRecord.vitalSigns.bloodPressureDiastolic || '--'}`
                  : ''}
                {previousVitalsRecord.vitalSigns.heartRate ? ` • HR ${previousVitalsRecord.vitalSigns.heartRate}` : ''}
                {previousVitalsRecord.vitalSigns.weightKg ? ` • ${previousVitalsRecord.vitalSigns.weightKg}kg` : ''}
              </Badge>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">{isRtl ? 'ضغط الدم الانقباضي (Sys)' : 'Systolic BP (Sys)'}</Label>
              <Input
                type="number"
                value={vitalsDraft.bloodPressureSystolic}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, bloodPressureSystolic: e.target.value }))}
                placeholder="120"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">{isRtl ? 'ضغط الدم الانبساطي (Dia)' : 'Diastolic BP (Dia)'}</Label>
              <Input
                type="number"
                value={vitalsDraft.bloodPressureDiastolic}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, bloodPressureDiastolic: e.target.value }))}
                placeholder="80"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">{isRtl ? 'نبض القلب (bpm)' : 'Heart rate (bpm)'}</Label>
              <Input
                type="number"
                value={vitalsDraft.heartRate}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, heartRate: e.target.value }))}
                placeholder="75"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">{isRtl ? 'الحرارة (°C)' : 'Temperature (°C)'}</Label>
              <Input
                type="number"
                step="0.1"
                value={vitalsDraft.temperature}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, temperature: e.target.value }))}
                placeholder="37.0"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">{isRtl ? 'السكر العشوائي (mg/dL)' : 'Random blood sugar (mg/dL)'}</Label>
              <Input
                type="number"
                value={vitalsDraft.glucoseLevel}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, glucoseLevel: e.target.value }))}
                placeholder="110"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">{isRtl ? 'الوزن (kg)' : 'Weight (kg)'}</Label>
              <Input
                type="number"
                step="0.5"
                value={vitalsDraft.weightKg}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, weightKg: e.target.value }))}
                placeholder="72"
                className="h-9 text-xs rounded-xl"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/70">
            <Button
              type="button"
              disabled={savingClinicalMeta || !apptId}
              onClick={() => void handleSaveVitalsFromTab()}
              className="h-9 px-5 text-xs font-black yalla-gradient-btn text-white rounded-xl cursor-pointer gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isRtl ? 'حفظ القياسات ومزامنتها مع الروشتة' : 'Save vitals & sync with prescription'}</span>
            </Button>
          </div>
        </div>
          <section className="motion-enter space-y-2" aria-label={isRtl ? 'القياسات عبر الزيارات' : 'Vitals across visits'}>
            <h3 className="flex items-center gap-2 px-1 text-sm font-black text-foreground">
              <HeartPulse className="h-4 w-4 text-[#087CF4]" />
              {isRtl ? 'القياسات عبر الزيارات' : 'Vitals across visits'}
            </h3>
            <VitalsTrendChart points={vitalsSeries} isRtl={isRtl} />
          </section>
        </div>
      )}

      {activeTab === 'followup' && (
        <div className="yc-sec motion-enter p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <Calendar className="w-4.5 h-4.5 text-emerald-600" />
              <span>{isRtl ? 'تحديد وإدارة موعد المتابعة القادمة' : 'Set & manage the next follow-up'}</span>
            </h3>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">{isRtl ? 'تاريخ المتابعة القادم' : 'Next follow-up date'}</Label>
              <Input
                type="date"
                value={followUpDraft}
                onChange={(e) => setFollowUpDraft(e.target.value)}
                className="h-10 w-52 text-xs rounded-xl"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 sm:pt-5">
              {[
                { label: (isRtl ? 'بعد أسبوع (+7)' : 'In 1 week (+7)'), days: 7 },
                { label: (isRtl ? 'بعد أسبوعين (+14)' : 'In 2 weeks (+14)'), days: 14 },
                { label: (isRtl ? 'بعد شهر (+30)' : 'In 1 month (+30)'), days: 30 },
              ].map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => {
                    const d = new Date()
                    d.setDate(d.getDate() + opt.days)
                    setFollowUpDraft(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d))
                  }}
                  className="px-3 py-2 text-xs font-bold rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 cursor-pointer"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border/70">
            <Button
              type="button"
              disabled={savingClinicalMeta || !apptId}
              onClick={() =>
                void saveClinicalPatch(
                  { followUpDate: followUpDraft },
                  (isRtl ? 'تم حفظ موعد المتابعة ومزامنته مع الروشتة ✅' : 'Follow-up date saved and synced with the prescription ✅'),
                )
              }
              className="h-9 px-5 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl cursor-pointer gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isRtl ? 'حفظ موعد المتابعة' : 'Save follow-up'}</span>
            </Button>

            <Link
              href={`/clinic/${encodeURIComponent(slug)}/admin/booking`}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-bold rounded-xl border border-border hover:bg-secondary text-foreground transition-colors"
            >
              <span>{isRtl ? 'حجز موعد متابعة فعلي بجدول الاستقبال' : 'Book an actual follow-up in the reception schedule'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
