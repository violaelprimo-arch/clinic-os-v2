'use client'
import { HelpTip } from '@/components/common/HelpTip'
import { usePrescriptionBranches } from '@/hooks/usePrescriptionBranches'
import { prescriptionClinicDetails } from '@/lib/prescription-clinic'
import { watchClinicProfile } from '@/lib/clinic-profile-client'
import { useClinicProfile } from '@/context/ClinicProfileContext'

import { use, useState, useEffect, useMemo, useRef, useCallback, type CSSProperties } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Plus, Printer, Trash2, Search, FileSignature, MapPin, Globe, Loader2,
  Phone, User as UserIcon, Star, Check, MessageCircle,
  FileText, ShieldCheck, ChevronDown, Sparkles, Download, Palette, Image as ImageIcon, Lock,
  Eye, ZoomIn, ZoomOut, ExternalLink, AlertTriangle, Zap, RotateCcw, BookmarkCheck,
  HeartPulse, Activity, X, Layers, Pencil, Save, Calendar, Scan, CheckCircle2, CloudOff, WifiOff, ArrowLeftRight, Settings2, Maximize2, Minimize2, ShieldAlert
} from 'lucide-react'
import {
  buildLabOrderIdempotencyKey,
  buildPrescriptionDraftScope,
} from '@/lib/prescription-draft'
import {
  hasMeaningfulPrescriptionDraftContent,
  normalizeRadiologyOrders,
  type RadiologyOrderItem,
} from '@/lib/prescription-types'
import {
  PrescriptionTemplateModal,
  type PrescriptionTemplate,
  type TemplateDrugItem
} from '@/components/clinic/PrescriptionTemplateModal'
import { motion, AnimatePresence } from 'framer-motion'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { toast } from 'sonner'
import { db } from '@/lib/firebase'
import { collection, addDoc, query, where, getDocs, getDoc, doc, updateDoc, onSnapshot, limit } from 'firebase/firestore'
import { tallyFrequentDrugs, type FrequentDrug } from '@/lib/doctor-case-history'
import { findDrugInteractions } from '@/lib/drug-interactions'
import { checkDrugSafety } from '@/lib/drug-safety'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useEgyptianDrugs, type EgyptianDrug } from '@/hooks/useEgyptianDrugs'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { A4Prescription } from '@/components/clinic/A4Prescription'
import { RxSplitResizer, useRxSplit } from '@/components/clinic/doctor/RxSplitResizer'
import { WhatsAppShareButton } from '@/components/common/WhatsAppShareButton'
import { WhatsAppDeliveryBadge } from '@/components/clinic/WhatsAppDeliveryBadge'
import { useClinicWhatsAppPolicy } from '@/lib/useClinicWhatsAppPolicy'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { printHtmlViaIframe, generateA4PrescriptionHtml } from '@/lib/printService'
import {
  generateCleanRxFileName,
  formatEgyptianPhoneForWhatsApp,
  openWhatsAppRecordShare
} from '@/lib/whatsappShare'
import { getClinicUrl } from '@/lib/clinic-url'
import { useLanguage } from '@/context/LanguageContext'
import { VoiceDictationButton } from '@/components/clinic/VoiceDictationButton'
import { stopGlobalVoiceDictation } from '@/hooks/useVoiceDictation'
import { DictationLanguage } from '@/types/speech'
import { InstructionAutocompleteInput } from '@/components/clinic/InstructionAutocompleteInput'
import {
  fetchPrescriptionSuggestions,
  savePrescriptionSuggestions
} from '@/lib/prescriptionSuggestions'
import { serverMessage } from '@/lib/utils'
import { drugCompanyLabel } from '@/lib/drugCompanyNames'
import { searchMasterCatalog } from '@/lib/lab-templates'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { Modal, ModalHeader } from '@/components/ui/modal'
import { ActionMenu } from '@/components/common/ActionMenu'
import { isQueuedResponse, offlineMutation } from '@/lib/offline/offline-fetch'
import { newClientPrescriptionId } from '@/lib/offline/client-ids'
import { settleLocalWrite } from '@/lib/offline/firestore-write'

export interface PrescriptionEditorProps {
  slug: string
  embeddedInWorkspace?: boolean
  focusMode?: boolean
  activeAppointment?: any | null
  externalVitals?: {
    bloodPressureSystolic?: string | number | null
    bloodPressureDiastolic?: string | number | null
    heartRate?: string | number | null
    temperature?: string | number | null
    glucoseLevel?: string | number | null
    weightKg?: string | number | null
  } | null
  onClinicalSummarySync?: (patch: {
    diagnosis?: string
    chiefComplaint?: string
    medicalHistory?: string
    followUpDate?: string
    drugsCount?: number
    radiologyCount?: number
    allergies?: string
    chronicDiseases?: string
  }) => void
  onDirtyChange?: (dirty: boolean) => void
  onSavedSuccess?: (res: { prescriptionId: string; appointmentId?: string }) => void
  onSaveAndComplete?: () => Promise<void> | void
  onSaveAndCallNext?: () => Promise<void> | void
  hasActiveQueuePatient?: boolean
  isTransitioningQueue?: boolean
  /**
   * Lets the workspace save whatever is written here (Rx, vitals) before the
   * visit is finished from anywhere (patient band, focus bar, queue guard).
   */
  onRegisterFinishSaver?: (saver: (() => Promise<boolean>) | null) => void
}

export function PrescriptionEditor({
  slug,
  embeddedInWorkspace = false,
  focusMode = false,
  activeAppointment = null,
  externalVitals = null,
  onClinicalSummarySync,
  onDirtyChange,
  onSavedSuccess,
  onSaveAndComplete,
  onSaveAndCallNext,
  hasActiveQueuePatient = false,
  isTransitioningQueue = false,
  onRegisterFinishSaver,
}: PrescriptionEditorProps) {
  const searchParams = useSearchParams()
  const { t, tDynamic, dir, isRtl, language } = useLanguage()
  const sharedClinicProfile = useClinicProfile()

  const [savedRxId, setSavedRxId] = useState('')
  const [appointmentId, setAppointmentId] = useState(
    () => String(activeAppointment?.id || searchParams?.get('appointmentId') || ''),
  )
  const [patientId, setPatientId] = useState(
    () => String(activeAppointment?.patientId || activeAppointment?.patient_id || searchParams?.get('patientId') || ''),
  )
  const [patientName, setPatientName] = useState(
    () => String(activeAppointment?.patientName || searchParams?.get('patientName') || ''),
  )
  const [patientPhone, setPatientPhone] = useState(
    () => String(activeAppointment?.phone || searchParams?.get('phone') || searchParams?.get('patientPhone') || ''),
  )
  const [diagnosis, setDiagnosis] = useState(
    () => String(activeAppointment?.diagnosis || ''),
  )
  const [chiefComplaint, setChiefComplaint] = useState(
    () => String(activeAppointment?.chiefComplaint || ''),
  )
  const [medicalHistory, setMedicalHistory] = useState(
    () => String(activeAppointment?.medicalHistory || ''),
  )
  const [followUpDate, setFollowUpDate] = useState(
    () => String(activeAppointment?.followUpDate || activeAppointment?.nextVisitDate || ''),
  )
  const [radiologyOrders, setRadiologyOrders] = useState<RadiologyOrderItem[]>(
    () => normalizeRadiologyOrders(activeAppointment?.radiologyOrders),
  )
  const [age, setAge] = useState(
    () => String(activeAppointment?.age || activeAppointment?.dob || searchParams?.get('age') || ''),
  )
  const [instructions, setInstructions] = useState(
    () => String(activeAppointment?.instructions || ''),
  )
  const [patientAllergies, setPatientAllergies] = useState(
    () => String(activeAppointment?.allergies || ''),
  )
  const [patientChronicDiseases, setPatientChronicDiseases] = useState(
    () => String(activeAppointment?.chronicDiseases || ''),
  )
  const [showAllergiesInput, setShowAllergiesInput] = useState(false)
  // Inside the doctor panel the patient header already shows name/phone/age,
  // so those inputs fold away until the doctor wants to correct them.
  const [showPatientFields, setShowPatientFields] = useState(false)
  const [showProtocolPicker, setShowProtocolPicker] = useState(false)
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false)
  const [templateToEdit, setTemplateToEdit] = useState<PrescriptionTemplate | null>(null)
  const [templateDraftData, setTemplateDraftData] = useState<{
    diagnosis?: string
    instructions?: string
    drugs?: TemplateDrugItem[]
  } | null>(null)
  const [hiddenBuiltinIds, setHiddenBuiltinIds] = useState<string[]>([])
  const [customProtocols, setCustomProtocols] = useState<any[]>([])
  const [isDraftRestored, setIsDraftRestored] = useState(false)
  const [draftSyncStatus, setDraftSyncStatus] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'offline'>('idle')
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null)
  const isFormDirtyRef = useRef(false)
  const hydratedScopeRef = useRef<string>('')
  const [isPreviewHydrated, setIsPreviewHydrated] = useState(false)
  const prevApptSwitchKeyRef = useRef<string>('')
  const submittedLabSignaturesRef = useRef<Set<string>>(new Set())

  const [dictationLang, setDictationLang] = useState<DictationLanguage>('ar-EG')
  const diagnosisInputRef = useRef<HTMLInputElement>(null)
  const chiefComplaintInputRef = useRef<HTMLInputElement>(null)
  const instructionsInputRef = useRef<HTMLInputElement>(null)

  const [notes, setNotes] = useState('')
  const [includeVitals, setIncludeVitals] = useState(false)
  const [bpSys, setBpSys] = useState('')
  const [bpDia, setBpDia] = useState('')
  const [pulse, setPulse] = useState('')
  const [temp, setTemp] = useState('')
  const [glucose, setGlucose] = useState('')
  const [weight, setWeight] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [selectedBranchName, setSelectedBranchName] = useState('')
  const [showWhatsappMenu, setShowWhatsappMenu] = useState(false)

  // Previous Instructions Autocomplete State
  const [dosageSuggestions, setDosageSuggestions] = useState<string[]>([])
  const [durationSuggestions, setDurationSuggestions] = useState<string[]>([])
  const [instructionsSuggestions, setInstructionsSuggestions] = useState<string[]>([])

  // Patient Selection & Profile URL
  const hasPatientSelected = useMemo(() => {
    return Boolean(
      (patientName && patientName.trim()) ||
      (patientPhone && patientPhone.trim()) ||
      appointmentId
    )
  }, [patientName, patientPhone, appointmentId])

  const patientProfileUrl = useMemo(() => {
    if (!hasPatientSelected) return ''
    const cleanPhone = (patientPhone || '').trim()
    const primaryId = appointmentId || (cleanPhone ? encodeURIComponent(cleanPhone) : 'profile')
    const params = new URLSearchParams()
    if (patientName.trim()) params.set('name', patientName.trim())
    if (appointmentId) params.set('appointmentId', appointmentId)
    if (cleanPhone) params.set('phone', cleanPhone)
    const queryString = params.toString() ? `?${params.toString()}` : ''
    return `/clinic/${slug}/admin/patients/${primaryId}${queryString}`
  }, [slug, appointmentId, patientPhone, patientName, hasPatientSelected])

  // 6 Clinical Built-in Protocols for Instant 1-Click Prescription
  const BUILTIN_PROTOCOLS = useMemo(() => [
    {
      id: 'gastroenteritis',
      name: 'نزلة معوية حادة (Gastroenteritis)',
      icon: '🦠',
      isBuiltin: true,
      diagnosis: 'نزلة معوية وتقلصات معوية حادة (Acute Gastroenteritis)',
      instructions: 'الراحة التامة، تناول سوائل دافئة وشوربة خفيفة، تجنب المقليات والمأكولات الحارة ومنتجات الألبان مؤقتاً.',
      drugs: [
        { name: 'Visceralgine tab', dosage: 'قرص 3 مرات يومياً قبل الأكل', duration: 'لمدة 5 أيام', notes: 'مضاد للمغص والتقلصات' },
        { name: 'Gast-Reg 200mg tab', dosage: 'قرص قبل الأكل بنصف ساعة', duration: 'لمدة 5 أيام', notes: 'تنظيم حركة القناة الهضمية' },
        { name: 'Antinal 200mg cap', dosage: 'كبسولة كل 8 ساعات بعد الأكل', duration: 'لمدة 4 أيام', notes: 'مطهر معوي واسع المجال' },
        { name: 'Hydrasafe sachets', dosage: 'كيس على 200 مل ماء بعد كل نوبة إسهال', duration: 'عند اللزوم', notes: 'محلول معالجة الجفاف' }
      ]
    },
    {
      id: 'tonsillitis',
      name: 'التهاب الحلق واللوزتين (Pharyngotonsillitis)',
      icon: '🗣️',
      isBuiltin: true,
      diagnosis: 'التهاب بكتيري حاد باللوزتين والحلق (Acute Bacterial Tonsillitis)',
      instructions: 'شرب مشروبات دافئة بكثرة، الغرغرة بماء دافئ وملح، تجنب المشروبات المثلجة والمجهود الشاق.',
      drugs: [
        { name: 'Augmentin 1gm tab', dosage: 'قرص كل 12 ساعة بعد الأكل مباشرة', duration: 'لمدة 7 أيام متواصلة', notes: 'مضاد حيوي واسع المجال' },
        { name: 'Cataflam 50mg tab', dosage: 'قرص بعد الأكل عند اللزوم (بحد أقصى مرتين)', duration: 'لمدة 3-5 أيام', notes: 'مسكن ومضاد للالتهاب والتورم' },
        { name: 'Larypro lozenges', dosage: 'قرص استحلاب كل 4 ساعات', duration: 'لمدة 5 أيام', notes: 'مطهر ومخفف لآلام الحلق' }
      ]
    },
    {
      id: 'bronchitis_asthma',
      name: 'حساسية الصدر ونوبات الربو (Asthma / Bronchitis)',
      icon: '🫁',
      isBuiltin: true,
      diagnosis: 'التهاب الشعب الهوائية مع أزمة حساسية صدرية (Acute Bronchitis / Asthma)',
      instructions: 'الابتعاد التام عن الأتربة والدخان، تجنب الروائح النفاذة والتكييف المباشر، تناول كميات كافية من السوائل الدافئة.',
      drugs: [
        { name: 'Farcolin syrup', dosage: 'ملعقة كبيرة 3 مرات يومياً', duration: 'لمدة 7 أيام', notes: 'موسع للشعب الهوائية' },
        { name: 'Mucopect syrup', dosage: 'ملعقة كبيرة 3 مرات يومياً بعد الوجبات', duration: 'لمدة 7 أيام', notes: 'مذيب وطارد للبلغم' },
        { name: 'Aerius 5mg tab', dosage: 'قرص واحد يومياً مساءً قبل النوم', duration: 'لمدة 10 أيام', notes: 'مضاد للهيستامين والحساسية' }
      ]
    },
    {
      id: 'hypertension',
      name: 'بروتوكول ضبط ضغط الدم (Hypertension)',
      icon: '🩸',
      isBuiltin: true,
      diagnosis: 'ارتفاع ضغط الدم الشرياني الأولي (Essential Hypertension)',
      instructions: 'تقليل ملح الطعام والمخللات تماماً، قياس ضغط الدم وتسجيله يومياً صباحاً ومساءً، المشي نصف ساعة يومياً.',
      drugs: [
        { name: 'Concor 5mg tab', dosage: 'قرص واحد صباحاً يومياً بعد الإفطار', duration: 'علاج مستمر منتظم', notes: 'لضبط معدل ضربات القلب والضغط' },
        { name: 'Natrilix SR 1.5mg tab', dosage: 'قرص واحد صباحاً على الريق', duration: 'علاج مستمر منتظم', notes: 'خافض للضغط ومدر خفيف' }
      ]
    },
    {
      id: 'flu_cold',
      name: 'نزلات البرد الحادة والإنفلونزا (Acute Flu & Cold)',
      icon: '🤒',
      isBuiltin: true,
      diagnosis: 'نزلة برد فيروسية حادة واحتقان أنفي (Common Cold & Upper RTI)',
      instructions: 'الراحة بالسرير، الإكثار من فيتامين سي وعصير الليمون والبرتقال، تغطية الفم والأنف وتجنب التيارات الهوائية.',
      drugs: [
        { name: 'Panadol Extra tab', dosage: 'قرصين كل 8 ساعات بعد الأكل عند اللزوم', duration: 'لمدة 4-5 أيام', notes: 'خافض للحرارة ومسكن للصداع' },
        { name: 'Congestal tab', dosage: 'قرص 3 مرات يومياً بعد الأكل', duration: 'لمدة 5 أيام', notes: 'لعلاج احتقان الجيوب الأنفية والرشح' },
        { name: 'C-Retard 500mg cap', dosage: 'كبسولة واحدة يومياً بعد الغداء', duration: 'لمدة 10 أيام', notes: 'فيتامين C لتقوية المناعة' }
      ]
    },
    {
      id: 'gerd_gastritis',
      name: 'التهاب المعدة وارتجاع المريء (GERD & Gastritis)',
      icon: '💊',
      isBuiltin: true,
      diagnosis: 'ارتفاع حموضة المعدة وارتجاع المريء (GERD & Hyperacidity)',
      instructions: 'تجنب النوم مباشرة بعد الأكل (الانتظار ساعتين على الأقل)، الامتناع عن المسبكات والقهوة والشوكولاتة والتدخين.',
      drugs: [
        { name: 'Nexium 40mg tab', dosage: 'قرص واحد يومياً صباحاً قبل الإفطار بنصف ساعة', duration: 'لمدة أسبوعين', notes: 'مثبط مضخة البروتون لعلاج الحموضة' },
        { name: 'Gaviscon Advance syrup', dosage: 'ملعقة كبيرة بعد الوجبات الرئيسية وقبل النوم', duration: 'عند اللزوم', notes: 'حاجز ميكانيكي لمنع ارتجاع الحمض' }
      ]
    }
  ], [])

  // Filter built-in protocols based on clinic preferences
  const visibleBuiltinProtocols = useMemo(() => {
    return BUILTIN_PROTOCOLS.filter(p => !hiddenBuiltinIds.includes(p.id))
  }, [BUILTIN_PROTOCOLS, hiddenBuiltinIds])

  // Real-time Drug Allergy Conflict Detection
  const getDrugAllergyConflict = (drugName: string, allergyString: string): string | null => {
    if (!drugName || !allergyString) return null
    const alert = checkDrugSafety({ name: drugName }, { allergies: allergyString, currentDrugs: [], isRtl }).allergy
    if (!alert) return null
    return `⚠️ ${alert.message}`
  }

  const { drugs: apiDrugs, loading: apiDrugsLoading, searchDrugs, syncDrugLive } = useEgyptianDrugs()
  const [isLiveSyncing, setIsLiveSyncing] = useState(false)
    // Vital Signs State (العلامات الحيوية)
  const [vitalsBpSys, setVitalsBpSys] = useState<string>('')
  const [vitalsBpDia, setVitalsBpDia] = useState<string>('')
  const [vitalsPulse, setVitalsPulse] = useState<string>('')
  const [vitalsTemp, setVitalsTemp] = useState<string>('')
  const [vitalsGlucose, setVitalsGlucose] = useState<string>('')
  const [vitalsWeight, setVitalsWeight] = useState<string>('')
  const [isSavingVitals, setIsSavingVitals] = useState(false)

  // Save or update vital signs to active appointment
  const handleSaveVitalsOnly = async () => {
    if (!vitalsBpSys && !vitalsBpDia && !vitalsPulse && !vitalsTemp && !vitalsGlucose && !vitalsWeight) {
      toast.error((isRtl ? 'يرجى إدخال قياس واحد على الأقل من العلامات الحيوية' : 'Please enter at least one vital sign'))
      return
    }
    setIsSavingVitals(true)
    try {
      const vPayload = {
        bloodPressureSystolic: vitalsBpSys ? Number(vitalsBpSys) : null,
        bloodPressureDiastolic: vitalsBpDia ? Number(vitalsBpDia) : null,
        heartRate: vitalsPulse ? Number(vitalsPulse) : null,
        temperature: vitalsTemp ? Number(vitalsTemp) : null,
        glucoseLevel: vitalsGlucose ? Number(vitalsGlucose) : null,
        weightKg: vitalsWeight ? Number(vitalsWeight) : null,
        recordedAt: new Date().toISOString()
      }

      if (appointmentId) {
        const vitalsWrite = await settleLocalWrite(updateDoc(doc(db, 'appointments', appointmentId), {
          vitalSigns: vPayload
        }))
        if (vitalsWrite === 'pending') {
          toast.success(isRtl ? 'العلامات الحيوية اتحفظت على الجهاز وهتترفع أول ما النت يرجع' : 'Vital signs saved on this device; they will upload when the internet is back')
        } else {
        toast.success((isRtl ? 'تم حفظ وتحديث العلامات الحيوية للكشف بنجاح ✅' : 'Vital signs saved for this consultation ✅'))
        }
      } else {
        toast.success((isRtl ? 'تم تسجيل العلامات الحيوية في مسودة الروشتة الحالية ✅' : 'Vital signs added to the current prescription draft ✅'))
      }
    } catch (err: any) {
      console.error(err)
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ القياسات: ' : 'Error saving vitals: ') + err.message)
    } finally {
      setIsSavingVitals(false)
    }
  }

  const [drugs, setDrugs] = useState<any[]>([
    { id: 1, name: searchParams?.get('drug') || '', dosage: '', duration: '', notes: '' }
  ])

  const [drugSearch, setDrugSearch] = useState('')
  // Most recent earlier visit of this patient that had a prescription (for one-click repeat)
  const [lastRxCandidate, setLastRxCandidate] = useState<{ date: string; drugs: any[]; diagnosis?: string; instructions?: string } | null>(null)
  const [favoriteDrugs, setFavoriteDrugs] = useState<string[]>([])
  const [frequentDrugs, setFrequentDrugs] = useState<FrequentDrug[]>([])
  // Book the follow-up visit automatically when the prescription is saved.
  const [autoBookFollowUp, setAutoBookFollowUp] = useState(true)
  const bookedFollowUpsRef = useRef<Set<string>>(new Set())
  // Active ingredient of drugs picked from the directory, so checks also work for brands we don't list.
  const [drugIngredients, setDrugIngredients] = useState<Record<string, string>>({})
  const drugCheckText = useCallback(
    (name: string) => {
      const n = String(name || '').trim()
      const ing = drugIngredients[n.toLowerCase()]
      return ing ? `${n} | ${ing}` : n
    },
    [drugIngredients],
  )
  const drugInteractions = useMemo(
    () =>
      findDrugInteractions(drugs.map((d) => drugCheckText(String(d?.name || ''))), isRtl).map((i) => ({
        ...i,
        drugA: i.drugA.split(' | ')[0],
        drugB: i.drugB.split(' | ')[0],
      })),
    [drugs, isRtl, drugCheckText],
  )
  const [clinicId, setClinicId] = useState<string | null>(() => sharedClinicProfile?.clinic?.id || null)
  const [clinic, setClinic] = useState<any>(() => sharedClinicProfile?.clinic || null)
  const branches = usePrescriptionBranches(slug)
  const rxClinic = useMemo(() => ({
    ...clinic,
    ...prescriptionClinicDetails(clinic, branches ?? clinic?.branches, selectedBranchId || clinic?.branchId, selectedBranchName || clinic?.branchName),
  }), [clinic, branches, selectedBranchId, selectedBranchName])

  const [templateMode, setTemplateMode] = useState<'standard' | 'custom'>('standard')
  const [templateResolved, setTemplateResolved] = useState(false)
  const templateUserOverrideRef = useRef(false)
  const [pageSize, setPageSize] = useState<'a4' | 'a5'>('a4')
  const [showHeaderFooter, setShowHeaderFooter] = useState<boolean>(true)
  const [printBackground, setPrintBackground] = useState<boolean>(true)
  const [topOffset, setTopOffset] = useState<number>(25)
  const [primaryColor, setPrimaryColor] = useState('#061A38')
  const [secondaryColor, setSecondaryColor] = useState('#087CF4')

  const [isSaving, setIsSaving] = useState(false)
  const [isSharingPdf, setIsSharingPdf] = useState(false)
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false)
  const [isDownloadingImage, setIsDownloadingImage] = useState(false)
  const [rxWaStatus, setRxWaStatus] = useState<any>(null)
  const { policy: waPolicy } = useClinicWhatsAppPolicy(slug, clinic)
  const rxWaPolicy = waPolicy.features.prescription
  const [todayPatients, setTodayPatients] = useState<any[]>([])
  const [labTests, setLabTests] = useState<any[]>([])
  const [labOrderHistory, setLabOrderHistory] = useState<any[]>([])
  const [labRadSearch, setLabRadSearch] = useState('')
  const [showAddTypeMenu, setShowAddTypeMenu] = useState(false)
  const [selectedLabTestIds, setSelectedLabTestIds] = useState<string[]>([])
  const isLabEnabled = Boolean(clinic?.labEnabled === true)
  const dateStr = new Date().toISOString().split('T')[0]

  useEffect(() => {
    if (!isLabEnabled) return
    fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.tests) setLabTests(d.tests)
        if (Array.isArray(d?.orders)) setLabOrderHistory(d.orders)
      })
      .catch(() => null)
  }, [slug, isLabEnabled])

  const mostUsedLabAndRad = useMemo(() => {
    const counts = new Map<string, { item: any; count: number }>()
    for (const ord of labOrderHistory) {
      for (const t of ord?.tests || []) {
        const name = String(t?.testName || '').trim()
        if (!name) continue
        const key = name.toLowerCase()
        const isRad = ord.orderType === 'radiology'
        const prev = counts.get(key)
        if (prev) {
          prev.count += 1
        } else {
          counts.set(key, {
            count: 1,
            item: {
              testId: t.testId,
              name,
              type: isRad ? ('radiology' as const) : ('lab' as const),
              testCode: t.testCode,
              price: t.price,
              sampleType: t.sampleType,
              region: isRad ? t.sampleType || '' : '',
            },
          })
        }
      }
    }
    const ranked = Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .map((x) => x.item)

    const seen = new Set(ranked.map((x) => String(x.name).toLowerCase()))
    for (const lt of labTests) {
      if (ranked.length >= 8) break
      if (lt?.isActive === false || !lt?.name) continue
      const key = String(lt.name).trim().toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      ranked.push({
        testId: lt.id,
        name: lt.name,
        type: lt.category === 'radiology' ? ('radiology' as const) : ('lab' as const),
        testCode: lt.code,
        price: lt.price,
        sampleType: lt.sampleType,
        region: lt.category === 'radiology' ? lt.modality || '' : lt.sampleType || '',
      })
    }

    if (ranked.length === 0) {
      return [
        { name: 'صورة دم كاملة (CBC)', type: 'lab' as const, region: 'دم' },
        { name: 'وظائف كبد (LFT)', type: 'lab' as const, region: 'دم' },
        { name: 'وظائف كلى (KFT)', type: 'lab' as const, region: 'دم' },
        { name: 'تحليل بول كامل', type: 'lab' as const, region: 'بول' },
        { name: 'Chest X-Ray (PA)', type: 'radiology' as const, region: 'الصدر' },
        { name: 'Pelvi-Abdominal Ultrasound', type: 'radiology' as const, region: 'البطن والحوض' },
      ]
    }
    return ranked.slice(0, 8)
  }, [labOrderHistory, labTests])

  const searchedLabAndRad = useMemo(() => {
    const q = labRadSearch.trim().toLowerCase()
    if (!q) return []
    const clinicMatches = labTests
      .filter((lt) => lt?.isActive !== false && lt?.name)
      .filter(
        (lt) =>
          String(lt.name).toLowerCase().includes(q) ||
          (lt.code && String(lt.code).toLowerCase().includes(q)),
      )
      .map((lt) => ({
        testId: lt.id,
        name: lt.name,
        type: lt.category === 'radiology' ? ('radiology' as const) : ('lab' as const),
        testCode: lt.code,
        price: lt.price,
        sampleType: lt.sampleType,
        region: lt.category === 'radiology' ? lt.modality || '' : lt.sampleType || '',
      }))

    const seen = new Set(clinicMatches.map((m) => String(m.name).toLowerCase()))
    const masterMatches = searchMasterCatalog(q)
      .filter((m) => !seen.has(m.name.toLowerCase()))
      .map((m) => ({
        testId: m.code,
        name: m.name,
        type: m.category,
        testCode: m.code,
        price: m.price,
        sampleType: m.sampleType,
        region: m.category === 'radiology' ? m.modality || '' : m.sampleType || '',
      }))

    return [...clinicMatches, ...masterMatches].slice(0, 12)
  }, [labRadSearch, labTests])

  const sheetRef = useRef<HTMLDivElement>(null)
  const previewContainerRef = useRef<HTMLDivElement>(null)
  const [zoomMode, setZoomMode] = useState<'fit' | 'fit-page' | 'custom'>('fit')
  const [previewExpanded, setPreviewExpanded] = useState(false)
  const [rxSplit, setRxSplit] = useRxSplit()
  const rxSplitContainerRef = useRef<HTMLDivElement>(null)
  const [printSettingsOpen, setPrintSettingsOpen] = useState(false)
  // null = follow the data (open when any vital is filled); true/false = the doctor toggled it.
  const [vitalsToggled, setVitalsOpen] = useState<boolean | null>(null)
  const hasAnyVital = Boolean(vitalsBpSys || vitalsBpDia || vitalsPulse || vitalsTemp || vitalsGlucose || vitalsWeight)
  const vitalsOpen = vitalsToggled ?? hasAnyVital
  // Escape closes the full-screen preview; body scroll is locked while it is open.
  useEffect(() => {
    if (!previewExpanded) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreviewExpanded(false) }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [previewExpanded])
  const [manualScale, setManualScale] = useState(1)
  const [containerSize, setContainerSize] = useState({ width: 600, height: 780 })
  const [sheetHeight, setSheetHeight] = useState(1123)

  // Natural paper dimensions in CSS pixels (at 96 DPI: A4 is 794x1123, A5 is 560x792)
  const naturalWidth = pageSize === 'a5' ? 560 : 794
  const naturalHeight = pageSize === 'a5' ? 792 : 1123

  useEffect(() => {
    if (!previewContainerRef.current) return
    const el = previewContainerRef.current
    setContainerSize({ width: el.clientWidth || 600, height: el.clientHeight || 780 })

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.width > 0) {
            const width = entry.contentRect.width
            const height = entry.contentRect.height > 0 ? entry.contentRect.height : 780
            setContainerSize((previous) =>
              previous.width === width && previous.height === height ? previous : { width, height },
            )
          }
        }
      })
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [])

  useEffect(() => {
    if (!sheetRef.current) return
    const el = sheetRef.current
    setSheetHeight(Math.max(naturalHeight, el.scrollHeight || naturalHeight))

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => {
        if (sheetRef.current) {
          const nextHeight = Math.max(naturalHeight, sheetRef.current.scrollHeight || naturalHeight)
          setSheetHeight((previous) => previous === nextHeight ? previous : nextHeight)
        }
      })
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [naturalHeight])

  const fitWidthScale = useMemo(() => {
    const available = Math.max(200, containerSize.width - 28)
    return Math.min(1, Number((available / naturalWidth).toFixed(3)))
  }, [containerSize.width, naturalWidth])

  const fitPageScale = useMemo(() => {
    const availW = Math.max(200, containerSize.width - 28)
    const availH = Math.max(280, containerSize.height - 28)
    return Math.min(1, Number(Math.min(availW / naturalWidth, availH / naturalHeight).toFixed(3)))
  }, [containerSize.width, containerSize.height, naturalWidth, naturalHeight])

  const currentScale =
    zoomMode === 'fit' ? fitWidthScale : zoomMode === 'fit-page' ? fitPageScale : manualScale

  // The admin layout already fetched the staff-safe clinic profile. Reuse it
  // rather than fetching the same document again when opening prescriptions.
  useEffect(() => {
    const applyProfile = (data: Record<string, any>) => {
      setClinic((previous: any) => previous === data ? previous : data)
      setClinicId(String(data.id))
      if (!templateUserOverrideRef.current) {
        const hasCustomUrl = Boolean(typeof data.prescriptionTemplateUrl === 'string' && data.prescriptionTemplateUrl.trim())
        const canUseCustom = isClinicFeatureEnabled(data, 'customTemplate')
        const configuredMode = data.prescriptionTemplateMode || data.templateMode
        if (hasCustomUrl && canUseCustom && configuredMode === 'custom') {
          setTemplateMode('custom')
        } else {
          setTemplateMode('standard')
        }
      }
      setTemplateResolved(true)
      if (Array.isArray(data.hiddenProtocolIds)) setHiddenBuiltinIds(data.hiddenProtocolIds)
      if (data.primaryColor) setPrimaryColor(data.primaryColor)
      if (data.secondaryColor) setSecondaryColor(data.secondaryColor)
      if (Array.isArray(data.favorite_drugs)) setFavoriteDrugs(data.favorite_drugs)
      else if (Array.isArray(data.favoriteDrugs)) setFavoriteDrugs(data.favoriteDrugs)
    }

    if (sharedClinicProfile?.clinic?.id) {
      applyProfile(sharedClinicProfile.clinic)
      return
    }

    // Preserve standalone editor behavior outside an admin layout.
    return watchClinicProfile(slug, applyProfile, console.error)
  }, [slug, sharedClinicProfile?.clinic])

  // Load today's appointments only on clinic/date changes, not on every
  // periodic clinic-profile refresh. Avoid updating state after unmount.
  useEffect(() => {
    if (!clinicId) return
    let cancelled = false
    const todayQ = query(
      collection(db, 'appointments'),
      where('clinic_id', '==', clinicId),
      where('date', '==', dateStr),
    )
    void getDocs(todayQ).then((snapshot) => {
      if (!cancelled) setTodayPatients(snapshot.docs.map(d => ({ id: d.id, ...d.data() })))
    }).catch(console.error)
    return () => { cancelled = true }
  }, [clinicId, dateStr])

  // The clinic's 10 most-written drugs (with their usual dose) for one-tap adding.
  // Cached per clinic for the session; the latest 300 prescriptions are enough.
  useEffect(() => {
    if (!clinicId) return
    let cancelled = false
    const cacheKey = `yc_rx_frequent_${clinicId}`
    try {
      const cached = sessionStorage.getItem(cacheKey)
      if (cached) {
        const parsed = JSON.parse(cached)
        if (Array.isArray(parsed)) {
          Promise.resolve().then(() => { if (!cancelled) setFrequentDrugs(parsed) })
          return () => { cancelled = true }
        }
      }
    } catch {}
    void getDocs(query(collection(db, 'prescriptions'), where('clinic_id', '==', clinicId), limit(300)))
      .then((snap) => {
        if (cancelled) return
        const top = tallyFrequentDrugs(snap.docs.map((d) => d.data()), 10)
        setFrequentDrugs(top)
        try { sessionStorage.setItem(cacheKey, JSON.stringify(top)) } catch {}
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [clinicId])

  const [activeBranchId, setActiveBranchId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('clinic_selected_branch') || 'all'
    }
    return 'all'
  })

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const handleBranchChanged = (e: any) => {
        const bId = e.detail?.branchId || 'all'
        setActiveBranchId(bId)
      }
      window.addEventListener('clinic_branch_changed', handleBranchChanged)
      return () => window.removeEventListener('clinic_branch_changed', handleBranchChanged)
    }
  }, [])

  const filteredTodayPatients = useMemo(() => {
    if (!activeBranchId || activeBranchId === 'all') return todayPatients
    return todayPatients.filter(p => {
      const pBranch = p.branch_id || p.branchId
      const isMain = activeBranchId === 'main' || clinic?.branches?.find((b: any) => b.isMain)?.id === activeBranchId
      return pBranch ? pBranch === activeBranchId : isMain
    })
  }, [todayPatients, activeBranchId, clinic])

  // Load previous instruction suggestions for this clinic/doctor
  useEffect(() => {
    if (!clinicId) return
    let cancelled = false
    fetchPrescriptionSuggestions(clinicId, clinic?.doctorEmail)
      .then((data) => {
        if (cancelled) return
        setDosageSuggestions(data.dosages)
        setDurationSuggestions(data.durations)
        setInstructionsSuggestions(data.instructions)
      })
      .catch((err) => {
        console.warn('Could not load prescription suggestions:', err)
      })
    return () => {
      cancelled = true
    }
  }, [clinicId, clinic?.doctorEmail])

  // Stop active speech dictation if doctor leaves the prescription page
  useEffect(() => {
    return () => {
      stopGlobalVoiceDictation()
    }
  }, [])

  // Fetch custom Rx protocols for this clinic
  useEffect(() => {
    if (!clinicId) return
    const qProtocols = query(
      collection(db, 'rx_protocols'),
      where('clinic_id', '==', clinicId)
    )
    const unsub = onSnapshot(qProtocols, (snapshot) => {
      const items = snapshot.docs.map(d => ({
        id: d.id,
        isCustom: true,
        ...d.data()
      }))
      setCustomProtocols(items)
    })
    return () => unsub()
  }, [clinicId])

  // Composite isolated draft key (Clinic + Branch + Doctor + Patient + Appointment)
  const draftScope = useMemo(
    () =>
      buildPrescriptionDraftScope({
        clinicId,
        slug,
        branchId: selectedBranchId || activeBranchId || clinic?.branchId || 'main',
        doctorIdentifier: clinic?.doctorEmail || clinic?.doctorUsername || clinic?.doctorName || 'doctor',
        patientId: activeAppointment?.patientId || activeAppointment?.patient_id || patientId,
        patientPhone: patientPhone || activeAppointment?.phone,
        appointmentId: appointmentId || activeAppointment?.id,
      }),
    [clinicId, slug, selectedBranchId, activeBranchId, clinic?.branchId, clinic?.doctorEmail, clinic?.doctorUsername, clinic?.doctorName, activeAppointment?.patientId, activeAppointment?.patient_id, activeAppointment?.phone, activeAppointment?.id, patientId, patientPhone, appointmentId],
  )

  const updateDirtyFlag = (dirty: boolean) => {
    if (isFormDirtyRef.current !== dirty) {
      isFormDirtyRef.current = dirty
      onDirtyChange?.(dirty)
    }
  }

  // Sync activeAppointment from Doctor Workspace when patient switches
  useEffect(() => {
    if (!embeddedInWorkspace) return
    const nextKey = activeAppointment?.id
      ? `${activeAppointment.id}::${activeAppointment.phone || ''}`
      : 'empty'
    if (prevApptSwitchKeyRef.current === nextKey) return
    prevApptSwitchKeyRef.current = nextKey

    stopGlobalVoiceDictation()
    hydratedScopeRef.current = ''
    setIsPreviewHydrated(false)
    let cancelled = false
    Promise.resolve().then(() => {
      if (cancelled) return
      if (!activeAppointment) {
        setSavedRxId('')
        setAppointmentId('')
        setPatientId('')
        setPatientName('')
        setPatientPhone('')
        setAge('')
        setDiagnosis('')
        setChiefComplaint('')
        setMedicalHistory('')
        setFollowUpDate('')
        setRadiologyOrders([])
        setInstructions('')
        setNotes('')
        setPatientAllergies('')
        setPatientChronicDiseases('')
        setDrugs([{ id: Date.now(), name: '', dosage: '', duration: '', notes: '' }])
        setSelectedLabTestIds([])
        setDraftSyncStatus('idle')
        setIsDraftRestored(false)
        updateDirtyFlag(false)
        return
      }
      setSavedRxId(String(activeAppointment.prescription_id || ''))
      setAppointmentId(String(activeAppointment.id || ''))
      setPatientId(String(activeAppointment.patientId || activeAppointment.patient_id || ''))
      setPatientName(String(activeAppointment.patientName || ''))
      setPatientPhone(String(activeAppointment.phone || ''))
      setAge(String(activeAppointment.age || activeAppointment.dob || ''))
      setDiagnosis(String(activeAppointment.diagnosis || ''))
      setChiefComplaint(String(activeAppointment.chiefComplaint || ''))
      setMedicalHistory(String(activeAppointment.medicalHistory || ''))
      setFollowUpDate(String(activeAppointment.followUpDate || activeAppointment.nextVisitDate || ''))
      setRadiologyOrders(normalizeRadiologyOrders(activeAppointment.radiologyOrders))
      setInstructions(String(activeAppointment.instructions || ''))
      setNotes(String(activeAppointment.notes || ''))
      setPatientAllergies(
        Array.isArray(activeAppointment.allergies)
          ? activeAppointment.allergies.join('، ')
          : String(activeAppointment.allergies || ''),
      )
      setPatientChronicDiseases(
        Array.isArray(activeAppointment.chronicDiseases)
          ? activeAppointment.chronicDiseases.join('، ')
          : String(activeAppointment.chronicDiseases || ''),
      )
      setSelectedBranchId(String(activeAppointment.branch_id || activeAppointment.branchId || ''))
      setSelectedBranchName(String(activeAppointment.branchName || ''))
      if (Array.isArray(activeAppointment.drugs) && activeAppointment.drugs.length > 0) {
        setDrugs(activeAppointment.drugs.map((d: any, idx: number) => ({ id: Date.now() + idx, ...d })))
      } else {
        setDrugs([{ id: Date.now(), name: '', dosage: '', duration: '', notes: '' }])
      }
      if (activeAppointment.vitalSigns) {
        setVitalsBpSys(activeAppointment.vitalSigns.bloodPressureSystolic ? String(activeAppointment.vitalSigns.bloodPressureSystolic) : '')
        setVitalsBpDia(activeAppointment.vitalSigns.bloodPressureDiastolic ? String(activeAppointment.vitalSigns.bloodPressureDiastolic) : '')
        setVitalsPulse(activeAppointment.vitalSigns.heartRate ? String(activeAppointment.vitalSigns.heartRate) : '')
        setVitalsTemp(activeAppointment.vitalSigns.temperature ? String(activeAppointment.vitalSigns.temperature) : '')
        setVitalsGlucose(activeAppointment.vitalSigns.glucoseLevel ? String(activeAppointment.vitalSigns.glucoseLevel) : '')
        setVitalsWeight(activeAppointment.vitalSigns.weightKg ? String(activeAppointment.vitalSigns.weightKg) : '')
      } else {
        setVitalsBpSys('')
        setVitalsBpDia('')
        setVitalsPulse('')
        setVitalsTemp('')
        setVitalsGlucose('')
        setVitalsWeight('')
      }
      setSelectedLabTestIds([])
      setIsDraftRestored(false)
      setDraftSyncStatus('idle')
      updateDirtyFlag(false)
    })
    return () => {
      cancelled = true
    }
  }, [embeddedInWorkspace, activeAppointment])

  // Sync updated vitals entered in Workspace Vitals tab
  useEffect(() => {
    if (!externalVitals) return
    let cancelled = false
    Promise.resolve().then(() => {
      if (cancelled) return
      if (externalVitals.bloodPressureSystolic !== undefined) setVitalsBpSys(externalVitals.bloodPressureSystolic ? String(externalVitals.bloodPressureSystolic) : '')
      if (externalVitals.bloodPressureDiastolic !== undefined) setVitalsBpDia(externalVitals.bloodPressureDiastolic ? String(externalVitals.bloodPressureDiastolic) : '')
      if (externalVitals.heartRate !== undefined) setVitalsPulse(externalVitals.heartRate ? String(externalVitals.heartRate) : '')
      if (externalVitals.temperature !== undefined) setVitalsTemp(externalVitals.temperature ? String(externalVitals.temperature) : '')
      if (externalVitals.glucoseLevel !== undefined) setVitalsGlucose(externalVitals.glucoseLevel ? String(externalVitals.glucoseLevel) : '')
      if (externalVitals.weightKg !== undefined) setVitalsWeight(externalVitals.weightKg ? String(externalVitals.weightKg) : '')
    })
    return () => {
      cancelled = true
    }
  }, [externalVitals])

  // Clean up any legacy unencrypted browser draft & restore scoped authenticated server draft
  useEffect(() => {
    if (typeof window === 'undefined' || !clinicId) return
    try {
      localStorage.removeItem(`yalla_rx_draft_${slug}`)
    } catch {}

    const currentScopeKey = draftScope.scopeKey
    if (hydratedScopeRef.current === currentScopeKey) return

    let cancelled = false
    const params = new URLSearchParams()
    params.set('branchId', draftScope.branchPart)
    if (patientId) params.set('patientId', patientId)
    if (patientPhone) params.set('patientPhone', patientPhone)
    if (appointmentId) params.set('appointmentId', appointmentId)

    fetch(`/api/clinic/${encodeURIComponent(slug)}/prescriptions/drafts?${params.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return
        hydratedScopeRef.current = currentScopeKey
        setIsPreviewHydrated(true)
        const draft = data?.draft
        if (draft && typeof draft === 'object' && hasMeaningfulPrescriptionDraftContent(draft)) {
          if (draft.patientName && !patientName) setPatientName(String(draft.patientName))
          if (draft.patientPhone && !patientPhone) setPatientPhone(String(draft.patientPhone))
          if (draft.age && !age) setAge(String(draft.age))
          if (draft.diagnosis) setDiagnosis(String(draft.diagnosis))
          if (draft.chiefComplaint) setChiefComplaint(String(draft.chiefComplaint))
          if (draft.medicalHistory) setMedicalHistory(String(draft.medicalHistory))
          if (draft.followUpDate) setFollowUpDate(String(draft.followUpDate))
          if (draft.instructions) setInstructions(String(draft.instructions))
          if (draft.notes) setNotes(String(draft.notes))
          if (Array.isArray(draft.radiologyOrders)) setRadiologyOrders(normalizeRadiologyOrders(draft.radiologyOrders))
          if (draft.patientAllergies && !patientAllergies) setPatientAllergies(String(draft.patientAllergies))
          if (draft.patientChronicDiseases && !patientChronicDiseases) setPatientChronicDiseases(String(draft.patientChronicDiseases))
          if (Array.isArray(draft.drugs) && draft.drugs.length > 0) setDrugs(draft.drugs)
          // The active template is a visual choice: do not silently reactivate an
          // outdated uploaded letterhead when restoring clinical draft content.
          if (draft.pageSize) setPageSize(draft.pageSize)
          setIsDraftRestored(true)
          setDraftSyncStatus('saved')
          setDraftSavedAt(data?.updatedAt || null)
        }
      })
      .catch(() => { if (!cancelled) setIsPreviewHydrated(true) })

    return () => {
      cancelled = true
    }
  }, [clinicId, slug, draftScope.scopeKey, draftScope.branchPart, patientId, patientPhone, appointmentId, embeddedInWorkspace])

  // 2. Debounced authenticated backend auto-save for active scoped draft
  useEffect(() => {
    if (typeof window === 'undefined' || !clinicId) return
    const payload = {
      patientName,
      patientPhone,
      patientId,
      appointmentId,
      branchId: draftScope.branchPart,
      age,
      diagnosis,
      chiefComplaint,
      medicalHistory,
      followUpDate,
      instructions,
      notes,
      patientAllergies,
      patientChronicDiseases,
      drugs,
      radiologyOrders,
      linkedLabTestIds: selectedLabTestIds,
      templateMode,
      pageSize,
    }
    if (!hasMeaningfulPrescriptionDraftContent(payload)) return

    const saveDraftToBackend = async () => {
      setDraftSyncStatus('saving')
      try {
        // Offline, the latest draft of this visit is kept on the device (one
        // entry per draft, replaced on every auto-save) and uploaded later.
        const res = await offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/prescriptions/drafts`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            branchId: draftScope.branchPart,
            patientId,
            patientPhone,
            appointmentId,
            payload,
          }),
        }, {
          kind: 'prescription-draft',
          labelAr: `مسودة روشتة ${String(patientName || '').trim()}`,
          labelEn: `Prescription draft for ${String(patientName || '').trim()}`,
          outboxId: `rx-draft-${draftScope.docId}`,
        })
        if (isQueuedResponse(res)) {
          setDraftSyncStatus('offline')
          return
        }
        if (!res.ok) throw new Error('DRAFT_SAVE_FAILED')
        const result = await res.json().catch(() => ({}))
        setDraftSyncStatus('saved')
        setDraftSavedAt(result?.updatedAt || new Date().toISOString())
      } catch {
        setDraftSyncStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error')
      }
    }

    const timer = window.setTimeout(() => {
      updateDirtyFlag(true)
      void saveDraftToBackend()
    }, 950)

    const onOnline = () => {
      void saveDraftToBackend()
    }
    window.addEventListener('online', onOnline)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', onOnline)
    }
  }, [
    clinicId,
    slug,
    draftScope.scopeKey,
    draftScope.branchPart,
    patientId,
    patientName,
    patientPhone,
    appointmentId,
    age,
    diagnosis,
    chiefComplaint,
    medicalHistory,
    followUpDate,
    instructions,
    notes,
    patientAllergies,
    patientChronicDiseases,
    drugs,
    radiologyOrders,
    selectedLabTestIds,
    templateMode,
    pageSize,
  ])

  // Sync live clinical summary with parent Doctor Workspace if embedded
  useEffect(() => {
    onClinicalSummarySync?.({
      diagnosis,
      chiefComplaint,
      medicalHistory,
      followUpDate,
      drugsCount: drugs.filter((d) => d?.name && d.name.trim()).length,
      radiologyCount: radiologyOrders.filter((r) => r?.name && r.name.trim()).length,
      allergies: patientAllergies,
      chronicDiseases: patientChronicDiseases,
    })
  }, [diagnosis, chiefComplaint, medicalHistory, followUpDate, drugs, radiologyOrders, patientAllergies, patientChronicDiseases, onClinicalSummarySync])

  // 3. Clear draft and start fresh
  const handleClearDraft = () => {
    stopGlobalVoiceDictation()
    if (clinicId) {
      const params = new URLSearchParams()
      params.set('branchId', draftScope.branchPart)
      if (patientId) params.set('patientId', patientId)
      if (patientPhone) params.set('patientPhone', patientPhone)
      if (appointmentId) params.set('appointmentId', appointmentId)
      fetch(`/api/clinic/${encodeURIComponent(slug)}/prescriptions/drafts?${params.toString()}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      }).catch(() => null)
    }
    if (!embeddedInWorkspace) {
      setPatientName('')
      setPatientPhone('')
      setAge('')
      setPatientId('')
      setAppointmentId('')
    }
    setDiagnosis('')
    setChiefComplaint('')
    setMedicalHistory('')
    setFollowUpDate('')
    setRadiologyOrders([])
    setInstructions('')
    setNotes('')
    setPatientAllergies('')
    setPatientChronicDiseases('')
    setSavedRxId('')
    setDrugs([{ id: Date.now(), name: '', dosage: '', duration: '', notes: '' }])
    setSelectedLabTestIds([])
    setIsDraftRestored(false)
    setDraftSyncStatus('idle')
    updateDirtyFlag(false)
    toast.success((isRtl ? 'تم مسح المسودة والبدء بروشتة جديدة' : 'Draft cleared; started a new prescription'))
  }

  const handleRepeatLastRx = async () => {
    if (!lastRxCandidate) return
    const hasCurrentDrugs = drugs.some((d: any) => String(d?.name || '').trim())
    if (
      hasCurrentDrugs &&
      !(await confirmDialog({
        tone: 'warning',
        title: isRtl ? 'استبدال أدوية الروشتة الحالية؟' : 'Replace the current drugs?',
        description: isRtl
          ? 'الروشتة الحالية فيها أدوية. هتتستبدل بأدوية آخر روشتة للمريض.'
          : 'The current prescription already has drugs. They will be replaced with the last prescription.',
        confirmLabel: isRtl ? 'استبدل' : 'Replace',
      }))
    ) {
      return
    }
    const base = Date.now()
    setDrugs(
      lastRxCandidate.drugs.map((d: any, i: number) => ({
        id: base + i,
        name: String(d.name || ''),
        dosage: String(d.dosage || ''),
        duration: String(d.duration || ''),
        notes: String(d.notes || ''),
      })),
    )
    if (!diagnosis && lastRxCandidate.diagnosis) setDiagnosis(lastRxCandidate.diagnosis)
    if (!instructions && lastRxCandidate.instructions) setInstructions(lastRxCandidate.instructions)
    updateDirtyFlag(true)
    toast.success(
      isRtl
        ? `اتنسخت ${lastRxCandidate.drugs.length} أدوية من روشتة ${lastRxCandidate.date}. راجعها قبل الاعتماد.`
        : `Copied ${lastRxCandidate.drugs.length} drugs from the ${lastRxCandidate.date} prescription. Review before approving.`,
    )
  }

  // 4. Only read history from the authenticated clinic. A phone number is not
  // a globally unique patient identifier across different clinic tenants.
  useEffect(() => {
    const phone = patientPhone.trim()
    // Never offer a previous patient's prescription after switching patients.
    queueMicrotask(() => setLastRxCandidate(null))
    if (!clinicId || phone.length < 10) return
    let cancelled = false
    const lookupHistory = async () => {
      try {
        // Do not cap this safety-critical history until an authoritative,
        // consolidated patient-allergies record is available. The composite
        // clinic_id + phone index keeps this tenant-scoped query efficient.
        const qAppts = query(
          collection(db, 'appointments'),
          where('clinic_id', '==', clinicId),
          where('phone', '==', phone),
        )
        const snap = await getDocs(qAppts)
        if (cancelled) return
        // Never discard older allergy records just because a newer visit
        // contains no allergy information.
        let allergyFound = Boolean(patientAllergies)
        let chronicFound = Boolean(patientChronicDiseases)
        const currentApptId = appointmentId || activeAppointment?.id || ''
        const previousWithRx = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((a) => a.id !== currentApptId && Array.isArray(a.drugs) && a.drugs.some((x: any) => x?.name))
          .sort((a, b) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')))[0]
        setLastRxCandidate(
          previousWithRx
            ? {
                date: String(previousWithRx.date || String(previousWithRx.createdAt || '').slice(0, 10)),
                drugs: previousWithRx.drugs.filter((x: any) => x?.name),
                diagnosis: previousWithRx.diagnosis || '',
                instructions: previousWithRx.instructions || '',
              }
            : null,
        )
        for (const dDoc of snap.docs) {
          const data = dDoc.data()
          if (data.allergies && !allergyFound) {
            const allg = Array.isArray(data.allergies) ? data.allergies.join('، ') : String(data.allergies)
            allergyFound = true
            setPatientAllergies(previous => previous || allg)
            toast.warning(isRtl ? `⚠️ تم العثور على حساسية مسجلة للمريض (${allg})` : `⚠️ Recorded allergy found for this patient (${allg})`, { duration: 5000 })
          }
          if (data.chronicDiseases && !chronicFound) {
            const chr = Array.isArray(data.chronicDiseases) ? data.chronicDiseases.join('، ') : String(data.chronicDiseases)
            chronicFound = true
            setPatientChronicDiseases(previous => previous || chr)
          }
          if (allergyFound && chronicFound) break
        }
      } catch {
        if (!cancelled) {
          // Never silently suggest a complete allergy review on query failure.
          toast.error((isRtl ? 'تعذر مراجعة التاريخ المرضي السابق. يرجى مراجعة ملف المريض يدويًا.' : 'Unable to check the previous medical history. Please review the patient\'s record manually.'))
        }
      }
    }
    const debouncedLookup = window.setTimeout(() => void lookupHistory(), 900)
    return () => {
      cancelled = true
      window.clearTimeout(debouncedLookup)
    }
  }, [clinicId, patientPhone])

  // Apply Protocol helper
  const handleApplyProtocol = (protocol: any) => {
    if (protocol.diagnosis) {
      setDiagnosis(protocol.diagnosis)
    }
    if (protocol.instructions) {
      setInstructions(prev => prev ? `${prev}\n${protocol.instructions}` : protocol.instructions)
    }
    if (protocol.drugs && protocol.drugs.length > 0) {
      const formatted = protocol.drugs.map((d: any, idx: number) => ({
        id: Date.now() + idx,
        name: d.name,
        dosage: d.dosage,
        duration: d.duration,
        notes: d.notes || ''
      }))
      if (drugs.length === 1 && !drugs[0].name.trim()) {
        setDrugs(formatted)
      } else {
        setDrugs(prev => [...prev, ...formatted])
      }
    }
    toast.success(isRtl ? `تم تطبيق بروتوكول "${protocol.name}" بنجاح ⚡` : `Template "${protocol.name}" applied ⚡`)
  }

  // Open Add Template Modal (Blank)
  const handleOpenAddTemplate = () => {
    setTemplateToEdit(null)
    setTemplateDraftData(null)
    setIsTemplateModalOpen(true)
  }

  // Open Edit Template Modal
  const handleOpenEditTemplate = (tmpl: any) => {
    setTemplateToEdit({
      id: tmpl.id,
      clinic_id: clinicId || '',
      name: tmpl.name,
      category: tmpl.category || '',
      diagnosis: tmpl.diagnosis || '',
      instructions: tmpl.instructions || '',
      drugs: (tmpl.drugs || []).map((d: any, idx: number) => ({
        id: d.id || idx + 1,
        name: d.name,
        dosage: d.dosage || '',
        duration: d.duration || '',
        notes: d.notes || ''
      })),
      isBuiltin: !!tmpl.isBuiltin
    })
    setTemplateDraftData(null)
    setIsTemplateModalOpen(true)
  }

  // Save current prescription draft as a new template
  const handleOpenSaveDraftAsTemplate = () => {
    const validDraftDrugs = drugs.filter(d => d.name && d.name.trim() !== '')
    if (validDraftDrugs.length === 0 && !diagnosis.trim()) {
      return toast.error((isRtl ? 'يرجى كتابة تشخيص أو إضافة دواء في مسودة الروشتة أولاً لحفظه كقالب' : 'Add a diagnosis or a drug to the draft first to save it as a template'))
    }
    setTemplateToEdit(null)
    setTemplateDraftData({
      diagnosis,
      instructions,
      drugs: validDraftDrugs.map((d, i) => ({
        id: d.id || i + 1,
        name: d.name,
        dosage: d.dosage || '',
        duration: d.duration || '',
        notes: d.notes || ''
      }))
    })
    setIsTemplateModalOpen(true)
  }

  // Delete template (built-in or custom) with safety confirm dialog
  const handleDeleteTemplate = async (tmpl: any) => {
    const templateName = tmpl.name ? tmpl.name.split('(')[0].trim() : (isRtl ? 'القالب' : 'template')
    const confirmed = await confirmDialog({
      tone: 'danger',
      title: isRtl ? `حذف قالب «${templateName}»؟` : `Delete the template "${templateName}"?`,
      description: isRtl ? 'الروشتات اللي اتكتبت قبل كده هتفضل محفوظة.' : 'Prescriptions written before stay saved.',
      confirmLabel: isRtl ? 'احذف القالب' : 'Delete template',
    })
    if (!confirmed) return

    try {
      if (tmpl.isBuiltin) {
        // Built-in template: Hide it for this clinic in Firestore
        setHiddenBuiltinIds(prev => Array.from(new Set([...prev, tmpl.id])))
        if (clinicId) {
          const { arrayUnion } = await import('firebase/firestore')
          await updateDoc(doc(db, 'clinics', clinicId), {
            hiddenProtocolIds: arrayUnion(tmpl.id)
          })
        }
        toast.success(isRtl ? `تم حذف قالب «${templateName}» بنجاح` : `Template "${templateName}" deleted`)
      } else {
        // Custom template: delete doc from rx_protocols
        const { deleteDoc } = await import('firebase/firestore')
        await deleteDoc(doc(db, 'rx_protocols', tmpl.id))
        setCustomProtocols(prev => prev.filter(cp => cp.id !== tmpl.id))
        toast.success(isRtl ? `تم حذف قالب «${templateName}» بنجاح` : `Template "${templateName}" deleted`)
      }
    } catch (err) {
      console.error('Failed to delete template:', err)
      toast.error((isRtl ? 'حدث خطأ أثناء حذف القالب، يرجى المحاولة مرة أخرى' : 'Something went wrong while deleting the template. Please try again.'))
    }
  }

  // Pre-load appointment details if appointmentId query parameter is provided
  useEffect(() => {
    if (!appointmentId) return
    const fetchAppt = async () => {
      try {
        const apptSnap = await getDoc(doc(db, 'appointments', appointmentId))
        if (apptSnap.exists()) {
          const data = apptSnap.data()
          if (data.patientName && !patientName) setPatientName(data.patientName)
          if (data.phone && !patientPhone) setPatientPhone(data.phone)
          if ((data.age || data.dob) && !age) setAge(data.age || data.dob)
          if (data.diagnosis && !diagnosis) setDiagnosis(data.diagnosis)
          if (data.chiefComplaint && !chiefComplaint) setChiefComplaint(data.chiefComplaint)
          if (data.medicalHistory && !medicalHistory) setMedicalHistory(data.medicalHistory)
          if ((data.followUpDate || data.nextVisitDate) && !followUpDate) setFollowUpDate(data.followUpDate || data.nextVisitDate)
          if (Array.isArray(data.radiologyOrders) && data.radiologyOrders.length > 0) {
            setRadiologyOrders(normalizeRadiologyOrders(data.radiologyOrders))
          }
          if (data.instructions && !instructions) setInstructions(data.instructions)
          if (data.notes && !notes) setNotes(data.notes)
          setSelectedBranchId(data.branch_id || data.branchId || '')
          setSelectedBranchName(data.branchName || '')
          if (data.vitalSigns) {
            setIncludeVitals(true)
            if (data.vitalSigns.bloodPressureSystolic) setBpSys(String(data.vitalSigns.bloodPressureSystolic))
            if (data.vitalSigns.bloodPressureDiastolic) setBpDia(String(data.vitalSigns.bloodPressureDiastolic))
            if (data.vitalSigns.heartRate) setPulse(String(data.vitalSigns.heartRate))
            if (data.vitalSigns.temperature) setTemp(String(data.vitalSigns.temperature))
            if (data.vitalSigns.glucoseLevel) setGlucose(String(data.vitalSigns.glucoseLevel))
            if (data.vitalSigns.weightKg) setWeight(String(data.vitalSigns.weightKg))
          }
          if (data.drugs && Array.isArray(data.drugs) && data.drugs.length > 0) {
            setDrugs(data.drugs.map((d: any, idx: number) => ({ id: Date.now() + idx, ...d })))
          }
        }
      } catch (e) {
        console.error('Error prefetching appointment for prescription:', e)
      }
    }
    fetchAppt()
  }, [appointmentId])

  const isCustomTemplateEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'customTemplate'), [clinic])
  const isDrugsDbEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'drugs'), [clinic])

  useEffect(() => {
    if (!isCustomTemplateEnabled && templateMode === 'custom') {
      Promise.resolve().then(() => setTemplateMode('standard'))
    }
  }, [isCustomTemplateEnabled, templateMode])

  const addDrug = (name = '', dosage = '', duration = '', notes = '') => {
    setDrugs((prev) => {
      if (prev.length === 1 && !String(prev[0]?.name || '').trim() && name) {
        return [{ id: prev[0].id || Date.now(), name, dosage, duration, notes }]
      }
      return [...prev, { id: Date.now() + Math.floor(Math.random() * 100), name, dosage, duration, notes }]
    })
  }

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onWorkspaceAddDrug = (evt: Event) => {
      const detail = (evt as CustomEvent).detail || {}
      if (detail.slug && detail.slug !== slug) return
      if (!detail.name) return
      addDrug(
        String(detail.name || ''),
        String(detail.dosage || ''),
        String(detail.duration || ''),
        String(detail.notes || ''),
      )
    }
    const onWorkspaceSyncClinical = (evt: Event) => {
      const detail = (evt as CustomEvent).detail || {}
      if (detail.slug && detail.slug !== slug) return
      if (typeof detail.allergies === 'string') setPatientAllergies(detail.allergies)
      if (typeof detail.chronicDiseases === 'string') setPatientChronicDiseases(detail.chronicDiseases)
      if (typeof detail.chiefComplaint === 'string') setChiefComplaint(detail.chiefComplaint)
      if (typeof detail.medicalHistory === 'string') setMedicalHistory(detail.medicalHistory)
      if (typeof detail.followUpDate === 'string') setFollowUpDate(detail.followUpDate)
    }
    window.addEventListener('yalla:workspace-add-drug', onWorkspaceAddDrug)
    window.addEventListener('yalla:workspace-sync-clinical', onWorkspaceSyncClinical)
    return () => {
      window.removeEventListener('yalla:workspace-add-drug', onWorkspaceAddDrug)
      window.removeEventListener('yalla:workspace-sync-clinical', onWorkspaceSyncClinical)
    }
  }, [slug])

  const removeDrug = (id: number) => {
    if (drugs.length === 1) {
      setDrugs([{ id: Date.now(), name: '', dosage: '', duration: '', notes: '' }])
      return
    }
    setDrugs(drugs.filter(d => d.id !== id))
  }

  const updateDrug = (id: number, field: string, value: string) => {
    setDrugs(drugs.map(d => (d.id === id ? { ...d, [field]: value } : d)))
  }

  // Save Prescription via trusted server endpoint (policy + version/hash dedup + auto-send if enabled)
  const bookFollowUpVisit = async () => {
    const date = String(followUpDate || '').trim()
    const todayCairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
    if (!autoBookFollowUp || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= todayCairo) return
    const name = String(patientName || '').trim()
    const phone = String(patientPhone || '').trim()
    if (!name || !phone) return
    const key = `${phone}|${date}`
    if (bookedFollowUpsRef.current.has(key)) return
    bookedFollowUpsRef.current.add(key)
    const services: any[] = Array.isArray(clinic?.services) ? clinic.services : []
    const followService =
      services.find((sv) => /متابع|follow/i.test(String(sv?.name || ''))) ||
      services.find((sv) => /استشار|consult/i.test(String(sv?.name || ''))) ||
      null
    try {
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/in-clinic-booking`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientName: name,
          phone,
          age: age || undefined,
          gender: activeAppointment?.gender || undefined,
          branchId: String(activeAppointment?.branch_id || activeAppointment?.branchId || selectedBranchId || '') || undefined,
          serviceId: followService?.id,
          date,
          notes: isRtl ? 'متابعة (اتحجزت من الروشتة)' : 'Follow-up (booked from the prescription)',
        }),
      }, {
        kind: 'follow-up-booking',
        labelAr: `حجز متابعة ${name} يوم ${date}`,
        labelEn: `Follow-up for ${name} on ${date}`,
      })
      const data = await res.json().catch(() => ({}))
      if (isQueuedResponse(res)) {
        toast.info(isRtl ? `ميعاد المتابعة يوم ${date} اتحفظ على الجهاز وهيتحجز أول ما النت يرجع` : `Follow-up on ${date} saved on this device; it will be booked when the internet is back`)
      } else if (res.ok && data?.success) {
        const n = data?.appointment?.queue_number
        toast.success(
          isRtl
            ? `اتحجز ميعاد المتابعة يوم ${date}${n ? ` (دور #${n})` : ''}`
            : `Follow-up booked for ${date}${n ? ` (turn #${n})` : ''}`,
        )
      } else if (/بالفعل|already/i.test(String(data?.error || ''))) {
        toast.info(isRtl ? `المريض محجوز بالفعل يوم ${date}` : `Already booked on ${date}`)
      } else {
        bookedFollowUpsRef.current.delete(key)
        toast.warning(
          isRtl
            ? `الروشتة اتحفظت، بس ميعاد المتابعة ماتحجزش: ${String(data?.error || 'حاول من الاستقبال')}`
            : 'Prescription saved, but the follow-up could not be booked. Book it from reception.',
        )
      }
    } catch {
      bookedFollowUpsRef.current.delete(key)
      toast.warning(isRtl ? 'الروشتة اتحفظت، بس ميعاد المتابعة ماتحجزش (مفيش اتصال).' : 'Prescription saved, but the follow-up could not be booked (offline).')
    }
  }

  const handleSave = async () => {
    stopGlobalVoiceDictation()
    // Return null on every failure: callers treat a truthy result as "saved".
    if (!patientName.trim()) { toast.error((isRtl ? 'يرجى إدخال اسم المريض' : 'Please enter the patient name')); return null }
    if (!patientPhone.trim()) { toast.error((isRtl ? 'يرجى إدخال رقم هاتف المريض' : 'Please enter the patient\'s phone number')); return null }
    if (!clinicId) return null

    setIsSaving(true)
    try {
      const hasVitals = Boolean(
        (vitalsBpSys && vitalsBpSys.trim()) ||
        (vitalsBpDia && vitalsBpDia.trim()) ||
        (vitalsPulse && vitalsPulse.trim()) ||
        (vitalsTemp && vitalsTemp.trim()) ||
        (vitalsGlucose && vitalsGlucose.trim()) ||
        (vitalsWeight && vitalsWeight.trim())
      )
      const vitalsData = hasVitals ? {
        bloodPressureSystolic: vitalsBpSys && vitalsBpSys.trim() ? Number(vitalsBpSys.trim()) || vitalsBpSys.trim() : null,
        bloodPressureDiastolic: vitalsBpDia && vitalsBpDia.trim() ? Number(vitalsBpDia.trim()) || vitalsBpDia.trim() : null,
        heartRate: vitalsPulse && vitalsPulse.trim() ? Number(vitalsPulse.trim()) || vitalsPulse.trim() : null,
        temperature: vitalsTemp && vitalsTemp.trim() ? Number(vitalsTemp.trim()) || vitalsTemp.trim() : null,
        glucoseLevel: vitalsGlucose && vitalsGlucose.trim() ? Number(vitalsGlucose.trim()) || vitalsGlucose.trim() : null,
        weightKg: vitalsWeight && vitalsWeight.trim() ? Number(vitalsWeight.trim()) || vitalsWeight.trim() : null,
        recordedAt: new Date().toISOString()
      } : null

      // A new prescription gets its id here, so a save made offline and the
      // saves after it all land on the same prescription once uploaded.
      const rxIdForSave = savedRxId || newClientPrescriptionId()
      const saveRes = await offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/prescriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          prescriptionId: rxIdForSave,
          appointmentId: appointmentId || undefined,
          branchId: selectedBranchId || clinic?.branchId || '',
          branchName: rxClinic.branchName || '',
          patientName,
          patientPhone,
          age,
          diagnosis,
          chiefComplaint,
          medicalHistory,
          followUpDate,
          radiologyOrders: normalizeRadiologyOrders(radiologyOrders),
          instructions,
          allergies: patientAllergies || '',
          chronicDiseases: patientChronicDiseases || '',
          notes: notes.trim(),
          vitalSigns: vitalsData,
          date: dateStr,
          templateMode,
          topOffset,
          pageSize,
          showHeaderFooter,
          printBackground,
          primaryColor,
          secondaryColor,
          drugs: drugs.filter(d => d.name && d.name.trim() !== ''),
        }),
      }, {
        kind: 'prescription',
        labelAr: `روشتة ${patientName.trim()}`,
        labelEn: `Prescription for ${patientName.trim()}`,
      })
      const savedOffline = isQueuedResponse(saveRes)
      const saveData = savedOffline
        ? { prescriptionId: rxIdForSave }
        : await saveRes.json().catch(() => ({}))
      if (!savedOffline && (!saveRes.ok || !saveData.prescriptionId)) {
        toast.error(serverMessage(saveData.error, isRtl) || (isRtl ? 'حدث خطأ أثناء حفظ الروشتة' : 'Something went wrong while saving the prescription'))
        return null
      }
      const nextRxId = String(saveData.prescriptionId)
      setSavedRxId(nextRxId)
      if (saveData.whatsappStatus) {
        setRxWaStatus(saveData.whatsappStatus)
      }

      // Record Audit Log
      if (!savedOffline) try {
        const { recordAuditLog } = await import('@/lib/audit-logger')
        recordAuditLog({
          action: 'PRESCRIPTION_CREATED',
          actorName: clinic?.doctorName || 'طبيب العيادة',
          actorRole: 'doctor',
          clinicId,
          details: { prescriptionId: nextRxId, patientName, patientPhone, appointmentId }
        })
      } catch (e) {}

      // Persist used dosage, duration, and instructions to clinic suggestions bank
      try {
        const itemsToSave: Array<{ type: 'dosage' | 'duration' | 'instruction'; text: string }> = []
        for (const d of drugs) {
          if (d.dosage && typeof d.dosage === 'string' && d.dosage.trim().length >= 2) {
            itemsToSave.push({ type: 'dosage', text: d.dosage.trim() })
          }
          if (d.duration && typeof d.duration === 'string' && d.duration.trim().length >= 2) {
            itemsToSave.push({ type: 'duration', text: d.duration.trim() })
          }
        }
        if (instructions && typeof instructions === 'string' && instructions.trim().length >= 3) {
          itemsToSave.push({ type: 'instruction', text: instructions.trim() })
        }
        if (itemsToSave.length > 0 && clinicId) {
          savePrescriptionSuggestions(clinicId, itemsToSave, clinic?.doctorEmail).catch(() => {})
          setDosageSuggestions(prev => {
            const newItems = itemsToSave.filter(i => i.type === 'dosage').map(i => i.text)
            return Array.from(new Set([...newItems, ...prev]))
          })
          setDurationSuggestions(prev => {
            const newItems = itemsToSave.filter(i => i.type === 'duration').map(i => i.text)
            return Array.from(new Set([...newItems, ...prev]))
          })
          setInstructionsSuggestions(prev => {
            const newItems = itemsToSave.filter(i => i.type === 'instruction').map(i => i.text)
            return Array.from(new Set([...newItems, ...prev]))
          })
        }
      } catch (e) {
        console.warn('Error saving prescription suggestions:', e)
      }

      // Clear scoped server draft on successful save
      const deleteDraftParams = new URLSearchParams()
      deleteDraftParams.set('branchId', draftScope.branchPart)
      if (patientId) deleteDraftParams.set('patientId', patientId)
      if (patientPhone) deleteDraftParams.set('patientPhone', patientPhone)
      if (appointmentId) deleteDraftParams.set('appointmentId', appointmentId)
      offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/prescriptions/drafts?${deleteDraftParams.toString()}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      }, {
        kind: 'prescription-draft-clear',
        labelAr: `مسح مسودة روشتة ${patientName.trim()}`,
        labelEn: `Clear prescription draft for ${patientName.trim()}`,
      }).catch(() => null)
      setIsDraftRestored(false)
      setDraftSyncStatus('saved')
      setDraftSavedAt(new Date().toISOString())
      updateDirtyFlag(false)

      if (patientPhone && !savedOffline) {
        try {
          const { createClinicNotification } = await import('@/lib/notificationService')
          await createClinicNotification({
            clinicId,
            branchId: selectedBranchId || clinic?.branchId || undefined,
            recipientType: 'patient',
            recipientTarget: patientPhone,
            title: 'تم إصدار الروشتة الطبية 📄',
            body: `تم اعتماد الروشتة الطبية الخاصة بك بواسطة د. ${clinic?.doctorName || 'العيادة'}. يمكنك استعراضها وتحميلها عبر بوابتك الإلكترونية.`,
            type: 'prescription_ready',
            eventId: `rx_ready_${nextRxId}`,
            appointmentId: appointmentId || undefined
          })

          // Dispatch Real Web Push Notification to patient device
          const { triggerPatientEventPush } = await import('@/lib/patientNotificationHelper')
          triggerPatientEventPush({
            type: 'prescription_ready',
            appointmentId: appointmentId || undefined,
            clinicId,
            clinicSlug: slug,
            clinicName: clinic?.clinicName || 'العيادة',
            patientPhone,
            eventId: `push_rx_ready_${nextRxId}`,
          }).catch(() => {})
        } catch (e) {}
      }

      if (savedOffline) {
        toast.success(isRtl ? 'مفيش إنترنت: الروشتة اتحفظت على الجهاز وهتترفع للملف الطبي تلقائي أول ما النت يرجع' : 'Offline: prescription saved on this device and will upload to the record automatically')
      } else if (saveData.whatsappDispatch?.status === 'sent') {
        toast.success((isRtl ? 'تم حفظ الروشتة وإرسالها عبر واتساب بنجاح!' : 'Prescription saved and sent via WhatsApp!'))
      } else if (saveData.whatsappDispatch?.status === 'waiting_for_connection') {
        toast.info((isRtl ? 'تم حفظ الروشتة وجدولتها للإرسال التلقائي فور اتصال الواتساب.' : 'Prescription saved and queued to send automatically once WhatsApp is connected.'))
      } else {
        toast.success((isRtl ? 'تم حفظ واعتماد الروشتة في الملف الطبي بنجاح!' : 'Prescription saved and approved in the patient\'s record!'))
      }

      // Create linked Lab & Radiology Orders automatically from the prescription (Idempotent!)
      const validOrders = normalizeRadiologyOrders(radiologyOrders)
      if (isLabEnabled && validOrders.length > 0 && patientName.trim()) {
        const labItems = validOrders.filter((o) => o.type === 'lab')
        const radItems = validOrders.filter((o) => o.type !== 'lab')
        const groups: Array<{ orderType: 'lab' | 'radiology'; items: typeof validOrders }> = []
        if (labItems.length > 0) groups.push({ orderType: 'lab', items: labItems })
        if (radItems.length > 0) groups.push({ orderType: 'radiology', items: radItems })

        for (const group of groups) {
          const chosenTests = group.items.map((item) => {
            const matchedCatalog = labTests.find(
              (lt) =>
                lt.id === item.testId ||
                String(lt.name || '').trim().toLowerCase() === item.name.trim().toLowerCase(),
            )
            return {
              testId: matchedCatalog?.id || item.testId || item.id,
              testName: item.name,
              testCode: matchedCatalog?.code || item.testCode || (group.orderType === 'radiology' ? 'RAD' : 'LAB'),
              price: Number(matchedCatalog?.price ?? item.price ?? 0),
              sampleType: matchedCatalog?.sampleType || item.region || item.sampleType || (group.orderType === 'radiology' ? 'أشعة' : 'دم'),
              prepInstructions: matchedCatalog?.prepInstructions || item.instructions || '',
            }
          })
          const labIdempotencyKey = buildLabOrderIdempotencyKey({
            clinicId,
            prescriptionId: nextRxId,
            appointmentId,
            testIds: chosenTests.map((t) => `${group.orderType}:${String(t.testId)}`),
          })
          if (chosenTests.length > 0 && !submittedLabSignaturesRef.current.has(labIdempotencyKey)) {
            submittedLabSignaturesRef.current.add(labIdempotencyKey)
            offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({
                action: 'create_order',
                orderType: group.orderType,
                patientName: patientName.trim(),
                patientPhone: patientPhone.trim(),
                appointmentId: appointmentId || '',
                prescriptionId: nextRxId,
                idempotencyKey: labIdempotencyKey,
                tests: chosenTests,
                paymentStatus: 'unpaid',
                assignLabQueue: false,
              }),
            }, {
              kind: 'lab-order',
              labelAr: `${group.orderType === 'radiology' ? 'طلب أشعة' : 'طلب تحليل'} ${patientName.trim()}`,
              labelEn: `${group.orderType === 'radiology' ? 'Radiology request' : 'Lab request'} for ${patientName.trim()}`,
            })
              .then((r) =>
                isQueuedResponse(r)
                  ? null
                  : r.ok
                  ? toast.success(
                      group.orderType === 'radiology'
                        ? (isRtl ? 'تم إرسال طلب الأشعة للمعمل وربطه بسجل المريض' : 'Radiology request sent to the lab and linked to the patient record')
                        : (isRtl ? 'تم إرسال طلب التحليل للمعمل وربطه بسجل المريض' : 'Lab request sent to the lab and linked to the patient record'),
                    )
                  : null,
              )
              .catch(() => {
                submittedLabSignaturesRef.current.delete(labIdempotencyKey)
              })
          }
        }
      }
      onSavedSuccess?.({ prescriptionId: nextRxId, appointmentId: appointmentId || undefined })
      void bookFollowUpVisit()
      return nextRxId
    } catch (error) {
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ الروشتة' : 'Something went wrong while saving the prescription'))
      return null
    } finally {
      setIsSaving(false)
    }
  }

  const handleShareWhatsAppRx = async (target?: 'auto' | 'app' | 'web') => {
    if (isSharingPdf) return
    setIsSharingPdf(true)
    try {
      await openWhatsAppRecordShare({
        slug, recordId: savedRxId || appointmentId, type: 'prescription', phone: patientPhone,
        target,
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (isRtl ? 'تعذر مشاركة الروشتة' : 'Unable to share the prescription'))
    } finally {
      setIsSharingPdf(false)
    }
  }

  // Real Image Download (PNG)
  const handleDownloadImage = async () => {
    if (!sheetRef.current) return
    setIsDownloadingImage(true)
    try {
      const { downloadElementAsImage } = await import('@/lib/pdfGenerator')
      const fileName = generateCleanRxFileName(patientName, dateStr, 'png')
      await downloadElementAsImage(
        sheetRef.current,
        fileName,
        { scale: 2.5 }
      )
      toast.success(isRtl ? `تم تنزيل صورة الروشتة (${fileName}) بنجاح` : `Prescription image downloaded (${fileName})`)
    } catch (e) {
      console.error(e)
      toast.error((isRtl ? 'تعذر تنزيل صورة الروشتة' : 'Unable to download the prescription image'))
    } finally {
      setIsDownloadingImage(false)
    }
  }

  // Real PDF Download
  const handleDownloadPdf = async () => {
    if (!sheetRef.current) return
    setIsDownloadingPdf(true)
    try {
      const { downloadElementAsPdf } = await import('@/lib/pdfGenerator')
      const fileName = generateCleanRxFileName(patientName, dateStr, 'pdf')
      await downloadElementAsPdf(
        sheetRef.current,
        fileName,
        { format: pageSize, orientation: 'portrait' }
      )
      toast.success(isRtl ? `تم تنزيل ملف الروشتة PDF (${fileName}) بنجاح` : `Prescription PDF downloaded (${fileName})`)
    } catch (e) {
      console.error(e)
      toast.error((isRtl ? 'تعذر تنزيل ملف الروشتة' : 'Unable to download the prescription file'))
    } finally {
      setIsDownloadingPdf(false)
    }
  }

  // Finishing the visit from anywhere saves what is on this screen first.
  const finishSaveRef = useRef<() => Promise<boolean>>(async () => true)
  const saveBeforeFinish = async (): Promise<boolean> => {
    // Editor still showing another patient (switch in progress): nothing of this visit to save.
    if (activeAppointment?.id && appointmentId && String(activeAppointment.id) !== String(appointmentId)) return true
    const rxPayload = {
      diagnosis, chiefComplaint, medicalHistory, followUpDate, instructions, notes,
      drugs, radiologyOrders, linkedLabTestIds: selectedLabTestIds,
    }
    if (hasMeaningfulPrescriptionDraftContent(rxPayload) && (isFormDirtyRef.current || !savedRxId)) {
      // The prescription save also stores the vitals written here.
      const saved = await handleSave()
      return Boolean(saved)
    }
    const hasEditorVitals = Boolean(vitalsBpSys || vitalsBpDia || vitalsPulse || vitalsTemp || vitalsGlucose || vitalsWeight)
    if (hasEditorVitals && appointmentId) {
      const stored = (activeAppointment?.vitalSigns || {}) as Record<string, unknown>
      const same = (a: unknown, b: string) => String(a ?? '').trim() === String(b ?? '').trim()
      const unchanged =
        same(stored.bloodPressureSystolic, vitalsBpSys) && same(stored.bloodPressureDiastolic, vitalsBpDia) &&
        same(stored.heartRate, vitalsPulse) && same(stored.temperature, vitalsTemp) &&
        same(stored.glucoseLevel, vitalsGlucose) && same(stored.weightKg, vitalsWeight)
      if (!unchanged) await handleSaveVitalsOnly()
    }
    return true
  }
  // Keep the latest closure for the workspace (assigned after render).
  useEffect(() => {
    finishSaveRef.current = saveBeforeFinish
  })
  useEffect(() => {
    if (!onRegisterFinishSaver) return
    onRegisterFinishSaver(() => finishSaveRef.current())
    return () => onRegisterFinishSaver(null)
  }, [onRegisterFinishSaver])

  // Clean Isolated Print via iframe
  const handlePrint = () => {
    stopGlobalVoiceDictation()
    const html = generateA4PrescriptionHtml({
      clinicName: clinic?.clinicName || 'Yalla Clinic',
      doctorName: clinic?.doctorName || 'طبيب العيادة',
      specialty: clinic?.specialty,
      doctorTitle: clinic?.doctorTitle,
      certificationEntity: clinic?.certificationEntity,
      degreeTitle: clinic?.certificationTitle,
      branchName: rxClinic.branchName,
      clinicAddress: rxClinic.clinicAddress,
      clinicPhone: rxClinic.clinicPhone,
      logoUrl: clinic?.logoUrl,
      patientName: patientName || 'المريض',
      patientAge: age ? String(age) : undefined,
      date: dateStr,
      diagnosis,
      chiefComplaint,
      followUpDate,
      radiologyOrders: normalizeRadiologyOrders(radiologyOrders),
      instructions,
      notes,
      vitalSigns: (vitalsBpSys || vitalsBpDia || vitalsPulse || vitalsTemp || vitalsGlucose || vitalsWeight) ? {
        bloodPressureSystolic: vitalsBpSys,
        bloodPressureDiastolic: vitalsBpDia,
        heartRate: vitalsPulse,
        temperature: vitalsTemp,
        glucoseLevel: vitalsGlucose,
        weightKg: vitalsWeight
      } : null,
      drugs: drugs.filter(d => d.name && d.name.trim() !== ''),
      primaryColor,
      secondaryColor,
      pageSize,
      showHeaderFooter,
      printBackground,
      templateMode,
      topOffset,
      prescriptionTemplateUrl: clinic?.prescriptionTemplateUrl
    })
    printHtmlViaIframe(html, pageSize)
  }

  // Filtered drugs for quick search with bilingual matching (Arabic & English)
  const filteredSearchDrugs = useMemo(() => {
    if (!drugSearch.trim()) return []
    return searchDrugs(drugSearch, 10)
  }, [drugSearch, searchDrugs])

  // Allergy + interaction check on every search result, before the doctor picks one.
  const searchSafety = useMemo(() => {
    const currentDrugs = drugs.map((d) => drugCheckText(String(d?.name || ''))).filter((x) => x.trim())
    const byIndex = filteredSearchDrugs.map((d) => {
      const candidate = {
        name: d.commercial_name_en || d.name || '',
        nameAr: d.commercial_name_ar || d.nameAr || '',
        ingredient: d.activeIngredient || d.scientific_name || '',
      }
      const text = [candidate.name, candidate.nameAr, candidate.ingredient].filter(Boolean).join(' | ')
      const r = checkDrugSafety(candidate, { allergies: patientAllergies, currentDrugs, isRtl })
      return {
        text,
        allergy: r.allergy,
        interactions: r.interactions.map((i) => ({ ...i, drugA: i.drugA.split(' | ')[0], drugB: i.drugB.split(' | ')[0] })),
      }
    })
    const seen = new Set<string>()
    const alternatives: Array<{ label: string; search: string }> = []
    let flagged = 0
    for (const r of byIndex) {
      if (r.allergy?.severity !== 'major') continue
      flagged += 1
      for (const a of r.allergy.alternatives) {
        if (seen.has(a.search)) continue
        seen.add(a.search)
        alternatives.push(a)
      }
    }
    // Interactions compare against the candidate's own name, not the joined text.
    return {
      byIndex: byIndex.map((r) => ({ ...r, text: r.text.split(' | ')[0] })),
      alternatives,
      flagged,
    }
  }, [filteredSearchDrugs, drugs, drugCheckText, patientAllergies, isRtl])

  const handleSelectEgyptianDrug = (d: EgyptianDrug) => {
    const tradeEn = (d.commercial_name_en || d.name || '').trim()
    const tradeAr = (d.commercial_name_ar || d.nameAr || '').trim()
    
    // Construct rich clinical prescription name
    let displayName = tradeEn
    if (tradeEn && tradeAr && tradeEn.toLowerCase() !== tradeAr.toLowerCase()) {
      displayName = `${tradeEn} (${tradeAr})`
    } else if (!displayName) {
      displayName = tradeAr || 'مستحضر دوائي'
    }

    // Smart dosage default based on form
    let defaultDosage = language === 'en' ? '1 tablet every 12 hours' : 'قرص كل 12 ساعة بعد الأكل'
    let defaultDuration = language === 'en' ? 'for 5 days' : 'لمدة 5 أيام'
    const formLower = (d.form || d.route || '').toLowerCase()
    if (formLower.includes('syrup') || formLower.includes('شراب') || formLower.includes('suspension')) {
      defaultDosage = language === 'en' ? '1 tablespoon 3 times daily' : 'ملعقة كبيرة 3 مرات يومياً'
      defaultDuration = language === 'en' ? 'for 5 days' : 'لمدة 5 أيام'
    } else if (formLower.includes('drop') || formLower.includes('نقط')) {
      defaultDosage = language === 'en' ? '3 drops 3 times daily' : '3 نقط 3 مرات يومياً'
      defaultDuration = language === 'en' ? 'for 7 days' : 'لمدة 7 أيام'
    } else if (formLower.includes('cream') || formLower.includes('ointment') || formLower.includes('مرهم') || formLower.includes('كريم') || formLower.includes('gel')) {
      defaultDosage = language === 'en' ? 'Apply twice daily' : 'دهان موضعي مرتين يومياً'
      defaultDuration = language === 'en' ? 'for 10 days' : 'لمدة 10 أيام'
    } else if (formLower.includes('amp') || formLower.includes('vial') || formLower.includes('حقن') || formLower.includes('امبول') || formLower.includes('injection')) {
      defaultDosage = language === 'en' ? '1 ampoule IM when needed' : 'أمبول عضل عند اللزوم'
      defaultDuration = language === 'en' ? 'for 3 days' : 'لمدة 3 أيام'
    }

    const ingredient = String(d.activeIngredient || d.scientific_name || '').trim()
    if (ingredient) setDrugIngredients((prev) => ({ ...prev, [displayName.trim().toLowerCase()]: ingredient }))
    addDrug(displayName, defaultDosage, defaultDuration, '')
    setDrugSearch('')
  }

  const addRadiologyOrder = (preset?: Partial<RadiologyOrderItem>) => {
    setRadiologyOrders((prev) => [
      ...prev,
      {
        id: `rad_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: preset?.name || '',
        type: preset?.type || 'radiology',
        testId: preset?.testId,
        testCode: preset?.testCode,
        price: preset?.price,
        sampleType: preset?.sampleType,
        region: preset?.region || '',
        instructions: preset?.instructions || '',
        urgency: preset?.urgency || 'routine',
      },
    ])
  }

  const updateRadiologyOrder = (id: string, field: keyof RadiologyOrderItem, value: string) => {
    setRadiologyOrders((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    )
  }

  const removeRadiologyOrder = (id: string) => {
    setRadiologyOrders((prev) => prev.filter((item) => item.id !== id))
  }

  const patientFieldsOpen = !embeddedInWorkspace || !activeAppointment || showPatientFields

  return (
    <div
      className={
        embeddedInWorkspace
          ? focusMode
            ? 'space-y-4 w-full'
            : 'space-y-5 w-full'
          : 'p-4 md:p-8 space-y-6 max-w-7xl mx-auto'
      }
      dir={dir}
    >
      
      {/* 1. Sticky action bar: title + save state on one side, actions on the other */}
      <div className="yc-rx-bar motion-enter">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="yc-sec-icon"><FileSignature /></span>
          <div className="min-w-0">
            <h1 className={`truncate font-black text-foreground ${embeddedInWorkspace ? 'text-base' : 'text-lg sm:text-xl'}`}>
              {embeddedInWorkspace ? (isRtl ? 'الروشتة' : 'Prescription') : t('issue_rx_title', 'إصدار روشتة طبية (A4 Premium)')}
            </h1>
            <div className="flex items-center gap-1.5 text-[0.6875rem] font-bold" aria-live="polite">
              {draftSyncStatus === 'saving' && (
                <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-300"><Loader2 className="h-3 w-3 animate-spin" />{isRtl ? 'جاري الحفظ...' : 'Saving...'}</span>
              )}
              {draftSyncStatus === 'saved' && (
                <span key="saved" className="motion-fade inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-3 w-3" />{isRtl ? 'المسودة محفوظة' : 'Draft saved'}</span>
              )}
              {draftSyncStatus === 'dirty' && (
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />{isRtl ? 'تعديلات غير محفوظة' : 'Unsaved changes'}</span>
              )}
              {draftSyncStatus === 'error' && (
                <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400"><CloudOff className="h-3 w-3" />{isRtl ? 'تعذر الحفظ' : 'Save failed'}</span>
              )}
              {draftSyncStatus === 'offline' && (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300"><WifiOff className="h-3 w-3" />{isRtl ? 'مفيش نت · المسودة محفوظة على الجهاز' : 'Offline · draft saved on this device'}</span>
              )}
              {draftSyncStatus === 'idle' && (
                <span className="text-muted-foreground">{isRtl ? `${drugs.length} دواء · ${pageSize.toUpperCase()}` : `${drugs.length} medicines · ${pageSize.toUpperCase()}`}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" data-tour="rx-actions">
          {waPolicy.sectionVisible && rxWaPolicy.visible && rxWaPolicy.enabled && (
            rxWaPolicy.autoSend ? (
              <WhatsAppDeliveryBadge
                status={rxWaStatus?.status}
                lastError={rxWaStatus?.lastError}
                sentAt={rxWaStatus?.sentAt}
                deliveredAt={rxWaStatus?.deliveredAt}
              />
            ) : rxWaPolicy.allowManualSend ? (
              <WhatsAppShareButton
                onSend={(target) => handleShareWhatsAppRx(target)}
                phone={patientPhone}
                loading={isSharingPdf}
                label={isRtl ? 'واتساب' : 'WhatsApp'}
                size="default"
              />
            ) : null
          )}

          <ActionMenu
            label={isRtl ? 'تحميل' : 'Download'}
            triggerLabel={isDownloadingPdf || isDownloadingImage ? (isRtl ? 'جاري التحميل...' : 'Downloading...') : (isRtl ? 'تحميل' : 'Download')}
            triggerIcon={isDownloadingPdf || isDownloadingImage ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            triggerClassName="yc-dx-tool motion-press !h-9"
            items={[
              { key: 'pdf', label: isRtl ? 'ملف PDF' : 'PDF file', icon: <FileText className="h-4 w-4" />, onSelect: handleDownloadPdf, disabled: isDownloadingPdf },
              { key: 'img', label: isRtl ? 'صورة' : 'Image', icon: <ImageIcon className="h-4 w-4" />, onSelect: handleDownloadImage, disabled: isDownloadingImage },
            ]}
          />
          <button
            type="button"
            onClick={handlePrint}
            className="yc-dx-tool motion-press !h-9"
            title={`${t('print_size', 'طباعة')} ${pageSize.toUpperCase()}`}
          >
            <Printer />
            <span>{t('print_size', 'طباعة')}</span>
          </button>

          <span className="mx-0.5 hidden h-6 w-px bg-border sm:block" aria-hidden />

          <Button
            onClick={() => void handleSave()}
            disabled={isSaving || isTransitioningQueue}
            className={`h-9 rounded-xl px-4 text-xs font-black shadow-sm motion-press ${
              embeddedInWorkspace && hasActiveQueuePatient
                ? 'border border-[#087CF4]/30 bg-[#087CF4]/10 text-[#087CF4] hover:bg-[#087CF4]/15'
                : 'bg-[#087CF4] text-white hover:bg-[#0769D1]'
            }`}
          >
            {isSaving ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" /> : <Save className="me-1.5 h-4 w-4" />}
            {isSaving ? t('saving', (isRtl ? 'جاري الحفظ...' : 'Saving...')) : (isRtl ? 'اعتماد وحفظ' : 'Approve & save')}
          </Button>

          {embeddedInWorkspace && hasActiveQueuePatient && onSaveAndComplete && (
            <Button
              type="button"
              onClick={async () => {
                const saved = await handleSave()
                if (saved) await onSaveAndComplete()
              }}
              disabled={isSaving || isTransitioningQueue}
              className="h-9 rounded-xl bg-emerald-600 px-4 text-xs font-black text-white shadow-sm hover:bg-emerald-700 motion-press"
            >
              <CheckCircle2 className="me-1.5 h-4 w-4" />
              <span>{isRtl ? 'حفظ وإنهاء' : 'Save & finish'}</span>
            </Button>
          )}

          {embeddedInWorkspace && hasActiveQueuePatient && onSaveAndCallNext && (
            <Button
              type="button"
              onClick={async () => {
                const saved = await handleSave()
                if (saved) await onSaveAndCallNext()
              }}
              disabled={isSaving || isTransitioningQueue}
              className="h-9 rounded-xl bg-[#087CF4] px-4 text-xs font-black text-white shadow-sm hover:bg-[#0769D1] motion-press"
            >
              <ArrowLeftRight className="me-1.5 h-4 w-4" />
              <span>{isRtl ? 'حفظ ونداء التالي' : 'Save & call next'}</span>
            </Button>
          )}
        </div>
      </div>

      {/* 2. Main Two-Column Layout */}
      <div
        ref={rxSplitContainerRef}
        className="yc-rx-layout items-start"
        style={{ ['--yc-rx-main' as string]: `${rxSplit}%` } as CSSProperties}
      >
        
        {/* Form editor column (width set by the drag handle) */}
        <div className="min-w-0 space-y-5">

          {/* Patient Details Card */}
          <div className="yc-sec motion-enter p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="flex items-center gap-2.5 text-[0.9375rem] font-black text-foreground">
                <span className="yc-sec-step">1</span>
                {isRtl ? 'الكشف' : 'Consultation'}
              </h3>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Open Patient Medical Profile in New Tab */}
                {hasPatientSelected ? (
                  <a
                    href={patientProfileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-black rounded-xl bg-sky-600 hover:bg-sky-700 text-white shadow-xs hover:shadow-md transition-all cursor-pointer"
                    title={t('open_patient_profile_tooltip', 'فتح الملف الطبي الكامل للمريض في تبويب جديد (دون فقدان بيانات الروشتة الحالية)')}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{t('open_patient_profile', 'فتح ملف المريض')}</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 cursor-not-allowed opacity-80"
                    title={t('select_patient_first_tooltip', 'اختر المريض أولًا لفتح ملفه الطبي')}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{t('open_patient_profile', 'فتح ملف المريض')}</span>
                    <span className="text-[0.625rem] font-normal opacity-80">({t('select_patient_first', 'اختر المريض أولًا')})</span>
                  </button>
                )}

                {patientFieldsOpen && filteredTodayPatients.length > 0 && (
                <select
                  className="text-xs font-bold border border-border rounded-xl px-2.5 py-1.5 bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                  onChange={(e) => {
                    stopGlobalVoiceDictation()
                    const selected = filteredTodayPatients.find(p => p.id === e.target.value)
                    if (selected) {
                      setPatientName(selected.patientName || '')
                      setPatientId(String(selected.patientId || selected.patient_id || ''))
                      setSavedRxId(String(selected.prescription_id || ''))
                      setAppointmentId(selected.id)
                      setPatientPhone(selected.phone || '')
                      setAge(selected.age || selected.dob || '')
                      setDiagnosis(String(selected.diagnosis || ''))
                      setChiefComplaint(String(selected.chiefComplaint || ''))
                      setMedicalHistory(String(selected.medicalHistory || ''))
                      setFollowUpDate(String(selected.followUpDate || selected.nextVisitDate || ''))
                      setRadiologyOrders(normalizeRadiologyOrders(selected.radiologyOrders))
                      setInstructions(String(selected.instructions || ''))
                      setNotes(String(selected.notes || ''))
                      if (selected.allergies) {
                        setPatientAllergies(Array.isArray(selected.allergies) ? selected.allergies.join('، ') : String(selected.allergies))
                      }
                      if (selected.chronicDiseases) {
                        setPatientChronicDiseases(Array.isArray(selected.chronicDiseases) ? selected.chronicDiseases.join('، ') : String(selected.chronicDiseases))
                      }
                      setSelectedBranchId(selected.branch_id || selected.branchId || '')
                      setSelectedBranchName(selected.branchName || '')
                      if (selected.vitalSigns) {
                        setVitalsBpSys(selected.vitalSigns.bloodPressureSystolic ? String(selected.vitalSigns.bloodPressureSystolic) : '')
                        setVitalsBpDia(selected.vitalSigns.bloodPressureDiastolic ? String(selected.vitalSigns.bloodPressureDiastolic) : '')
                        setVitalsPulse(selected.vitalSigns.heartRate ? String(selected.vitalSigns.heartRate) : '')
                        setVitalsTemp(selected.vitalSigns.temperature ? String(selected.vitalSigns.temperature) : '')
                        setVitalsGlucose(selected.vitalSigns.glucoseLevel ? String(selected.vitalSigns.glucoseLevel) : (selected.vitalSigns.bloodGlucose ? String(selected.vitalSigns.bloodGlucose) : ''))
                        setVitalsWeight(selected.vitalSigns.weightKg ? String(selected.vitalSigns.weightKg) : (selected.vitalSigns.weight ? String(selected.vitalSigns.weight) : ''))
                      } else {
                        setVitalsBpSys('')
                        setVitalsBpDia('')
                        setVitalsPulse('')
                        setVitalsTemp('')
                        setVitalsGlucose('')
                        setVitalsWeight('')
                      }
                    }
                  }}
                >
                  <option value="">{t('select_from_today_patients', '-- اختر من كشوفات اليوم --')}</option>
                  {filteredTodayPatients.map(p => (
                    <option key={p.id} value={p.id}>
                      #{p.queue_number} - {p.patientName} {p.branchName ? `(${tDynamic(p.branchName)})` : ''}
                    </option>
                  ))}
                </select>
              )}
              </div>
            </div>

            {!patientFieldsOpen && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-secondary/50 px-3.5 py-2.5 text-xs font-bold text-foreground/80">
                <span className="flex min-w-0 items-center gap-2 truncate">
                  <bdi className="truncate font-black text-foreground">{patientName}</bdi>
                  {age && <span className="shrink-0 text-muted-foreground">{isRtl ? `${age} سنة` : `${age} yrs`}</span>}
                  {patientPhone && <span className="shrink-0 font-mono text-muted-foreground" dir="ltr">{patientPhone}</span>}
                </span>
                <button type="button" onClick={() => setShowPatientFields(true)} className="inline-flex items-center gap-1 text-primary hover:underline">
                  <Pencil className="h-3.5 w-3.5" />
                  {isRtl ? 'تعديل بيانات المريض' : 'Edit patient details'}
                </button>
              </div>
            )}
            {patientFieldsOpen && (
            <div className="grid sm:grid-cols-3 gap-3 motion-fade">
              <div className="sm:col-span-1 space-y-1">
                <Label className="text-xs font-bold text-muted-foreground">{t('patient_name', 'اسم المريض')}</Label>
                <Input
                  value={patientName}
                  onChange={e => setPatientName(e.target.value)}
                  placeholder={t('patient_name', 'اسم المريض')}
                  className="h-10 text-xs rounded-xl bg-background border-border text-foreground"
                />
              </div>

              <div className="sm:col-span-1 space-y-1">
                <Label className="text-xs font-bold text-muted-foreground">{t('phone', 'رقم الهاتف')}</Label>
                <PhoneInputWithCountry
                  value={patientPhone}
                  onChange={(fullNumber) => setPatientPhone(fullNumber)}
                  size="sm"
                />
              </div>

              <div className="sm:col-span-1 space-y-1">
                <Label className="text-xs font-bold text-muted-foreground">{t('patient_age', 'السن')}</Label>
                <Input
                  value={age}
                  onChange={e => setAge(e.target.value)}
                  placeholder={language === 'en' ? 'e.g., 32 years' : 'مثال: 32 سنة'}
                  className="h-10 text-xs rounded-xl bg-background border-border text-foreground"
                />
              </div>
            </div>
            )}

            {/* Medical flags: one line of chips, inputs only when editing */}
            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
              {patientAllergies && (
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-xs font-black text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{isRtl ? 'حساسية:' : 'Allergy:'} {patientAllergies}</span>
                </span>
              )}
              {patientChronicDiseases && (
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-xs font-black text-amber-700 dark:text-amber-300">
                  <Activity className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{isRtl ? 'مزمن:' : 'Chronic:'} {patientChronicDiseases}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowAllergiesInput(!showAllergiesInput)}
                aria-expanded={showAllergiesInput}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold text-primary hover:bg-primary/10"
              >
                <HeartPulse className="h-3.5 w-3.5 text-rose-500" />
                {showAllergiesInput
                  ? (isRtl ? 'تم' : 'Done')
                  : patientAllergies || patientChronicDiseases
                  ? (isRtl ? 'تعديل' : 'Edit')
                  : (isRtl ? '+ حساسية أو مرض مزمن' : '+ Allergy or chronic disease')}
              </button>
            </div>
              {showAllergiesInput && (
                <div className="motion-fade grid sm:grid-cols-2 gap-3 p-3 rounded-xl bg-secondary/40 border border-border">
                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      <span>{isRtl ? 'حساسية الأدوية (مثال: بنسلين، سلفا، أسبرين)' : 'Drug allergies (e.g. penicillin, sulfa, aspirin)'}</span>
                    </Label>
                    <Input
                      value={patientAllergies}
                      onChange={e => setPatientAllergies(e.target.value)}
                      placeholder={(isRtl ? 'اكتب أي حساسية دوائية هنا...' : 'Enter any drug allergies...')}
                      className="h-9 text-xs rounded-lg bg-background border-rose-500/30 text-foreground"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                      <Activity className="w-3 h-3" />
                      <span>{isRtl ? 'أمراض مزمنة (مثال: ضغط، سكر، ربو، كلى)' : 'Chronic diseases (e.g. hypertension, diabetes, asthma, kidney)'}</span>
                    </Label>
                    <Input
                      value={patientChronicDiseases}
                      onChange={e => setPatientChronicDiseases(e.target.value)}
                      placeholder={(isRtl ? 'اكتب الأمراض المزمنة إن وجدت...' : 'Enter chronic diseases, if any...')}
                      className="h-9 text-xs rounded-lg bg-background border-border text-foreground"
                    />
                  </div>
                </div>
              )}

            {/* Chief Complaint (الشكوى الرئيسية) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-muted-foreground">
                  {language === 'en' ? 'Chief Complaint' : 'الشكوى الرئيسية'}
                </Label>
                <VoiceDictationButton
                  fieldId="chief-complaint"
                  fieldLabel={language === 'en' ? 'Chief Complaint' : 'الشكوى الرئيسية'}
                  value={chiefComplaint}
                  onChange={setChiefComplaint}
                  inputRef={chiefComplaintInputRef}
                  language={dictationLang}
                  onLanguageChange={setDictationLang}
                  size="sm"
                />
              </div>
              <Input
                ref={chiefComplaintInputRef}
                value={chiefComplaint}
                onChange={e => setChiefComplaint(e.target.value)}
                placeholder={language === 'en' ? 'Main symptoms reported by patient...' : 'أعراض المريض الأساسية وسبب الزيارة...'}
                className="h-10 text-xs rounded-xl bg-background border-border text-foreground"
              />
            </div>

            {/* Medical History (التاريخ المرضي) */}
            <div className="space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">
                {language === 'en' ? 'Medical History' : 'التاريخ المرضي'}
              </Label>
              <textarea
                value={medicalHistory}
                onChange={e => setMedicalHistory(e.target.value)}
                placeholder={language === 'en' ? 'Previous surgeries, hospitalizations, chronic family history...' : 'عمليات سابقة، تاريخ مرضي عائلي، أمراض أو أدوية مستمرة...'}
                className="w-full min-h-[58px] p-2.5 text-xs rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 resize-y"
                rows={2}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-muted-foreground">{t('clinical_diagnosis', 'التشخيص الطبي')}</Label>
                <VoiceDictationButton
                  fieldId="diagnosis"
                  fieldLabel={t('clinical_diagnosis', 'التشخيص الطبي')}
                  value={diagnosis}
                  onChange={setDiagnosis}
                  inputRef={diagnosisInputRef}
                  language={dictationLang}
                  onLanguageChange={setDictationLang}
                  size="sm"
                />
              </div>
              <Input
                ref={diagnosisInputRef}
                value={diagnosis}
                onChange={e => setDiagnosis(e.target.value)}
                placeholder={t('diagnosis_placeholder', 'التشخيص الإكلينيكي للحالة')}
                className="h-10 text-xs rounded-xl bg-background border-border text-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-muted-foreground">{t('doctor_instructions', 'تعليمات وإرشادات الطبيب للمريض')}</Label>
                <VoiceDictationButton
                  fieldId="instructions"
                  fieldLabel={t('doctor_instructions', 'تعليمات وإرشادات الطبيب للمريض')}
                  value={instructions}
                  onChange={setInstructions}
                  inputRef={instructionsInputRef}
                  language={dictationLang}
                  onLanguageChange={setDictationLang}
                  size="sm"
                />
              </div>
              <InstructionAutocompleteInput
                inputRef={instructionsInputRef}
                value={instructions}
                onChange={setInstructions}
                suggestions={instructionsSuggestions}
                placeholder={t('doctor_instructions_placeholder', 'مثال: شرب سوائل دافئة، الراحة التامة، العودة للاستشارة بعد أسبوع')}
                typeLabel={t('doctor_instructions', 'التعليمات والإرشادات')}
                className="h-10 text-xs rounded-xl bg-background border-border text-foreground"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">{t('clinical_notes', 'خانة الملاحظات الطبية / ملاحظات إضافية')}</Label>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder={t('clinical_notes_placeholder', 'ملاحظات الطبيب، المتابعة السريرية، التاريخ المرضي، أو أي ملاحظات تخص المريض...')}
                className="w-full min-h-[72px] p-3 text-xs rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 resize-y"
                rows={2}
              />
            </div>

            {/* Next Follow-up Date (موعد المتابعة القادم) */}
            <div className="pt-2 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-600 shrink-0" />
                <div>
                  <Label className="text-xs font-bold text-foreground block">
                    {language === 'en' ? 'Follow-up Date' : 'موعد المتابعة القادم'}
                  </Label>
                  <p className="text-[0.65625rem] text-muted-foreground">
                    {language === 'en' ? 'Optional return visit date shown on prescription' : 'اختياري — يظهر على الروشتة وملف المريض'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { label: (isRtl ? '+7 أيام' : '+7 days'), days: 7 },
                  { label: (isRtl ? '+14 يوم' : '+14 days'), days: 14 },
                  { label: (isRtl ? '+شهر' : '+1 month'), days: 30 },
                ].map((opt) => (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => {
                      const d = new Date()
                      d.setDate(d.getDate() + opt.days)
                      setFollowUpDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d))
                    }}
                    className="px-2 py-1 text-[0.65625rem] font-bold rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
                <Input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="h-8 w-auto text-xs rounded-lg bg-background border-border"
                />
                {followUpDate && (
                  <button
                    type="button"
                    onClick={() => setFollowUpDate('')}
                    className="p-1 text-muted-foreground hover:text-rose-500 cursor-pointer"
                    title={(isRtl ? 'مسح موعد المتابعة' : 'Clear follow-up date')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            {followUpDate && (
              <label className="motion-fade flex cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={autoBookFollowUp}
                  onChange={(e) => setAutoBookFollowUp(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <span>
                  <span className="block font-black text-foreground">
                    {isRtl ? `احجز للمريض ميعاد متابعة يوم ${followUpDate} لما أحفظ` : `Book the follow-up on ${followUpDate} when I save`}
                  </span>
                  <span className="block font-semibold text-muted-foreground">
                    {isRtl
                      ? 'بيتحجز في طابور اليوم ده، ويوصله تذكير واتساب قبلها بيوم لو تذكير المتابعة مفعّل في إعدادات الواتساب.'
                      : "It's added to that day's queue; a WhatsApp reminder goes out the day before if follow-up reminders are on."}
                  </span>
                </span>
              </label>
            )}
          </div>

          {/* Allergy reminder: one calm line right above the medicines */}
          {patientAllergies && (
            <div className="motion-fade flex items-center gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-rose-800 dark:text-rose-200" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <p className="min-w-0 flex-1 text-xs font-bold leading-relaxed">
                {isRtl ? 'المريض عنده حساسية من:' : 'Patient is allergic to:'} <span className="font-black">{patientAllergies}</span>
                <span className="ms-1.5 font-semibold opacity-80">{isRtl ? '— هننبهك لو دوا اتعارض معاها' : '— you will be warned if a drug conflicts'}</span>
              </p>
              <button type="button" onClick={() => setShowAllergiesInput(true)} className="shrink-0 rounded-lg px-2 py-1 text-xs font-black hover:bg-rose-500/15">
                {isRtl ? 'تعديل' : 'Edit'}
              </button>
            </div>
          )}

          {/* Medicines Prescription Section */}
          <div className={`yc-sec motion-enter p-5 space-y-4 ${drugSearch.trim() ? "relative z-30" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2.5 text-[0.9375rem] font-black text-foreground">
                <span className="yc-sec-step">2</span>
                {isRtl ? 'الأدوية' : 'Medicines'}
                {drugs.length > 0 && <span className="yc-dx-tab-count">{drugs.length}</span>}
              </h3>
              <div className="flex items-center gap-2">
                {/* Global Prescription Dictation Language Pill */}
                <div
                  className="flex items-center gap-1 bg-secondary/80 px-2 py-1 rounded-xl border border-border text-[0.6875rem]"
                  title={(isRtl ? 'تغيير لغة الإملاء الصوتي لكافة الحقول (عربي / إنجليزي)' : 'Change voice dictation language for all fields (Arabic / English)')}
                >
                  <span className="text-muted-foreground font-medium">{isRtl ? 'الإملاء:' : 'Dictation:'}</span>
                  <button
                    type="button"
                    onClick={() => setDictationLang('ar-EG')}
                    className={`px-1.5 py-0.5 rounded-md font-bold transition-colors cursor-pointer ${
                      dictationLang === 'ar-EG'
                        ? 'bg-primary text-primary-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {isRtl ? 'عربي' : 'Arabic'}
                  </button>
                  <span className="text-border">|</span>
                  <button
                    type="button"
                    onClick={() => setDictationLang('en-US')}
                    className={`px-1.5 py-0.5 rounded-md font-bold transition-colors cursor-pointer ${
                      dictationLang === 'en-US'
                        ? 'bg-primary text-primary-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    EN
                  </button>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => addDrug()}
                  className="h-8 text-xs font-bold border-primary text-primary hover:bg-primary/10 rounded-lg gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('add_new_drug', 'إضافة دواء جديد')}
                </Button>
              </div>
            </div>

            {/* One tap: repeat the last visit's prescription */}
            {lastRxCandidate && !drugs.some((d) => String(d?.name || '').trim()) && (
              <button
                type="button"
                onClick={handleRepeatLastRx}
                className="motion-press flex w-full items-center justify-between gap-3 rounded-2xl border border-dashed border-[#087CF4]/40 bg-[#087CF4]/5 px-4 py-3 text-start hover:bg-[#087CF4]/10"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <RotateCcw className="h-4 w-4 shrink-0 text-[#087CF4]" />
                  <span className="min-w-0">
                    <span className="block text-sm font-black text-foreground">{isRtl ? 'كرر روشتة الزيارة اللي فاتت' : 'Repeat last visit\'s prescription'}</span>
                    <span className="block truncate text-[0.6875rem] font-semibold text-muted-foreground" dir="auto">
                      {lastRxCandidate.date} · {lastRxCandidate.drugs.map((d: any) => d?.name).filter(Boolean).slice(0, 3).join(' · ')}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 rounded-lg bg-[#087CF4] px-3 py-1.5 text-xs font-black text-white">{isRtl ? 'كرر' : 'Repeat'}</span>
              </button>
            )}

            {/* One tap: the clinic's most-written drugs with their usual dose */}
            {frequentDrugs.length > 0 && (
              <div className="space-y-1.5">
                <span className="flex items-center gap-1.5 text-[0.6875rem] font-black text-muted-foreground">
                  <Zap className="h-3.5 w-3.5 text-[#087CF4]" />
                  {isRtl ? 'أكتر أدوية بتكتبها' : 'Your most-written drugs'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {frequentDrugs.map((fd) => {
                    const already = drugs.some((d) => String(d?.name || '').trim().toLowerCase() === fd.name.toLowerCase())
                    const chipAllergy = patientAllergies.trim()
                      ? checkDrugSafety({ name: fd.name }, { allergies: patientAllergies, currentDrugs: [], isRtl }).allergy
                      : null
                    return (
                      <button
                        key={fd.name}
                        type="button"
                        disabled={already}
                        onClick={() => addDrug(fd.name, fd.dosage, fd.duration)}
                        className={`motion-press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[0.6875rem] font-bold text-foreground disabled:opacity-40 ${
                          chipAllergy?.severity === 'major'
                            ? 'border-rose-400 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/30 dark:text-rose-300'
                            : 'border-[#087CF4]/20 bg-[#087CF4]/5 hover:border-[#087CF4]/45 hover:bg-[#087CF4]/10'
                        }`}
                        title={chipAllergy?.message || [fd.dosage, fd.duration].filter(Boolean).join(' · ') || fd.name}
                        dir="auto"
                      >
                        {already ? <Check className="h-3 w-3 text-emerald-600" /> : chipAllergy ? <AlertTriangle className="h-3 w-3 text-rose-600" /> : <Plus className="h-3 w-3 text-[#087CF4]" />}
                        <span className="max-w-[160px] truncate">{fd.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Doctor's Starred Favorite Drugs from Drug Directory */}
            {isDrugsDbEnabled ? (
              <>
                {favoriteDrugs.length > 0 && (<div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[0.6875rem] font-bold text-foreground flex items-center gap-1.5">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      {t('favorite_drugs', 'الأدوية المفضلة (دليل الأدوية):')}
                      {favoriteDrugs.length > 0 && (
                        <span className="text-[0.625rem] bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.2 rounded-md font-bold">
                          {favoriteDrugs.length}
                        </span>
                      )}
                    </span>
                    <Link
                      href={`/clinic/${slug}/admin/drugs`}
                      className="text-[0.6875rem] text-primary hover:underline font-bold flex items-center gap-1"
                      title={language === 'en' ? 'Manage favorite drugs in Directory' : 'إدارة وتحديد الأدوية المفضلة من دليل الأدوية'}
                    >
                      <span>{language === 'en' ? 'Drug Directory' : 'دليل الأدوية'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  </div>

                  {favoriteDrugs.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {favoriteDrugs.map((fav, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => addDrug(fav, language === 'en' ? '1 tablet q12h' : 'قرص كل 12 ساعة', language === 'en' ? 'for 5 days' : 'لمدة 5 أيام')}
                          className="px-2.5 py-1 text-[0.6875rem] font-bold bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/20 hover:border-amber-500/40 rounded-lg transition-colors cursor-pointer flex items-center gap-1 active:scale-95"
                          title={language === 'en' ? `Add ${fav} to prescription` : `إضافة ${fav} إلى الروشتة`}
                        >
                          <Plus className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                          <span>{fav}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>)}

                {/* Drug Search Input with Voice & Autocomplete */}
                <div className="relative" data-tour="rx-drug">
                  <div className="flex items-center gap-2">
                  <div className="relative flex flex-1 items-center">
                    <Search className="w-4 h-4 absolute end-3 top-3 text-muted-foreground pointer-events-none" />
                    <Input
                      id="rx-drug-search"
                      value={drugSearch}
                      onChange={e => setDrugSearch(e.target.value)}
                      placeholder={t('search_egyptian_drugs', 'ابحث باسم الدواء (عربي أو إنجليزي)...')}
                      className="h-10 pe-16 text-xs rounded-xl bg-background border-border text-foreground"
                    />
                    <div className="absolute end-8 flex items-center">
                      <VoiceDictationButton
                        fieldId="drug-search"
                        fieldLabel={isRtl ? 'البحث في الأدوية' : 'Drug search'}
                        value={drugSearch}
                        onChange={setDrugSearch}
                        language={dictationLang}
                        onLanguageChange={setDictationLang}
                        size="sm"
                        showLanguagePill={false}
                        showStatusBadge={false}
                      />
                    </div>
                  </div>
                  <HelpTip helpKey="help.prescription.drug" fieldId="rx-drug-search" />
                  </div>

                  {/* Bilingual Autocomplete Dropdown */}
                  {drugSearch.trim().length > 0 && (
                    <div className="absolute top-full start-0 w-full mt-1 bg-card border border-border shadow-2xl rounded-2xl z-50 overflow-hidden divide-y divide-border">
                      {filteredSearchDrugs.length > 0 ? (
                        <>
                          <div className="p-2 bg-secondary/50 text-[0.6875rem] font-bold text-muted-foreground flex items-center justify-between">
                            <span className="flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-primary" />
                              {language === 'en' ? 'Egyptian Drug Database Matches' : 'الأدوية المطابقة (دليل دواء مصر)'}
                            </span>
                            <span className="text-[0.625rem] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-black">
                              {filteredSearchDrugs.length} {language === 'en' ? 'results' : 'نتائج'}
                            </span>
                          </div>
                          {searchSafety.alternatives.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 bg-rose-50 px-2.5 py-2 text-[0.6875rem] dark:bg-rose-950/30" role="status">
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                              <span className="font-black text-rose-700 dark:text-rose-300">
                                {isRtl ? `${searchSafety.flagged} من النتايج فيها حساسية للمريض. بدائل ممكن تفكر فيها:` : `${searchSafety.flagged} results conflict with the patient's allergy. Options to consider:`}
                              </span>
                              {searchSafety.alternatives.map((a) => (
                                <button
                                  key={a.search}
                                  type="button"
                                  onClick={() => setDrugSearch(a.search)}
                                  className="motion-press rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-bold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                                  dir="auto"
                                >
                                  {a.label}
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="max-h-64 overflow-y-auto divide-y divide-border">
                            {filteredSearchDrugs.map((d, idx) => {
                              const tradeAr = d.commercial_name_ar || d.nameAr || ''
                              const tradeEn = d.commercial_name_en || d.name || ''
                              const priceVal = d.price_egp || d.price || 0
                              const safety = searchSafety.byIndex[idx]
                              const allergyAlert = safety?.allergy
                              const firstInteraction = safety?.interactions?.[0]
                              const otherDrug = firstInteraction
                                ? String(firstInteraction.drugA === safety.text ? firstInteraction.drugB : firstInteraction.drugA)
                                : ''
                              return (
                                <button
                                  key={d.id || idx}
                                  type="button"
                                  onClick={() => handleSelectEgyptianDrug(d)}
                                  className={`w-full text-start p-2.5 transition-colors cursor-pointer flex items-center justify-between gap-3 group ${
                                    allergyAlert?.severity === 'major'
                                      ? 'bg-rose-50/70 hover:bg-rose-100/70 border-s-4 border-rose-500 dark:bg-rose-950/20'
                                      : allergyAlert || firstInteraction
                                        ? 'bg-amber-50/60 hover:bg-amber-100/60 border-s-4 border-amber-500 dark:bg-amber-950/20'
                                        : 'hover:bg-primary/5'
                                  }`}
                                  title={allergyAlert?.message || firstInteraction?.message || undefined}
                                >
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-black text-xs text-foreground group-hover:text-primary transition-colors">
                                        {tradeAr || tradeEn}
                                      </span>
                                      {tradeAr && tradeEn && (
                                        <span className="text-[0.6875rem] font-mono text-muted-foreground">
                                          ({tradeEn})
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 mt-0.5 text-[0.625rem] text-muted-foreground flex-wrap">
                                      {d.form && (
                                        <span className="bg-secondary px-1.5 py-0.5 rounded text-[0.625rem] font-semibold text-foreground/80">
                                          {tDynamic(d.form)}
                                        </span>
                                      )}
                                      {(d.activeIngredient || d.scientific_name) && (
                                        <span className="truncate max-w-[170px] font-mono">
                                          {d.activeIngredient || d.scientific_name}
                                        </span>
                                      )}
                                      {(d.company || d.manufacturer) && (
                                        <span className="truncate max-w-[110px]">
                                          • {drugCompanyLabel(d.company || d.manufacturer, isRtl)}
                                        </span>
                                      )}
                                    </div>
                                    {(allergyAlert || firstInteraction) && (
                                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.625rem] font-black">
                                        {allergyAlert && (
                                          <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ${allergyAlert.severity === 'major' ? 'bg-rose-600 text-white' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                                            <AlertTriangle className="h-3 w-3" />
                                            {allergyAlert.message}
                                          </span>
                                        )}
                                        {firstInteraction && (
                                          <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ${firstInteraction.severity === 'major' ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`} dir="auto">
                                            <AlertTriangle className="h-3 w-3" />
                                            {isRtl ? `تداخل مع ${otherDrug}: ` : `Interacts with ${otherDrug}: `}{firstInteraction.message}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  <div className="shrink-0 flex flex-col items-end gap-1">
                                    {priceVal > 0 ? (
                                      <span className="px-2 py-0.5 rounded-lg text-[0.6875rem] font-black bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                        {priceVal} {language === 'en' ? 'EGP' : 'ج.م'}
                                      </span>
                                    ) : (
                                      <span className="text-[0.625rem] text-muted-foreground">
                                        {language === 'en' ? 'Official' : 'تسعيرة معتمدة'}
                                      </span>
                                    )}
                                    <span className="text-[0.5625rem] font-bold text-primary opacity-0 group-hover:opacity-100 transition-opacity">
                                      + {language === 'en' ? 'Add' : 'إضافة للروشتة'}
                                    </span>
                                  </div>
                                </button>
                              )
                            })}
                          </div>

                          {/* National Directory Direct Live Query Option */}
                          <div className="p-2 bg-secondary/30 flex items-center justify-between gap-2 border-t border-border">
                            <span className="text-[0.625rem] text-muted-foreground flex items-center gap-1">
                              <Globe className="w-3 h-3 text-primary shrink-0" />
                              <span>{language === 'en' ? 'Official Drug Directory Search (27,600+ drugs)' : 'بحث مباشر في دليل الأدوية المصرية (27,600+ دواء)'}</span>
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isLiveSyncing}
                              onClick={async (e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                setIsLiveSyncing(true)
                                try {
                                  await syncDrugLive(drugSearch)
                                  toast.success(language === 'en' ? 'Catalog updated with official market prices' : 'تم تحديث البيانات بالأسعار الرسمية المعتمدة')
                                } finally {
                                  setIsLiveSyncing(false)
                                }
                              }}
                              className="h-6 text-[0.625rem] font-black px-2 bg-primary/10 hover:bg-primary text-primary hover:text-white border-primary/20 rounded-lg cursor-pointer"
                            >
                              {isLiveSyncing ? (
                                <>
                                  <Loader2 className="w-2.5 h-2.5 animate-spin me-1" />
                                  <span>{language === 'en' ? 'Syncing...' : 'جاري الفحص...'}</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-2.5 h-2.5 me-1" />
                                  <span>{language === 'en' ? 'Sync live' : 'فحص ومطابقة'}</span>
                                </>
                              )}
                            </Button>
                          </div>
                        </>
                      ) : (
                        <div className="p-4 text-center space-y-2.5">
                          <p className="text-xs text-muted-foreground font-semibold">
                            {language === 'en'
                              ? `No local matches found for "${drugSearch}"`
                              : `لم يتم العثور على دواء محلي مطابق لـ «${drugSearch}»`}
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isLiveSyncing}
                            onClick={async () => {
                              setIsLiveSyncing(true)
                              try {
                                const found = await syncDrugLive(drugSearch)
                                if (found && found.length > 0) {
                                  toast.success(language === 'en' ? `Found ${found.length} medications` : `تم العثور على ${found.length} مستحضر دوائي`)
                                } else {
                                  toast.info(language === 'en' ? 'No medications found for this search' : 'لم يتم العثور على أدوية مطابقة بهذا الاسم')
                                }
                              } finally {
                                setIsLiveSyncing(false)
                              }
                            }}
                            className="h-8 text-xs font-black yalla-gradient-btn text-white rounded-xl shadow-md cursor-pointer mx-auto"
                          >
                            {isLiveSyncing ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin me-1.5" />
                                <span>{language === 'en' ? 'Searching national directory...' : 'جارٍ البحث في دليل الأدوية المعتمدة (27,600+)...'}</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5 me-1.5" />
                                <span>{language === 'en' ? `Search national directory for "${drugSearch}"` : `بحث مباشر في سجل الأدوية عن «${drugSearch}»`}</span>
                              </>
                            )}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-800 dark:text-amber-400 flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{language === 'en' ? 'Egyptian Drug Database is not activated on your current subscription plan. You can type medication names and dosages manually below.' : 'دليل وقاعدة الأدوية المصرية غير مفعلة في باقة اشتراكك الحالية. يمكنك كتابة أسماء الأدوية والجرعات يدوياً بالأسفل.'}</span>
              </div>
            )}

            {/* Live interaction check between the drugs on this prescription */}
            {drugInteractions.length > 0 && (
              <div className="motion-fade space-y-1.5" role="alert" aria-live="polite">
                {drugInteractions.map((it) => (
                  <div
                    key={it.key}
                    className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs ${
                      it.severity === 'major'
                        ? 'border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                        : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-black">
                        <span className="me-1.5 rounded-md bg-current/10 px-1.5 py-0.5 text-[0.625rem]">
                          {it.severity === 'major' ? (isRtl ? 'تداخل خطير' : 'Major') : isRtl ? 'تداخل متوسط' : 'Moderate'}
                        </span>
                        <bdi>{it.drugA}</bdi> + <bdi>{it.drugB}</bdi>
                      </p>
                      <p className="mt-0.5 font-semibold">{it.message}</p>
                    </div>
                  </div>
                ))}
                <p className="text-[0.625rem] font-semibold text-muted-foreground">
                  {isRtl ? 'تنبيه مساعد لأشهر التداخلات بس — مش بديل عن مراجعتك.' : 'Assistant check for common interactions only — not a substitute for your review.'}
                </p>
              </div>
            )}

            {/* Drugs List Rows */}
            <div className="space-y-3 pt-2">
              {drugs.map((drug, index) => {
                const conflictWarning = getDrugAllergyConflict(drugCheckText(drug.name), patientAllergies)
                return (
                  <div
                    key={drug.id}
                    className={`p-3.5 rounded-xl border transition-all space-y-2.5 ${
                      conflictWarning
                        ? 'border-rose-500/70 bg-rose-500/10 shadow-[0_0_18px_rgba(239,68,68,0.25)]'
                        : 'border-border bg-secondary/30'
                    }`}
                  >
                    {conflictWarning && (
                      <div className="flex items-center gap-2 p-2.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs font-bold animate-pulse">
                        <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                        <span>{conflictWarning}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-muted-foreground">{t('drug_num', 'دواء')} #{index + 1}</span>
                        <VoiceDictationButton
                          fieldId={`drug-row-${drug.id}`}
                          fieldLabel={isRtl ? `الدواء #${index + 1}` : `Drug #${index + 1}`}
                          value={drug.name}
                          onChange={val => updateDrug(drug.id, 'name', val)}
                          language={dictationLang}
                          onLanguageChange={setDictationLang}
                          size="sm"
                          showLanguagePill={true}
                          showStatusBadge={true}
                        />
                      </div>
                      <button
                        onClick={() => removeDrug(drug.id)}
                        className="text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer"
                        title={t('delete', 'حذف')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                  <div className="grid sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <div className="relative flex items-center">
                        <Input
                          value={drug.name}
                          onChange={e => updateDrug(drug.id, 'name', e.target.value)}
                          placeholder={t('trade_drug_name', 'اسم الدواء التجاري')}
                          className="h-9 pe-8 text-xs rounded-lg bg-background border-border text-foreground"
                        />
                        <div className="absolute end-1 flex items-center">
                          <VoiceDictationButton
                            fieldId={`drug-name-${drug.id}`}
                            fieldLabel={`${t('trade_drug_name', 'اسم الدواء')} #${index + 1}`}
                            value={drug.name}
                            onChange={val => updateDrug(drug.id, 'name', val)}
                            language={dictationLang}
                            onLanguageChange={setDictationLang}
                            size="sm"
                            showLanguagePill={false}
                            showStatusBadge={false}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="sm:col-span-4">
                      <InstructionAutocompleteInput
                        id={`drug-dosage-input-${drug.id}`}
                        value={drug.dosage}
                        onChange={val => updateDrug(drug.id, 'dosage', val)}
                        suggestions={dosageSuggestions}
                        placeholder={t('dosage_label', 'الجرعة (مثال: قرص كل 12 ساعة)')}
                        typeLabel={t('dosage_label', 'الجرعة')}
                        className="pe-8"
                        rightElement={
                          <VoiceDictationButton
                            fieldId={`drug-dosage-${drug.id}`}
                            fieldLabel={`${t('dosage_label', 'الجرعة')} #${index + 1}`}
                            value={drug.dosage}
                            onChange={val => updateDrug(drug.id, 'dosage', val)}
                            language={dictationLang}
                            onLanguageChange={setDictationLang}
                            size="sm"
                            showLanguagePill={false}
                            showStatusBadge={false}
                          />
                        }
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <InstructionAutocompleteInput
                        id={`drug-duration-input-${drug.id}`}
                        value={drug.duration}
                        onChange={val => updateDrug(drug.id, 'duration', val)}
                        suggestions={durationSuggestions}
                        placeholder={t('duration_label', 'المدة (مثال: 5 أيام)')}
                        typeLabel={t('duration_label', 'المدة')}
                        className="pe-8"
                        rightElement={
                          <VoiceDictationButton
                            fieldId={`drug-duration-${drug.id}`}
                            fieldLabel={`${t('duration_label', 'المدة')} #${index + 1}`}
                            value={drug.duration}
                            onChange={val => updateDrug(drug.id, 'duration', val)}
                            language={dictationLang}
                            onLanguageChange={setDictationLang}
                            size="sm"
                            showLanguagePill={false}
                            showStatusBadge={false}
                          />
                        }
                      />
                    </div>
                  </div>
                </div>
              )
            })}
            </div>

            {/* Review reminder: one quiet line */}
            <p className="flex items-center gap-1.5 text-[0.6875rem] font-semibold text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              {isRtl ? 'راجع أسماء الأدوية والجرعات قبل الحفظ — الإملاء الصوتي بيكتب زي ما اتقال بالظبط.' : 'Review drug names and doses before saving — dictation writes exactly what was said.'}
            </p>
          </div>

          {/* Unified Lab Tests & Radiology Orders Section (الأشعة والتحاليل المطلوبة) */}
          <div className="yc-sec motion-enter p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2.5 text-[0.9375rem] font-black text-foreground">
                <span className="yc-sec-step">3</span>
                <span>{language === 'en' ? 'Labs & imaging' : 'التحاليل والأشعة'}</span>
              </h3>
              <div className="relative">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAddTypeMenu((prev) => !prev)}
                  className="h-8 text-xs font-bold border-indigo-500/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/10 rounded-lg gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'إضافة أشعة أو تحليل' : 'Add imaging or lab test'}</span>
                </Button>
                {showAddTypeMenu && (
                  <div className="absolute left-0 top-9 z-30 w-44 rounded-xl border border-border bg-card shadow-xl p-1.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        addRadiologyOrder({ type: 'radiology' })
                        setShowAddTypeMenu(false)
                      }}
                      className="w-full text-right px-3 py-2 rounded-lg text-xs font-bold hover:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 flex items-center justify-between cursor-pointer"
                    >
                      <span>+ إضافة أشعة</span>
                      <span className="text-[0.625rem] opacity-75">Radiology</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        addRadiologyOrder({ type: 'lab' })
                        setShowAddTypeMenu(false)
                      }}
                      className="w-full text-right px-3 py-2 rounded-lg text-xs font-bold hover:bg-primary/10 text-primary flex items-center justify-between cursor-pointer"
                    >
                      <span>+ إضافة تحليل</span>
                      <span className="text-[0.625rem] opacity-75">Lab</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Search Connected to Lab & Radiology Catalog */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute right-3 top-2.5" />
                <Input
                  value={labRadSearch}
                  onChange={(e) => setLabRadSearch(e.target.value)}
                  placeholder="ابحث عن تحليل أو أشعة من دليل المعمل لإضافته للروشتة..."
                  className="h-9 pr-9 text-xs bg-background"
                />
              </div>

              {labRadSearch.trim() ? (
                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-2 rounded-xl bg-muted/40 border border-border">
                  {searchedLabAndRad.length === 0 ? (
                    <span className="text-[0.6875rem] text-muted-foreground px-1">
                      لا توجد نتائج مطابقة — يمكنك الضغط على «إضافة أشعة أو تحليل» لكتابته يدوياً.
                    </span>
                  ) : (
                    searchedLabAndRad.map((item, idx) => (
                      <button
                        key={`${item.name}-${idx}`}
                        type="button"
                        onClick={() => {
                          addRadiologyOrder(item)
                          setLabRadSearch('')
                        }}
                        className={`px-2.5 py-1 text-[0.6875rem] font-bold rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5 ${
                          item.type === 'lab'
                            ? 'bg-primary/10 hover:bg-primary/20 text-primary border-primary/20'
                            : 'bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-500/20'
                        }`}
                      >
                        <span>+ {item.name}</span>
                        <span className="text-[0.5625rem] opacity-75 px-1 rounded bg-background/60">
                          {item.type === 'lab' ? (isRtl ? 'تحليل' : 'Lab') : (isRtl ? 'أشعة' : 'Radiology')}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <span className="text-[0.625rem] font-bold text-muted-foreground block">
                    {isRtl ? 'الأكثر استخداماً في العيادة:' : 'Most used in this clinic:'}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {mostUsedLabAndRad.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => addRadiologyOrder(preset)}
                        className={`px-2.5 py-1 text-[0.6875rem] font-bold rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5 ${
                          preset.type === 'lab'
                            ? 'bg-primary/10 hover:bg-primary/20 text-primary border-primary/20'
                            : 'bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-500/20'
                        }`}
                      >
                        <span>+ {preset.name}</span>
                        <span className="text-[0.5625rem] opacity-75 px-1 rounded bg-background/60">
                          {preset.type === 'lab' ? (isRtl ? 'تحليل' : 'Lab') : (isRtl ? 'أشعة' : 'Radiology')}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {radiologyOrders.length > 0 && (
              <div className="space-y-2.5 pt-1">
                {radiologyOrders.map((rad, rIdx) => {
                  const isLabItem = rad.type === 'lab'
                  return (
                    <div
                      key={rad.id}
                      className={`p-3 rounded-xl border space-y-2 ${
                        isLabItem
                          ? 'border-primary/30 bg-primary/5'
                          : 'border-indigo-200/70 dark:border-indigo-800/40 bg-indigo-50/40 dark:bg-indigo-950/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[0.6875rem] font-black ${
                              isLabItem ? 'text-primary' : 'text-indigo-700 dark:text-indigo-300'
                            }`}
                          >
                            {isLabItem ? (isRtl ? `تحليل #${rIdx + 1}` : `Lab test #${rIdx + 1}`) : (isRtl ? `أشعة #${rIdx + 1}` : `Radiology #${rIdx + 1}`)}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[0.5625rem] font-bold ${
                              isLabItem
                                ? 'bg-primary/15 text-primary'
                                : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                            }`}
                          >
                            {isLabItem ? (isRtl ? 'تحليل' : 'Lab') : (isRtl ? 'أشعة' : 'Radiology')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateRadiologyOrder(
                                rad.id,
                                'urgency',
                                rad.urgency === 'urgent' ? 'routine' : 'urgent',
                              )
                            }
                            className={`px-2 py-0.5 rounded-md text-[0.625rem] font-bold cursor-pointer border ${
                              rad.urgency === 'urgent'
                                ? 'bg-rose-500 text-white border-rose-500'
                                : 'bg-background text-muted-foreground border-border'
                            }`}
                          >
                            {rad.urgency === 'urgent' ? 'عاجل (Stat)' : 'عادي'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeRadiologyOrder(rad.id)}
                            className="text-muted-foreground hover:text-rose-500 cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <div className="grid sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-5">
                          <Input
                            value={rad.name}
                            onChange={(e) => updateRadiologyOrder(rad.id, 'name', e.target.value)}
                            placeholder={isLabItem ? 'اسم التحليل (مثال: صورة دم كاملة CBC)' : 'اسم الأشعة (مثال: MRI Lumbar Spine)'}
                            className="h-9 text-xs rounded-lg bg-background border-border"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <Input
                            value={rad.region || ''}
                            onChange={(e) => updateRadiologyOrder(rad.id, 'region', e.target.value)}
                            placeholder={isLabItem ? 'نوع العينة (دم / بول...)' : 'المنطقة / الجزء'}
                            className="h-9 text-xs rounded-lg bg-background border-border"
                          />
                        </div>
                        <div className="sm:col-span-4 relative flex items-center">
                          <Input
                            value={rad.instructions || ''}
                            onChange={(e) => updateRadiologyOrder(rad.id, 'instructions', e.target.value)}
                            placeholder="تعليمات (صيام / مع الصبغة...)"
                            className="h-9 pe-8 text-xs rounded-lg bg-background border-border"
                          />
                          <div className="absolute end-1">
                            <VoiceDictationButton
                              fieldId={`rad-inst-${rad.id}`}
                              fieldLabel={`تعليمات #${rIdx + 1}`}
                              value={rad.instructions || ''}
                              onChange={(val) => updateRadiologyOrder(rad.id, 'instructions', val)}
                              language={dictationLang}
                              onLanguageChange={setDictationLang}
                              size="sm"
                              showLanguagePill={false}
                              showStatusBadge={false}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          </div>

        <RxSplitResizer
          containerRef={rxSplitContainerRef}
          value={rxSplit}
          onChange={setRxSplit}
          isRtl={isRtl}
          label={isRtl ? 'اسحب لتكبير أو تصغير مساحة الكتابة والمعاينة' : 'Drag to resize the writing area and preview'}
        />

        {/* Live A4 prescription preview column */}
        <div className="min-w-0 space-y-4">
          
          {/* Quick Protocols & Draft Bar */}
          <div className="yc-sec p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 text-xs font-black text-foreground">
                <Zap className="h-4 w-4 fill-amber-400 text-amber-500" />
                {isRtl ? 'روشتات جاهزة' : 'Quick templates'}
              </h4>
              <div className="flex items-center gap-1.5">
                {lastRxCandidate && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleRepeatLastRx}
                    className="h-8 text-xs font-black border-primary/30 text-primary bg-primary/5 hover:bg-primary/10 rounded-xl gap-1.5 cursor-pointer"
                    title={isRtl ? 'نسخ أدوية آخر روشتة للمريض ده' : "Copy this patient's last prescription"}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isRtl ? `كرر آخر روشتة (${lastRxCandidate.date})` : `Repeat last Rx (${lastRxCandidate.date})`}</span>
                  </Button>
                )}

                <ActionMenu
                  label={isRtl ? 'خيارات القوالب' : 'Template options'}
                  items={[
                    { key: 'add', label: isRtl ? 'إضافة قالب جديد' : 'Add template', icon: <Plus className="h-4 w-4" />, onSelect: handleOpenAddTemplate, tone: 'primary' },
                    { key: 'save', label: isRtl ? 'حفظ الروشتة الحالية كقالب' : 'Save current as template', icon: <BookmarkCheck className="h-4 w-4" />, onSelect: handleOpenSaveDraftAsTemplate },
                    { key: 'clear', label: isRtl ? 'مسح المسودة' : 'Clear draft', icon: <RotateCcw className="h-4 w-4" />, onSelect: handleClearDraft, tone: 'danger' },
                  ]}
                />
              </div>
            </div>

            {/* Protocols Chips */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {visibleBuiltinProtocols.map((p) => (
                <div
                  key={p.id}
                  className="inline-flex items-center rounded-xl bg-secondary/80 hover:bg-secondary border border-border hover:border-primary/40 transition-all shadow-2xs overflow-hidden group/tmpl max-w-full"
                >
                  <button
                    type="button"
                    onClick={() => handleApplyProtocol(p)}
                    className="px-2.5 py-1.5 text-xs font-bold text-foreground hover:text-primary transition-colors cursor-pointer flex items-center gap-1.5 active:scale-95"
                    title={isRtl ? `تطبيق بروتوكول: ${p.name}` : `Apply template: ${p.name}`}
                  >
                    <span>{p.icon}</span>
                    <span className="truncate max-w-[120px] sm:max-w-[180px]">{p.name.split('(')[0].trim()}</span>
                    <span className="text-[0.625rem] text-muted-foreground font-normal shrink-0">({p.drugs.length})</span>
                  </button>

                  <div className="flex items-center pe-1 ps-0.5 border-s border-border/60 gap-0.5 shrink-0 bg-background/50 opacity-80 group-hover/tmpl:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        handleOpenEditTemplate(p)
                      }}
                      className="p-1 rounded-md text-muted-foreground hover:text-amber-600 hover:bg-amber-500/15 transition-colors cursor-pointer"
                      title={isRtl ? `تعديل قالب ${p.name}` : `Edit template ${p.name}`}
                      aria-label={isRtl ? `تعديل قالب ${p.name}` : `Edit template ${p.name}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        handleDeleteTemplate(p)
                      }}
                      className="p-1 rounded-md text-muted-foreground hover:text-rose-500 hover:bg-rose-500/15 transition-colors cursor-pointer"
                      title={isRtl ? `حذف قالب ${p.name}` : `Delete template ${p.name}`}
                      aria-label={isRtl ? `حذف قالب ${p.name}` : `Delete template ${p.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {customProtocols.map((cp) => (
                <div
                  key={cp.id}
                  className="inline-flex items-center rounded-xl bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs font-bold shadow-2xs overflow-hidden group/tmpl max-w-full"
                >
                  <button
                    type="button"
                    onClick={() => handleApplyProtocol(cp)}
                    className="px-2.5 py-1.5 hover:bg-amber-500/20 transition-colors cursor-pointer flex items-center gap-1.5 active:scale-95"
                    title={isRtl ? `تطبيق بروتوكول: ${cp.name}` : `Apply template: ${cp.name}`}
                  >
                    <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                    <span className="truncate max-w-[120px] sm:max-w-[180px]">{cp.name}</span>
                    <span className="text-[0.625rem] opacity-75 shrink-0">({cp.drugs?.length || 0})</span>
                  </button>

                  <div className="flex items-center pe-1 ps-0.5 border-s border-amber-500/20 gap-0.5 shrink-0 bg-background/50 opacity-80 group-hover/tmpl:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        handleOpenEditTemplate(cp)
                      }}
                      className="p-1 rounded-md text-muted-foreground hover:text-amber-600 hover:bg-amber-500/20 transition-colors cursor-pointer"
                      title={isRtl ? `تعديل قالب ${cp.name}` : `Edit template ${cp.name}`}
                      aria-label={isRtl ? `تعديل قالب ${cp.name}` : `Edit template ${cp.name}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        handleDeleteTemplate(cp)
                      }}
                      className="p-1 rounded-md text-muted-foreground hover:text-rose-500 hover:bg-rose-500/20 transition-colors cursor-pointer"
                      title={isRtl ? `حذف قالب ${cp.name}` : `Delete template ${cp.name}`}
                      aria-label={isRtl ? `حذف قالب ${cp.name}` : `Delete template ${cp.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {visibleBuiltinProtocols.length === 0 && customProtocols.length === 0 && (
                <div className="py-2 px-3 text-xs text-muted-foreground rounded-xl bg-muted/30 border border-dashed border-border w-full text-center">
                  {isRtl ? 'مفيش قوالب لسه. من زرار «…» اختار «إضافة قالب جديد».' : 'No templates yet. Use "…" → "Add template".'}
                </div>
              )}
            </div>
          </div>

          {/* Preview: small live sheet; expands to full screen, settings open in a popup */}
          <div
            className={previewExpanded ? 'yc-rx-preview-full motion-fade' : 'yc-sec p-3 space-y-2.5'}
            role={previewExpanded ? 'dialog' : undefined}
            aria-modal={previewExpanded ? true : undefined}
            aria-label={previewExpanded ? (isRtl ? 'معاينة الروشتة' : 'Prescription preview') : undefined}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-black text-foreground">
                <Eye className="h-4 w-4 text-primary" />
                {isRtl ? 'شكل الروشتة' : 'Preview'}
                <span className="font-bold text-muted-foreground">· {templateMode === 'custom' ? (isRtl ? 'تصميم العيادة' : 'Clinic design') : (isRtl ? 'النموذج الفاخر' : 'Premium')} · {pageSize.toUpperCase()}</span>
              </span>
              <div className="flex items-center gap-1.5">
                {previewExpanded && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomMode('fit')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  zoomMode === 'fit'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'bg-secondary hover:bg-secondary/80 text-muted-foreground'
                }`}
                title={t('fit_width_tooltip', 'ملاءمة عرض الصفحة مع الحاوية')}
              >
                {t('fit_width', 'ملاءمة عرض الصفحة')}
              </button>

              <button
                type="button"
                onClick={() => setZoomMode('fit-page')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  zoomMode === 'fit-page'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'bg-secondary hover:bg-secondary/80 text-muted-foreground'
                }`}
                title={(isRtl ? 'عرض الورقة كاملة داخل الإطار' : 'Fit the whole sheet in the frame')}
              >
                {isRtl ? 'عرض الصفحة كاملة' : 'Show full page'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setZoomMode('custom')
                  setManualScale(1)
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  zoomMode === 'custom' && manualScale === 1
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'bg-secondary hover:bg-secondary/80 text-muted-foreground'
                }`}
                title={t('actual_size_tooltip', 'الحجم الطبيعي الأصلي 100%')}
              >
                100%
              </button>

              <div className="flex items-center bg-secondary rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('custom')
                    setManualScale(prev => Math.max(0.3, Number((prev - 0.1).toFixed(2))))
                  }}
                  className="p-1 rounded-md text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title={t('zoom_out', 'تصغير')}
                  aria-label={t('zoom_out', 'تصغير')}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[0.6875rem] font-bold text-foreground px-1.5 min-w-[42px] text-center">
                  {Math.round(currentScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('custom')
                    setManualScale(prev => Math.min(1.5, Number((prev + 0.1).toFixed(2))))
                  }}
                  className="p-1 rounded-md text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title={t('zoom_in', 'تكبير')}
                  aria-label={t('zoom_in', 'تكبير')}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
                )}
                <button
                  type="button"
                  onClick={() => setPrintSettingsOpen(true)}
                  className="yc-dx-tool motion-press !h-8"
                  title={isRtl ? 'إعدادات الطباعة' : 'Print settings'}
                >
                  <Settings2 />
                  <span>{isRtl ? 'الإعدادات' : 'Settings'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewExpanded(v => !v)}
                  className="yc-dx-tool motion-press !h-8"
                  aria-label={previewExpanded ? (isRtl ? 'تصغير المعاينة' : 'Close preview') : (isRtl ? 'تكبير المعاينة' : 'Expand preview')}
                  title={previewExpanded ? (isRtl ? 'تصغير المعاينة' : 'Close preview') : (isRtl ? 'تكبير المعاينة' : 'Expand preview')}
                >
                  {previewExpanded ? <Minimize2 /> : <Maximize2 />}
                </button>
              </div>
            </div>
            {/* Scaled Preview Viewport */}
            <div
              ref={previewContainerRef}
              className={previewExpanded ? 'flex-1 min-h-0 w-full overflow-auto flex justify-center items-start rounded-2xl bg-slate-100 dark:bg-slate-900 p-3' : 'w-full max-h-[60vh] rounded-2xl border border-border bg-slate-100/70 dark:bg-slate-900/40 p-2 overflow-auto flex justify-center items-start shadow-inner'}
            >
              <div
                dir="ltr"
                style={{
                  width: `${Math.round(naturalWidth * currentScale)}px`,
                  height: `${Math.round(Math.max(naturalHeight, sheetHeight) * currentScale)}px`,
                  position: 'relative',
                  overflow: 'hidden',
                  flexShrink: 0,
                  transition: 'width 0.12s ease-out, height 0.12s ease-out',
                }}
                className="rounded-xl shadow-xl border border-border/80 bg-white"
              >
                <div
                  style={{
                    width: `${naturalWidth}px`,
                    minHeight: `${naturalHeight}px`,
                    transform: `scale(${currentScale})`,
                    transformOrigin: 'top left',
                    position: 'absolute',
                    top: 0,
                    left: 0,
                  }}
                >
                  <div ref={sheetRef} className="bg-white">
                    {!templateResolved ? (
                      <div
                        data-testid="rx-template-skeleton"
                        style={{ width: `${naturalWidth}px`, minHeight: `${naturalHeight}px` }}
                        className="bg-white p-10 flex flex-col justify-between animate-pulse"
                      >
                        <div className="flex items-start justify-between pb-6 border-b border-slate-100">
                          <div className="space-y-3 w-1/2">
                            <div className="h-7 bg-slate-100 rounded-lg w-3/4" />
                            <div className="h-4 bg-slate-100 rounded w-1/2" />
                          </div>
                          <div className="h-16 w-36 bg-slate-100 rounded-xl" />
                        </div>
                        <div className="flex-1 py-10 space-y-5">
                          <div className="h-12 bg-slate-50 rounded-xl w-full" />
                          <div className="h-24 bg-slate-50 rounded-xl w-full" />
                          <div className="h-24 bg-slate-50 rounded-xl w-full" />
                        </div>
                        <div className="h-14 bg-slate-50 rounded-xl w-full" />
                      </div>
                    ) : (
                      <A4Prescription
                        clinic={rxClinic}
                        patientName={patientName || t('patient_name', 'اسم المريض')}
                        age={age ? String(age) : ''}
                        date={dateStr}
                        diagnosis={diagnosis}
                        chiefComplaint={chiefComplaint}
                        followUpDate={followUpDate}
                        radiologyOrders={normalizeRadiologyOrders(radiologyOrders)}
                        drugs={drugs.filter(d => d.name && d.name.trim() !== '')}
                        instructions={instructions}
                        notes={notes}
                        vitalSigns={(vitalsBpSys || vitalsBpDia || vitalsPulse || vitalsTemp || vitalsGlucose || vitalsWeight) ? {
                          bloodPressureSystolic: vitalsBpSys,
                          bloodPressureDiastolic: vitalsBpDia,
                          heartRate: vitalsPulse,
                          temperature: vitalsTemp,
                          glucoseLevel: vitalsGlucose,
                          weightKg: vitalsWeight
                        } : null}
                        templateMode={templateMode}
                        topOffset={topOffset}
                        primaryColor={primaryColor}
                        secondaryColor={secondaryColor}
                        branchName={rxClinic.branchName}
                        pageSize={pageSize}
                        showHeaderFooter={showHeaderFooter}
                        printBackground={printBackground}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Vital Signs Card (العلامات الحيوية) */}
          <details
            className="yc-sec group p-3.5"
            open={vitalsOpen}
            onToggle={(e) => setVitalsOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-black text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-rose-500" />
                {isRtl ? 'العلامات الحيوية' : 'Vital signs'}
                <span className="font-bold text-muted-foreground">{isRtl ? '(اختياري)' : '(optional)'}</span>
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
            </summary>
            <div className="mt-3 space-y-3 border-t border-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
                  <Activity className="w-4 h-4 text-rose-500" />
                </div>
                <div>
                  <h4 className="font-black text-xs text-foreground flex items-center gap-1.5">
                    <span>{isRtl ? 'العلامات الحيوية (Vital Signs)' : 'Vital Signs'}</span>
                    <Badge variant="secondary" className="text-[0.625rem] bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20">{isRtl ? 'فحص سريري' : 'Clinical exam'}</Badge>
                  </h4>
                  <p className="text-[0.6875rem] text-muted-foreground">
                    {isRtl ? 'ضغط الدم، النبض، الحرارة، السكر العشوائي، والوزن' : 'Blood pressure, pulse, temperature, random sugar, and weight'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={handleSaveVitalsOnly}
                  disabled={isSavingVitals}
                  className="h-7 text-[0.6875rem] font-bold border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-xl gap-1 cursor-pointer"
                  title={(isRtl ? 'حفظ وتحديث العلامات الحيوية للكشف' : 'Save vital signs for this consultation')}
                >
                  <Save className="w-3 h-3" />
                  <span>{isSavingVitals ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ القياسات' : 'Save vitals')}</span>
                </Button>
              </div>
            </div>

            {/* Inputs Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
              {/* BP Systolic */}
              <div className="space-y-1">
                <label className="text-[0.65625rem] font-bold text-muted-foreground flex items-center justify-between">
                  <span>{isRtl ? 'ضغط انقباضي (SYS)' : 'Systolic (SYS)'}</span>
                  <span className="text-[0.59375rem] text-slate-400">mmHg</span>
                </label>
                <Input
                  type="number"
                  value={vitalsBpSys}
                  onChange={e => setVitalsBpSys(e.target.value)}
                  placeholder="120"
                  className="h-8 text-xs bg-background border-border text-foreground"
                />
              </div>

              {/* BP Diastolic */}
              <div className="space-y-1">
                <label className="text-[0.65625rem] font-bold text-muted-foreground flex items-center justify-between">
                  <span>{isRtl ? 'ضغط انبساطي (DIA)' : 'Diastolic (DIA)'}</span>
                  <span className="text-[0.59375rem] text-slate-400">mmHg</span>
                </label>
                <Input
                  type="number"
                  value={vitalsBpDia}
                  onChange={e => setVitalsBpDia(e.target.value)}
                  placeholder="80"
                  className="h-8 text-xs bg-background border-border text-foreground"
                />
              </div>

              {/* Heart Rate / Pulse */}
              <div className="space-y-1">
                <label className="text-[0.65625rem] font-bold text-muted-foreground flex items-center justify-between">
                  <span>{isRtl ? 'نبض القلب (HR)' : 'Heart rate (HR)'}</span>
                  <span className="text-[0.59375rem] text-slate-400">bpm</span>
                </label>
                <Input
                  type="number"
                  value={vitalsPulse}
                  onChange={e => setVitalsPulse(e.target.value)}
                  placeholder="75"
                  className="h-8 text-xs bg-background border-border text-foreground"
                />
              </div>

              {/* Temperature */}
              <div className="space-y-1">
                <label className="text-[0.65625rem] font-bold text-muted-foreground flex items-center justify-between">
                  <span>{isRtl ? 'حرارة الجسم (Temp)' : 'Temperature'}</span>
                  <span className="text-[0.59375rem] text-slate-400">°C</span>
                </label>
                <Input
                  type="number"
                  step="0.1"
                  value={vitalsTemp}
                  onChange={e => setVitalsTemp(e.target.value)}
                  placeholder="37.0"
                  className="h-8 text-xs bg-background border-border text-foreground"
                />
              </div>

              {/* Glucose Level */}
              <div className="space-y-1">
                <label className="text-[0.65625rem] font-bold text-muted-foreground flex items-center justify-between">
                  <span>{isRtl ? 'السكر العشوائي' : 'Random blood sugar'}</span>
                  <span className="text-[0.59375rem] text-slate-400">mg/dL</span>
                </label>
                <Input
                  type="number"
                  value={vitalsGlucose}
                  onChange={e => setVitalsGlucose(e.target.value)}
                  placeholder="110"
                  className="h-8 text-xs bg-background border-border text-foreground"
                />
              </div>

              {/* Weight */}
              <div className="space-y-1">
                <label className="text-[0.65625rem] font-bold text-muted-foreground flex items-center justify-between">
                  <span>{isRtl ? 'الوزن (Weight)' : 'Weight'}</span>
                  <span className="text-[0.59375rem] text-slate-400">kg</span>
                </label>
                <Input
                  type="number"
                  step="0.5"
                  value={vitalsWeight}
                  onChange={e => setVitalsWeight(e.target.value)}
                  placeholder="70"
                  className="h-8 text-xs bg-background border-border text-foreground"
                />
              </div>
            </div>

            {/* Quick Summary Strip if any vital is entered */}
            {(vitalsBpSys || vitalsBpDia || vitalsPulse || vitalsTemp || vitalsGlucose || vitalsWeight) && (
              <div className="pt-2 border-t border-border/70 flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
                <span className="text-[0.625rem] font-bold text-muted-foreground">{isRtl ? 'القياسات المسجلة:' : 'Recorded vitals:'}</span>
                {(vitalsBpSys || vitalsBpDia) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20 font-bold font-mono">
                    BP {vitalsBpSys || '--'}/{vitalsBpDia || '--'}
                  </span>
                )}
                {vitalsPulse && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20 font-bold font-mono">
                    HR {vitalsPulse} bpm
                  </span>
                )}
                {vitalsTemp && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 font-bold font-mono">
                    {vitalsTemp}°C
                  </span>
                )}
                {vitalsGlucose && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20 font-bold font-mono">
                    GLU {vitalsGlucose} mg/dL
                  </span>
                )}
                {vitalsWeight && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-500/10 text-teal-700 dark:text-teal-400 border border-teal-500/20 font-bold font-mono">
                    WT {vitalsWeight} kg
                  </span>
                )}
              </div>
            )}
          </div>
          </details>
        </div>

      </div>

      {/* Print settings popup (template, paper, header/footer, offset) */}
      <Modal open={printSettingsOpen} onClose={() => setPrintSettingsOpen(false)} size="sm" mobile="sheet" dir={dir}>
        <ModalHeader icon={<Palette />} title={isRtl ? 'إعدادات الطباعة' : 'Print settings'} description={isRtl ? 'التغييرات بتظهر في المعاينة على طول' : 'Changes show in the preview right away'} />
        <div className="yc-body">
            <div className="space-y-3">
            {/* Row 1: Option A vs Option B */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-border">
              <span className="text-xs font-black text-foreground">{t('rx_template', 'قالب الروشتة:')}</span>
              <div className="flex items-center gap-1.5 bg-secondary p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    templateUserOverrideRef.current = true
                    setTemplateMode('standard')
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                    templateMode === 'standard'
                      ? 'bg-card text-primary shadow-xs ring-1 ring-primary/30'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{t('template_luxury_b', 'Option B (النموذج الفاخر)')}</span>
                  {templateMode === 'standard' && <Check className="w-3.5 h-3.5 text-primary" />}
                </button>
                {isCustomTemplateEnabled ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!clinic?.prescriptionTemplateUrl) {
                        toast.info(language === 'en' ? 'No custom prescription design uploaded for this clinic yet from Owner Dashboard' : 'لم يتم رفع تصميم روشتة مخصص لهذه العيادة من لوحة المالك بعد')
                      } else {
                        templateUserOverrideRef.current = true
                        setTemplateMode('custom')
                      }
                    }}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                      templateMode === 'custom'
                        ? 'bg-card text-primary shadow-xs ring-1 ring-primary/30'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span>{t('template_clinic_a', 'Option A (تصميم العيادة)')}</span>
                    {templateMode === 'custom' ? (
                      <Check className="w-3.5 h-3.5 text-primary" />
                    ) : clinic?.prescriptionTemplateUrl ? (
                      <span className="text-[0.625rem] px-1.5 py-0.2 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-md font-normal">
                        {language === 'en' ? 'Available' : 'متاح'}
                      </span>
                    ) : null}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      toast.error(language === 'en' ? 'Custom template (Option A) is locked in your plan. Please upgrade to unlock.' : 'ميزة قالب الروشتة المخصص (Option A) مقفولة في باقة اشتراكك الحالية. يرجى الترقية لتفعيلها.')
                    }}
                    className="px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-not-allowed opacity-60 flex items-center gap-1 text-muted-foreground bg-secondary/50"
                    title={language === 'en' ? 'Feature locked on your plan' : 'ميزة مقفولة في باقتك الحالية'}
                  >
                    <Lock className="w-3 h-3 text-amber-600" />
                    {language === 'en' ? 'Option A (Locked)' : 'Option A (مقفول)'}
                  </button>
                )}
              </div>
            </div>

            {/* Row 2: Paper Size A4 vs A5 */}
            <div className="flex items-center justify-between text-xs pb-2.5 border-b border-border">
              <span className="font-bold text-foreground">{t('paper_size', 'مقاس الورق:')}</span>
              <div className="flex items-center gap-1.5 bg-secondary p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setPageSize('a4')}
                  className={`px-3 py-1 text-xs font-bold rounded-md transition-all cursor-pointer ${
                    pageSize === 'a4'
                      ? 'bg-card text-primary shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t('paper_a4', 'A4 (ورق كامل)')}
                </button>
                <button
                  type="button"
                  onClick={() => setPageSize('a5')}
                  className={`px-3 py-1 text-xs font-bold rounded-md transition-all cursor-pointer ${
                    pageSize === 'a5'
                      ? 'bg-card text-primary shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t('paper_a5', 'A5 (نصف ورقة)')}
                </button>
              </div>
            </div>

            {/* Row 3: Printing Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-muted-foreground select-none">
                <input
                  type="checkbox"
                  checked={showHeaderFooter}
                  onChange={(e) => setShowHeaderFooter(e.target.checked)}
                  className="rounded text-primary focus:ring-primary"
                />
                <span>{t('show_header_footer', 'إظهار الترويسة والفوتر (تعطيل للورق الجاهز)')}</span>
              </label>

              {templateMode === 'custom' && (
                <label className="flex items-center gap-2 cursor-pointer font-bold text-muted-foreground select-none">
                  <input
                    type="checkbox"
                    checked={printBackground}
                    onChange={(e) => setPrintBackground(e.target.checked)}
                    className="rounded text-primary focus:ring-primary"
                  />
                  <span>{t('print_bg_image', 'طباعة صورة الخلفية (تفعيل للـ PDF)')}</span>
                </label>
              )}
            </div>

            {/* Custom Template Top Offset Slider */}
            {templateMode === 'custom' && clinic?.prescriptionTemplateUrl && (
              <div className="pt-2 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-medium text-[0.6875rem]">{t('top_offset', 'إزاحة البداية من أعلى:')}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min="5"
                    max="55"
                    step="1"
                    value={topOffset}
                    onChange={e => setTopOffset(Number(e.target.value))}
                    className="w-28 accent-primary"
                  />
                  <span className="font-mono text-[0.6875rem] text-primary font-bold">{topOffset}%</span>
                </div>
              </div>
            )}
            </div>
        </div>
        <div className="yc-footer">
          <Button type="button" data-primary onClick={() => setPrintSettingsOpen(false)} className="h-10 rounded-xl bg-[#087CF4] px-5 font-black text-white hover:bg-[#0769D1]">
            {isRtl ? 'تمام' : 'Done'}
          </Button>
        </div>
      </Modal>

      {/* Add / Edit Prescription Template Modal */}
      <PrescriptionTemplateModal
        isOpen={isTemplateModalOpen}
        onClose={() => {
          setIsTemplateModalOpen(false)
          setTemplateToEdit(null)
          setTemplateDraftData(null)
        }}
        clinicId={clinicId || ''}
        templateToEdit={templateToEdit}
        initialDraftData={templateDraftData}
        onHideBuiltin={(id) => {
          setHiddenBuiltinIds(prev => Array.from(new Set([...prev, id])))
        }}
        onSaved={(savedTmpl) => {
          // If was an update to an existing custom protocol in state, update it
          setCustomProtocols(prev => {
            const idx = prev.findIndex(p => p.id === savedTmpl.id)
            if (idx >= 0) {
              const copy = [...prev]
              copy[idx] = savedTmpl
              return copy
            }
            return [savedTmpl, ...prev]
          })
        }}
      />
    </div>
  )
}
