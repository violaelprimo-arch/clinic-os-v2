'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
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
  shortcut: string
  icon: any
}> = [
  { key: 'exam', label: 'الكشف الطبي', shortcut: 'Alt+1', icon: Stethoscope },
  { key: 'prescription', label: 'الروشتة الطبية', shortcut: 'Alt+2', icon: FileSignature },
  { key: 'history', label: 'سجل المريض', shortcut: 'Alt+3', icon: History },
  { key: 'drugs', label: 'دليل الأدوية', shortcut: 'Alt+4', icon: Pill },
  { key: 'labs', label: 'التحاليل والأشعة', shortcut: 'Alt+5', icon: FlaskConical },
  { key: 'vitals', label: 'القياسات الحيوية', shortcut: 'Alt+6', icon: HeartPulse },
  { key: 'followup', label: 'المتابعة القادمة', shortcut: 'Alt+7', icon: CalendarClock },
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
  onHistoryLastVisitLoaded?: (lastDate: string | null) => void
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
  onHistoryLastVisitLoaded,
}: WorkspaceClinicalTabsProps) {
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
      toast.info('اختر مريضاً من الطابور أولاً لحفظ التعديلات في ملف الزيارة')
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
      toast.error('تعذر حفظ البيانات السريرية — أعد المحاولة')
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
    await saveClinicalPatch({ vitalSigns: vPayload }, 'تم حفظ القياسات الحيوية ومزامنتها مع الروشتة ✅')
  }

  const handleQuickAddDrugToRx = (d: EgyptianDrug | string) => {
    if (typeof d === 'string') {
      window.dispatchEvent(
        new CustomEvent('yalla:workspace-add-drug', {
          detail: { slug, name: d, dosage: 'قرص كل 12 ساعة', duration: 'لمدة 5 أيام', notes: '' },
        }),
      )
      toast.success(`تمت إضافة ${d} إلى الروشتة الحالية`)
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
    toast.success(`تمت إضافة «${displayName}» للروشتة الحالية`)
  }

  const handleCreateQuickLabOrder = async () => {
    if (!selectedPatient) {
      toast.error('اختر مريضاً أولاً لإرسال طلب التحليل')
      return
    }
    if (quickLabTestIds.length === 0) {
      toast.error('اختر تحليلاً واحداً على الأقل')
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
      toast.success('تم إرسال طلب التحليل للمعمل وربطه بالزيارة')
      setQuickLabTestIds([])
    } catch {
      toast.error('تعذر إنشاء طلب التحليل — أعد المحاولة')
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
      {/* Seamless 7-Tab Navigation Strip */}
      <div className="yalla-card p-2 border border-border overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-max">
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
                onClick={() => onTabChange(tab.key)}
                title={tab.shortcut}
                className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#086BFA] text-white shadow-[0_6px_18px_-6px_rgba(8,107,250,0.55)]'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                {badgeCount !== null && (
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono ${
                      active ? 'bg-white/20 text-white' : 'bg-primary/10 text-primary'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* TAB 1: الكشف الطبي (Clinical Exam Overview & Flags) */}
      {activeTab === 'exam' && (
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 yalla-card p-5 border border-border space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                <ClipboardList className="w-4.5 h-4.5 text-[#086BFA]" />
                <span>ملخص الكشف والتقييم الطبي السريع</span>
              </h3>
              {isPrescriptionsEnabled && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onTabChange('prescription')}
                  className="h-8 text-xs font-black yalla-gradient-btn text-white rounded-xl cursor-pointer gap-1.5"
                >
                  <FileSignature className="w-3.5 h-3.5" />
                  <span>فتح محرر الروشتة</span>
                </Button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-secondary/40 border border-border/80 space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground block">الشكوى الرئيسية</span>
                <p className="font-bold text-foreground">
                  {liveSummary.chiefComplaint || selectedPatient?.chiefComplaint || 'لم تُسجل بعد — أضفها من تبويب الروشتة'}
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-secondary/40 border border-border/80 space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground block">التشخيص السريري</span>
                <p className="font-bold text-foreground">
                  {liveSummary.diagnosis || selectedPatient?.diagnosis || 'قيد التشخيص'}
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>حساسية الأدوية</span>
                </Label>
                <Input
                  value={allergiesDraft}
                  onChange={(e) => setAllergiesDraft(e.target.value)}
                  placeholder="مثال: حساسية بنسلين، سلفا..."
                  className="h-9 text-xs rounded-xl bg-background border-border"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" />
                  <span>الأمراض المزمنة</span>
                </Label>
                <Input
                  value={chronicDraft}
                  onChange={(e) => setChronicDraft(e.target.value)}
                  placeholder="مثال: ضغط الدم، السكري، الربو..."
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
                    'تم تحديث المحاذير الطبية للمريض ومزامنتها مع فحص التعارض الدوائي ✅',
                  )
                }
                className="h-9 px-4 text-xs font-black bg-[#086BFA] hover:bg-[#087CF4] text-white rounded-xl cursor-pointer gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ الحساسية والأمراض المزمنة</span>
              </Button>

              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => onTabChange('vitals')} className="h-8 text-xs rounded-xl cursor-pointer">
                  القياسات الحيوية
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => onTabChange('labs')} className="h-8 text-xs rounded-xl cursor-pointer">
                  التحاليل والأشعة
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => onTabChange('history')} className="h-8 text-xs rounded-xl cursor-pointer">
                  سجل المريض ({patientVisits.length})
                </Button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 yalla-card p-5 border border-border space-y-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2 border-b border-border pb-3">
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600" />
              <span>مؤشرات الجلسة الحالية</span>
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35">
                <span className="text-muted-foreground font-bold">الأدوية المكتوبة بالروشتة</span>
                <Badge className="bg-[#086BFA]/10 text-[#086BFA] font-mono">{liveSummary.drugsCount}</Badge>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35">
                <span className="text-muted-foreground font-bold">الأشعة المطلوبة</span>
                <Badge className="bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono">{liveSummary.radiologyCount}</Badge>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35">
                <span className="text-muted-foreground font-bold">موعد المتابعة القادم</span>
                <span className="font-mono font-bold text-foreground">
                  {liveSummary.followUpDate || followUpDraft || 'غير محدد'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35">
                <span className="text-muted-foreground font-bold">زيارات المريض المسجلة سابقاً</span>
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
          <div className="yalla-card p-8 border border-border text-center space-y-2">
            <Lock className="w-8 h-8 text-amber-500 mx-auto" />
            <h3 className="text-sm font-black text-foreground">نظام الروشتات الطبية غير مفعل في باقة العيادة الحالية</h3>
          </div>
        )}
      </div>

      {/* TAB 3: سجل المريض (Visits, Previous Prescriptions & Full Medical Profile Link) */}
      {activeTab === 'history' && (
        <div className="yalla-card p-5 border border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <History className="w-4.5 h-4.5 text-[#086BFA]" />
              <span>التاريخ المرضي والزيارات السابقة للمريض</span>
            </h3>
            {selectedPatient && (
              <Link
                href={`/clinic/${encodeURIComponent(slug)}/admin/patients/${encodeURIComponent(selectedPatient.id || selectedPatient.phone || 'profile')}?name=${encodeURIComponent(selectedPatient.patientName || '')}&phone=${encodeURIComponent(selectedPatient.phone || '')}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 text-xs font-black text-[#086BFA] hover:underline"
              >
                <span>فتح الملف الكامل في صفحة مستقلة</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>

          {!selectedPatient ? (
            <p className="text-xs text-muted-foreground py-6 text-center">
              اختر مريضاً من الطابور لعرض سجل زياراته الطبية السابقة.
            </p>
          ) : loadingVisits ? (
            <div className="flex items-center justify-center py-8 gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin text-[#086BFA]" />
              <span>جاري تحميل زيارات المريض السابقة...</span>
            </div>
          ) : patientVisits.length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center">
              لا توجد زيارات سابقة مسجلة لهذا المريض.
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
                        {visit.serviceName || 'كشف'}
                      </Badge>
                      {visit.id === apptId && (
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]">
                          الزيارة الحالية
                        </Badge>
                      )}
                      {visit.status && (
                        <span className="text-[10px] text-muted-foreground">
                          ({visit.status === 'completed' ? 'مكتملة' : visit.status === 'in_progress' ? 'جارية' : visit.status})
                        </span>
                      )}
                    </div>
                    {(visit.chiefComplaint || visit.diagnosis) && (
                      <p className="text-xs font-bold text-foreground truncate">
                        {visit.chiefComplaint ? `الشكوى: ${visit.chiefComplaint} • ` : ''}
                        {visit.diagnosis ? `التشخيص: ${visit.diagnosis}` : ''}
                      </p>
                    )}
                    {Array.isArray(visit.drugs) && visit.drugs.length > 0 && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        الأدوية: {visit.drugs.map((d: any) => d.name).filter(Boolean).join('، ')}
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
                    عرض تفاصيل الزيارة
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
        <div className="yalla-card p-5 border border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <Pill className="w-4.5 h-4.5 text-[#086BFA]" />
              <span>دليل الأدوية المعتمد — إضافة فورية للروشتة</span>
            </h3>
            <Link
              href={`/clinic/${encodeURIComponent(slug)}/admin/drugs`}
              className="text-xs font-bold text-[#086BFA] hover:underline flex items-center gap-1"
            >
              <span>فتح الدليل الكامل</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>

          {!isDrugsEnabled ? (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>ميزة دليل الأدوية مقفولة في باقة العيادة الحالية.</span>
            </div>
          ) : (
            <>
              {favoriteDrugs.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                    <span>الأدوية المفضلة للطبيب</span>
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
                    placeholder="ابحث باسم الدواء التجاري أو المادة الفعالة (عربي / إنجليزي)..."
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
                      if (found.length > 0) toast.success(`تم العثور على ${found.length} مستحضر`)
                      else toast.info('لم يتم العثور على نتائج مطابقة')
                    } finally {
                      setSyncingDrugTab(false)
                    }
                  }}
                  variant="outline"
                  className="h-10 text-xs font-bold rounded-xl cursor-pointer gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#086BFA]" />
                  <span>{syncingDrugTab ? 'جاري البحث...' : 'بحث مباشر'}</span>
                </Button>
              </div>

              {tabDrugSearch.trim() && (
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {drugMatches.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-4">
                      لا توجد نتائج محلية مطابقة — جرب زر «بحث مباشر».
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
                                {d.price_egp ? ` • ${d.price_egp} ج.م` : ''}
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
                            <span>إضافة للروشتة</span>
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
            <div className="yalla-card p-6 border border-border text-xs text-muted-foreground flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-500" />
              <span>نظام التحاليل المعملية غير مفعل في باقة العيادة الحالية. يمكنك طلب الأشعة من تبويب الروشتة.</span>
            </div>
          ) : (
            <div className="yalla-card p-5 border border-border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                  <FlaskConical className="w-4.5 h-4.5 text-teal-600" />
                  <span>طلب تحاليل معملية سريعة للمريض</span>
                </h3>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {quickLabTestIds.length} محدد
                </Badge>
              </div>
              {labTestsCatalog.length === 0 ? (
                <p className="text-xs text-muted-foreground">لا توجد تحاليل مسجلة في كتالوج المعمل بعد.</p>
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
                          {lt.name} {lt.price ? `(${lt.price} ج.م)` : ''}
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
                      {sendingQuickLab ? 'جاري الإرسال...' : 'إرسال طلب التحليل للمعمل'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => onTabChange('prescription')}
                      className="h-9 text-xs font-bold rounded-xl cursor-pointer gap-1.5"
                    >
                      <Scan className="w-3.5 h-3.5 text-indigo-600" />
                      <span>إضافة أشعة داخل الروشتة</span>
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
        <div className="yalla-card p-5 border border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <HeartPulse className="w-4.5 h-4.5 text-rose-500" />
              <span>العلامات والقياسات الحيوية للمريض</span>
            </h3>
            {previousVitalsRecord?.vitalSigns && (
              <Badge variant="outline" className="text-[11px] font-mono">
                آخر قياس مسجل ({previousVitalsRecord.date}):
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
              <Label className="text-[11px] font-bold text-muted-foreground">ضغط الدم الانقباضي (Sys)</Label>
              <Input
                type="number"
                value={vitalsDraft.bloodPressureSystolic}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, bloodPressureSystolic: e.target.value }))}
                placeholder="120"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">ضغط الدم الانبساطي (Dia)</Label>
              <Input
                type="number"
                value={vitalsDraft.bloodPressureDiastolic}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, bloodPressureDiastolic: e.target.value }))}
                placeholder="80"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">نبض القلب (bpm)</Label>
              <Input
                type="number"
                value={vitalsDraft.heartRate}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, heartRate: e.target.value }))}
                placeholder="75"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">الحرارة (°C)</Label>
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
              <Label className="text-[11px] font-bold text-muted-foreground">السكر العشوائي (mg/dL)</Label>
              <Input
                type="number"
                value={vitalsDraft.glucoseLevel}
                onChange={(e) => setVitalsDraft((p) => ({ ...p, glucoseLevel: e.target.value }))}
                placeholder="110"
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold text-muted-foreground">الوزن (kg)</Label>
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
              <span>حفظ القياسات ومزامنتها مع الروشتة</span>
            </Button>
          </div>
        </div>
      )}

      {/* TAB 7: المتابعة القادمة */}
      {activeTab === 'followup' && (
        <div className="yalla-card p-5 border border-border space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <Calendar className="w-4.5 h-4.5 text-emerald-600" />
              <span>تحديد وإدارة موعد المتابعة القادمة</span>
            </h3>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">تاريخ المتابعة القادم</Label>
              <Input
                type="date"
                value={followUpDraft}
                onChange={(e) => setFollowUpDraft(e.target.value)}
                className="h-10 w-52 text-xs rounded-xl"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 sm:pt-5">
              {[
                { label: 'بعد أسبوع (+7)', days: 7 },
                { label: 'بعد أسبوعين (+14)', days: 14 },
                { label: 'بعد شهر (+30)', days: 30 },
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
                  'تم حفظ موعد المتابعة ومزامنته مع الروشتة ✅',
                )
              }
              className="h-9 px-5 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl cursor-pointer gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>حفظ موعد المتابعة</span>
            </Button>

            <Link
              href={`/clinic/${encodeURIComponent(slug)}/admin/booking`}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-bold rounded-xl border border-border hover:bg-secondary text-foreground transition-colors"
            >
              <span>حجز موعد متابعة فعلي بجدول الاستقبال</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
