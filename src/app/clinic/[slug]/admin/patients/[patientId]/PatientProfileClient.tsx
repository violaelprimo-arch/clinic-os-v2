'use client'
import { canProfileViewFinancials } from '@/lib/staff-permissions'
import { usePrescriptionBranches } from '@/hooks/usePrescriptionBranches'
import { prescriptionClinicDetails } from '@/lib/prescription-clinic'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

import { ResidentialAreaSelector, ResidentialAreaValue } from '@/components/common/ResidentialAreaSelector'

import { use, useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { PageSkeleton } from '@/components/common/PageSkeleton'
import { useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs, getDoc, updateDoc, doc, onSnapshot, limit } from 'firebase/firestore'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Receipt, ExternalLink, Clock, Phone, ArrowRight, User, Calendar, Pill, Printer, Activity, ChevronDown, ChevronUp, Stethoscope, CheckCircle, FileText, Download, MapPin, FlaskConical, ShieldAlert, LayoutGrid, Eye } from 'lucide-react'
import { MedicalTimelineNode } from '@/components/clinic/patient/YallaPatientMotion'
import Link from 'next/link'
import { toast } from 'sonner'
import { generateCleanRxFileName, openWhatsAppRecordShare } from '@/lib/whatsappShare'
import { WhatsAppShareButton } from '@/components/common/WhatsAppShareButton'
import { WhatsAppDeliveryBadge } from '@/components/clinic/WhatsAppDeliveryBadge'
import { useClinicWhatsAppPolicy } from '@/lib/useClinicWhatsAppPolicy'
import { InvoiceView, type InvoiceData } from '@/components/clinic/InvoiceView'
import { useLanguage } from '@/context/LanguageContext'
import { useClinicReadOnly } from '@/context/ClinicAccessContext'
import { getPhoneSearchVariants, formatPhoneForDisplay } from '@/lib/countryPhoneHelper'
import { PatientLabResultsSection } from '@/components/clinic/PatientLabResultsSection'
import { LatchedModal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/modal'
import { A4SheetFrame } from '@/components/clinic/patient/A4SheetFrame'
import { normalizePatientPrivacySettings } from '@/lib/clinic-erp'
import { resolveAppointmentFinancials } from '@/lib/financial-reporting'

const A4Prescription = dynamic(
  () => import('@/components/clinic/A4Prescription').then(mod => mod.A4Prescription),
  { ssr: false }
)

export function safeDecodePatientId(rawId: string): string {
  if (!rawId) return ''
  try {
    let decoded = decodeURIComponent(rawId)
    if (decoded.includes('%')) {
      try {
        decoded = decodeURIComponent(decoded)
      } catch {
        // Fallback if secondary decode fails
      }
    }
    decoded = decoded.replace(/%2B/gi, '+')
    return decoded.trim()
  } catch {
    try {
      return decodeURI(rawId).replace(/%2B/gi, '+').trim()
    } catch {
      return rawId.replace(/%2B/gi, '+').trim()
    }
  }
}

export default function PatientProfileClient({ slug, patientId }: { slug: string; patientId: string }) {
  const searchParams = useSearchParams()
  const targetNameParam = (searchParams?.get('name') || searchParams?.get('patientName') || '').trim()
  const appointmentIdParam = (searchParams?.get('appointmentId') || '').trim()
  const phoneParam = (searchParams?.get('phone') || '').trim()
  const rawDecodedId = safeDecodePatientId(patientId)
  const routeId = rawDecodedId
  const { t, dir, isRtl, tDynamic } = useLanguage()
  const isReadOnly = useClinicReadOnly()
  const reduceMotion = useReducedMotion()
  // Diagnosis is clinical data: Firestore rules only let the doctor change it.
  const [canEditDiagnosis, setCanEditDiagnosis] = useState(false)

  const [notFound, setNotFound] = useState(false)
  const [sharingApptId, setSharingApptId] = useState<string | null>(null)
  const [downloadingApptId, setDownloadingApptId] = useState<string | null>(null)
  const [profileTab, setProfileTab] = useState<'overview' | 'visits' | 'prescriptions' | 'labs' | 'chronic' | 'invoices'>('overview')

  const branches = usePrescriptionBranches(slug)

  const handlePrintRx = async (appt: any) => {
    const { printHtmlViaIframe, generateA4PrescriptionHtml } = await import('@/lib/printService')
    const pName = patientData?.name || appt?.patientName || 'المريض'
    const pAge = patientData?.age || appt?.age || patientData?.dob || appt?.dob || ''
    const details = prescriptionClinicDetails(clinic, branches ?? clinic?.branches, appt.branch_id || appt.branchId, appt.branchName)
    const html = generateA4PrescriptionHtml({
      ...details,
      clinicName: details.clinicName || 'العيادة الطبية',
      doctorName: clinic?.doctorName,
      specialty: clinic?.specialty,
      certificationTitle: clinic?.certificationTitle,
      doctorTitle: clinic?.doctorTitle,
      certificationEntity: clinic?.certificationEntity,
      primaryColor: clinic?.primaryColor || '#087CF4',
      logoUrl: clinic?.logoUrl,
      patientName: pName,
      patientAge: pAge,
      date: appt.date,
      diagnosis: appt.diagnosis,
      chiefComplaint: appt.chiefComplaint,
      followUpDate: appt.followUpDate || appt.nextVisitDate,
      radiologyOrders: appt.radiologyOrders || [],
      drugs: appt.drugs || [],
      prescriptionTemplateUrl: clinic?.prescriptionTemplateUrl,
      templateMode: appt.prescription_templateMode || appt.templateMode || (clinic?.prescriptionTemplateUrl ? 'custom' : 'standard'),
      showHeaderFooter: true,
      printBackground: true
    })
    printHtmlViaIframe(html, 'a4')
  }

  const handleDownloadRxPdf = async (appt: any) => {
    let rxElement = document.getElementById(`rx-sheet-${appt.id}`)
    if (!rxElement) {
      // Not open in a dialog: render the sheet off-screen and wait for it.
      setOffscreenRxAppt(appt)
      for (let i = 0; i < 40 && !rxElement; i++) {
        await new Promise((r) => setTimeout(r, 50))
        rxElement = document.getElementById(`rx-sheet-${appt.id}`)
      }
      if (!rxElement) {
        setOffscreenRxAppt(null)
        toast.error(isRtl ? 'تعذر تجهيز الروشتة للتحميل' : 'Could not prepare the prescription for download')
        return
      }
      await new Promise((r) => setTimeout(r, 300))
    }
    setDownloadingApptId(appt.id)
    try {
      const { downloadElementAsPdf } = await import('@/lib/pdfGenerator')
      const pName = patientData?.name || appt?.patientName || 'المريض'
      const fileName = generateCleanRxFileName(pName, appt.date, 'pdf')
      await downloadElementAsPdf(
        rxElement,
        fileName,
        { format: 'a4', orientation: 'portrait' }
      )
      toast.success(isRtl ? `تم تحميل ملف الروشتة PDF (${fileName}) بنجاح` : `Prescription PDF (${fileName}) downloaded`)
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء تحميل الروشتة' : 'An error occurred while downloading the prescription'))
    } finally {
      setDownloadingApptId(null)
      setOffscreenRxAppt(null)
    }
  }

  const sendWhatsAppRx = async (appt: any, target?: 'web' | 'app') => {
    if (sharingApptId) return
    setSharingApptId(appt.id)
    try {
      await openWhatsAppRecordShare({
        slug, recordId: appt.id, type: 'prescription', phone,
        target,
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (isRtl ? 'تعذر مشاركة الروشتة' : 'Could not share the prescription'))
    } finally {
      setSharingApptId(null)
    }
  }

  const [appointments, setAppointments] = useState<any[]>([])
  const [patientData, setPatientData] = useState<any>({ name: (isRtl ? 'جاري التحميل...' : 'Loading...'), age: '', dob: '' })
  // The route id can be an appointment id, clinic patient id or code, so the
  // real phone comes from the loaded record (needed for labs, WhatsApp, Rx links).
  const phone = String(patientData?.phone || phoneParam || (/^\+?\d{8,15}$/.test(routeId) ? routeId : '') || '')
  // Off-screen sheet used when a PDF is requested outside the visit dialog.
  const [offscreenRxAppt, setOffscreenRxAppt] = useState<any | null>(null)
  // Prescription opened for reading from the prescriptions tab.
  const [viewRxAppt, setViewRxAppt] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [privacyBlocked, setPrivacyBlocked] = useState(false)
  const [expandedVisitId, setExpandedVisitId] = useState<string | null>(null)
  const [editingDiagnosisFor, setEditingDiagnosisFor] = useState<string | null>(null)
  const [tempDiagnosis, setTempDiagnosis] = useState('')
  const [clinic, setClinic] = useState<any>(null)
  const { policy: waPolicy } = useClinicWhatsAppPolicy(slug, clinic)
  const rxWaPolicy = waPolicy.features.prescription
  const [isEditResidenceOpen, setIsEditResidenceOpen] = useState(false)
  const [editResidenceValue, setEditResidenceValue] = useState<ResidentialAreaValue | null>(null)
  const [isSavingResidence, setIsSavingResidence] = useState(false)

  // Vital Signs State
  const [editingVitalsFor, setEditingVitalsFor] = useState<string | null>(null)
  const [vitalsBpSys, setVitalsBpSys] = useState<string>('')
  const [vitalsBpDia, setVitalsBpDia] = useState<string>('')
  const [vitalsPulse, setVitalsPulse] = useState<string>('')
  const [vitalsTemp, setVitalsTemp] = useState<string>('')
  const [vitalsGlucose, setVitalsGlucose] = useState<string>('')
  const [vitalsWeight, setVitalsWeight] = useState<string>('')
  const [isSavingVitals, setIsSavingVitals] = useState(false)
  const [selectedInvoiceForView, setSelectedInvoiceForView] = useState<InvoiceData | null>(null)

  const handleOpenInvoice = (appt: any) => {
    const fin = resolveAppointmentFinancials(appt)
    const invNumber = appt.invoiceNumber || `INV-${appt.id.slice(0, 8).toUpperCase()}`
    const price = fin.grossPrice
    const discount = fin.discount
    const net = fin.netPrice

    const invData: InvoiceData = {
      invoiceNumber: invNumber,
      clinicName: clinic?.clinicName || 'العيادة الطبية',
      doctorName: appt.doctorName || clinic?.doctorName,
      branchName: appt.branchName,
      clinicAddress: clinic?.clinicAddress,
      clinicPhone: clinic?.clinicPhone,
      patientName: patientData?.name || appt?.patientName || 'المريض',
      patientPhone: phone || appt?.phone || '',
      date: appt.date || new Date().toISOString().split('T')[0],
      serviceName: appt.serviceName || 'كشف طبي',
      servicePrice: price,
      discount,
      netTotal: net,
      paymentMethod: appt.paymentMethod || 'cash',
      paymentStatus: fin.effectivePaymentStatus === 'paid' ? 'paid' : 'pending',
      appointmentId: appt.id,
      queueNumber: appt.queue_number
    }
    setSelectedInvoiceForView(invData)
  }

  const handleOpenEditVitals = (appt: any) => {
    if (isReadOnly) return
    setEditingVitalsFor(appt.id)
    setVitalsBpSys(appt.vitalSigns?.bloodPressureSystolic ? String(appt.vitalSigns.bloodPressureSystolic) : '')
    setVitalsBpDia(appt.vitalSigns?.bloodPressureDiastolic ? String(appt.vitalSigns.bloodPressureDiastolic) : '')
    setVitalsPulse(appt.vitalSigns?.heartRate ? String(appt.vitalSigns.heartRate) : '')
    setVitalsTemp(appt.vitalSigns?.temperature ? String(appt.vitalSigns.temperature) : '')
    setVitalsGlucose(appt.vitalSigns?.glucoseLevel ? String(appt.vitalSigns.glucoseLevel) : '')
    setVitalsWeight(appt.vitalSigns?.weightKg ? String(appt.vitalSigns.weightKg) : '')
  }

  const handleSaveVitals = async (apptId: string) => {
    if (isReadOnly) return
    setIsSavingVitals(true)
    try {
      await updateDoc(doc(db, 'appointments', apptId), {
        vitalSigns: {
          bloodPressureSystolic: vitalsBpSys ? Number(vitalsBpSys) : null,
          bloodPressureDiastolic: vitalsBpDia ? Number(vitalsBpDia) : null,
          heartRate: vitalsPulse ? Number(vitalsPulse) : null,
          temperature: vitalsTemp ? Number(vitalsTemp) : null,
          glucoseLevel: vitalsGlucose ? Number(vitalsGlucose) : null,
          weightKg: vitalsWeight ? Number(vitalsWeight) : null,
          recordedAt: new Date().toISOString()
        }
      })
      toast.success((isRtl ? 'تم حفظ العلامات الحيوية بنجاح' : 'Vital signs saved'))
      setEditingVitalsFor(null)
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ العلامات الحيوية' : 'An error occurred while saving vital signs'))
    } finally {
      setIsSavingVitals(false)
    }
  }

  useEffect(() => {
    let unsub: (() => void) | null = null
    let cancelled = false
    const load = async () => {
      try {
        const cData = await loadClinicProfile(slug)
        if (cancelled) return
        setClinic(cData)

        const staffRole = typeof window !== 'undefined' ? (localStorage.getItem('clinic_role') || 'doctor') : 'doctor'
        setCanEditDiagnosis(staffRole === 'doctor')
        const privacy = normalizePatientPrivacySettings(cData?.patientPrivacy)
        if (staffRole === 'assistant' && !privacy.allowOpenMedicalFile) {
          setPrivacyBlocked(true)
          setLoading(false)
          return
        }

        // The route id can be a phone, an appointment id, a patient-file id (clinic_patients)
        // or a patient code. Only a phone-like id may be used as a phone directly.
        const looksLikePhone = /^\+?\d{8,15}$/.test(rawDecodedId.replace(/[\s-]/g, ''))
        let resolvedPhone = looksLikePhone ? rawDecodedId : ''
        let resolvedName = targetNameParam
        let specificAppointment: any = null

        const candidateId = appointmentIdParam || (rawDecodedId && !looksLikePhone ? rawDecodedId : '')

        if (candidateId) {
          try {
            // 1. An appointment id
            const aSnap = await getDoc(doc(db, 'appointments', candidateId)).catch(() => null)
            if (aSnap?.exists() && aSnap.data()?.clinic_id === cData.id) {
              specificAppointment = { id: aSnap.id, ...aSnap.data() }
            }
            // 2. A patient-file id: every booking stores it on the appointment as patientId
            if (!specificAppointment && !appointmentIdParam) {
              const byFile = await getDocs(
                query(collection(db, 'appointments'), where('clinic_id', '==', cData.id), where('patientId', '==', candidateId), limit(1)),
              ).catch(() => null)
              const hit = byFile?.docs?.[0]
              if (hit) specificAppointment = { id: hit.id, ...hit.data() }
            }
            if (specificAppointment) {
              if (specificAppointment.phone) resolvedPhone = specificAppointment.phone
              if (specificAppointment.patientName) resolvedName = specificAppointment.patientName
            } else if (!appointmentIdParam) {
              // 3. Patient file without visits yet, or a patient code: exact match only
              const searchRes = await fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(candidateId)}`, {
                cache: 'no-store',
                credentials: 'same-origin',
              })
              const searchData = await searchRes.json().catch(() => ({}))
              const list: any[] = Array.isArray(searchData?.patients) ? searchData.patients : []
              const match = list.find((p) => String(p?.id || '') === candidateId || String(p?.patientCode || '') === candidateId.replace(/^#/, ''))
              if (match?.phone && !match.phoneHidden) {
                resolvedPhone = match.phone
                if (match.name && !match.nameHidden) resolvedName = match.name
              }
            }
          } catch (e) {
            console.error('Error resolving patient file:', e)
          }
        }

        if (!resolvedPhone && phoneParam) {
          resolvedPhone = phoneParam
        }

        if (!resolvedPhone) {
          setAppointments([])
          setNotFound(true)
          setLoading(false)
          return
        }

        const searchPhones = getPhoneSearchVariants(resolvedPhone).slice(0, 10)
        const phoneVariants = searchPhones.length > 0 ? searchPhones : [resolvedPhone]

        const qAppt = query(
          collection(db, 'appointments'),
          where('clinic_id', '==', cData.id),
          where('phone', 'in', phoneVariants)
        )
        unsub = onSnapshot(qAppt, (snap) => {
          if (cancelled) return
          if (!snap.empty) {
            let appts = snap.docs
              .map(d => ({ id: d.id, ...d.data() } as any))
              .sort((a: any, b: any) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime())

            // Disambiguate patients who share the same phone number
            if (resolvedName) {
              const normTarget = resolvedName.trim().toLowerCase()
              const nameFiltered = appts.filter(a => (a.patientName || '').trim().toLowerCase() === normTarget)
              if (nameFiltered.length > 0) {
                appts = nameFiltered
              }
            }

            setAppointments(appts)

            const target = specificAppointment || appts[0]
            setPatientData({
              name: target.patientName || resolvedName || 'مريض بدون اسم',
              age: target.age || '',
              dob: target.dob || '',
              phone: target.phone || resolvedPhone,
              residence: target.patientResidenceSnapshot || target.residence || null
            })
          } else {
            setAppointments([])
            setPatientData({
              name: resolvedName || 'سجل جديد',
              age: '',
              dob: '',
              phone: resolvedPhone
            })
          }
          setLoading(false)
        })
      } catch (err) {
        console.error('Error loading patient profile:', err)
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
      if (unsub) unsub()
    }
  }, [slug, rawDecodedId, appointmentIdParam, targetNameParam])


  // Notes that came with the patient from the clinic's old records (doctor only).
  const [importedFile, setImportedFile] = useState<{ notes: string; previousFileNumber: string } | null>(null)
  useEffect(() => {
    if (loading || !canEditDiagnosis || !patientData?.phone || !patientData?.name) return
    let alive = true
    fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/import?phone=${encodeURIComponent(patientData.phone)}&name=${encodeURIComponent(patientData.name)}`, { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (alive) setImportedFile(json?.imported || null) })
      .catch(() => {})
    return () => { alive = false }
  }, [slug, loading, canEditDiagnosis, patientData?.phone, patientData?.name])

  const handleSaveProfileResidence = async () => {
    if (isReadOnly) return
    if (appointments.length === 0) return
    setIsSavingResidence(true)
    try {
      const latestAppt = appointments[0]
      await updateDoc(doc(db, 'appointments', latestAppt.id), {
        address: editResidenceValue?.areaNameAr || null,
        city: editResidenceValue?.cityNameAr || editResidenceValue?.governorateNameAr || null,
        patientResidenceSnapshot: editResidenceValue?.governorateId ? {
          governorateId: editResidenceValue.governorateId,
          governorateNameAr: editResidenceValue.governorateNameAr || '',
          governorateNameEn: editResidenceValue.governorateNameEn || '',
          cityId: editResidenceValue.cityId || '',
          cityNameAr: editResidenceValue.cityNameAr || '',
          cityNameEn: editResidenceValue.cityNameEn || '',
          areaId: editResidenceValue.areaId || '',
          areaNameAr: editResidenceValue.areaNameAr || '',
          areaNameEn: editResidenceValue.areaNameEn || '',
          customAreaName: editResidenceValue.customAreaName || null,
          source: 'staff_override',
          recordedAt: new Date().toISOString()
        } : null
      })

      setPatientData((prev: any) => ({
        ...prev,
        residence: editResidenceValue
      }))

      toast.success((isRtl ? 'تم حفظ وتحديث منطقة السكن للمريض بنجاح' : 'Patient\'s residential area saved'))
      setIsEditResidenceOpen(false)
    } catch (e) {
      console.error(e)
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ منطقة السكن' : 'An error occurred while saving the residential area'))
    } finally {
      setIsSavingResidence(false)
    }
  }

  const rxEditorHref = (appt: any) => {
    const q = new URLSearchParams({
      appointmentId: String(appt?.id || ''),
      phone,
      patientName: String(patientData?.name || appt?.patientName || ''),
      age: String(patientData?.age || patientData?.dob || appt?.age || ''),
    })
    return `/clinic/${slug}/admin/prescriptions?${q.toString()}`
  }

  const handleSaveDiagnosis = async (apptId: string) => {
    if (isReadOnly || !canEditDiagnosis) return
    try {
      await updateDoc(doc(db, 'appointments', apptId), { diagnosis: tempDiagnosis })
      setEditingDiagnosisFor(null)
      toast.success((isRtl ? 'تم حفظ التشخيص بنجاح' : 'Diagnosis saved'))
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء الحفظ' : 'An error occurred while saving'))
    }
  }

  if (loading) return <PageSkeleton variant="detail" />

  if (privacyBlocked) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 rounded-3xl border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 text-center space-y-4" dir={dir}>
        <h2 className="text-xl font-black text-amber-900 dark:text-amber-200">{isRtl ? 'تم تقييد الوصول إلى الملف الطبي' : 'Access to the medical record is restricted'}</h2>
        <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
          {isRtl ? 'إعدادات خصوصية العيادة تمنع عرض الملف الطبي للمساعدين. يرجى مراجعة الطبيب المسؤول.' : 'The clinic\'s privacy settings prevent assistants from viewing medical records. Please contact the responsible doctor.'}
        </p>
        <Link href={`/clinic/${slug}/admin/patients`}>
          <Button variant="outline" className="rounded-xl font-bold">{isRtl ? 'العودة إلى سجل المرضى' : 'Back to patient records'}</Button>
        </Link>
      </div>
    )
  }

  if (notFound || !patientData) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 rounded-3xl border border-border bg-card text-center space-y-4" dir={dir}>
        <h2 className="text-lg font-black text-foreground">{isRtl ? 'مش لاقيين ملف المريض ده' : 'We could not find this patient file'}</h2>
        <p className="text-xs font-semibold text-muted-foreground">
          {isRtl ? 'ممكن يكون الرابط قديم أو المريض اتمسح. دوّر عليه من سجل المرضى بالاسم أو الموبايل أو الكود.' : 'The link may be old or the patient was removed. Search the patient records by name, mobile or code.'}
        </p>
        <Link href={`/clinic/${slug}/admin/patients`}>
          <Button variant="outline" className="rounded-xl font-bold">{isRtl ? 'سجل المرضى' : 'Patient records'}</Button>
        </Link>
      </div>
    )
  }

  const rxVisits = appointments.filter((a) => Array.isArray(a.drugs) && a.drugs.length > 0)
  const totalPaid = appointments.reduce((sum, a) => sum + Number(resolveAppointmentFinancials(a).paidAmt || 0), 0)
  const imagingCount = appointments.reduce((sum, a) => sum + (Array.isArray(a.radiologyOrders) ? a.radiologyOrders.length : 0), 0)
  const splitList = (v: unknown): string[] =>
    (Array.isArray(v) ? v : String(v || '').split(/[،,]\s*/)).map((x) => String(x).trim()).filter(Boolean)
  // Allergies / chronic diseases live on visits (saved with each prescription): use the latest recorded.
  const allergyList = splitList(appointments.find((a) => splitList(a.allergies).length > 0)?.allergies)
  const chronicList = splitList(appointments.find((a) => splitList(a.chronicDiseases).length > 0)?.chronicDiseases)
  const latestComplaint = appointments.find((a) => String(a.chiefComplaint || '').trim())
  const latestVitalsAppt = appointments.find((a) => a.vitalSigns && Object.values(a.vitalSigns).some(Boolean))
  const lv = latestVitalsAppt?.vitalSigns || {}
  const latestVitals = [
    lv.bloodPressureSystolic ? `${isRtl ? 'ضغط' : 'BP'} ${lv.bloodPressureSystolic}/${lv.bloodPressureDiastolic || '--'}` : lv.bp ? `${isRtl ? 'ضغط' : 'BP'} ${lv.bp}` : '',
    lv.heartRate || lv.pulse ? `${isRtl ? 'نبض' : 'Pulse'} ${lv.heartRate || lv.pulse}` : '',
    lv.temperature || lv.temp ? `${isRtl ? 'حرارة' : 'Temp'} ${lv.temperature || lv.temp}°` : '',
    lv.weightKg || lv.weight ? `${isRtl ? 'وزن' : 'Wt'} ${lv.weightKg || lv.weight}` : '',
  ].filter(Boolean)
  const latestAppt = appointments[0]
  const genderRaw = String(latestAppt?.gender || patientData?.gender || '')
  const genderLabel = genderRaw === 'ذكر' || genderRaw === 'male' ? (isRtl ? 'ذكر' : 'Male') : genderRaw === 'أنثى' || genderRaw === 'female' ? (isRtl ? 'أنثى' : 'Female') : ''
  const patientCode = latestAppt?.patientCode || ''
  const residenceLabel = patientData.residence?.governorateNameAr
    ? isRtl
      ? `${patientData.residence.governorateNameAr} - ${patientData.residence.areaNameAr || patientData.residence.cityNameAr || ''}`
      : `${patientData.residence.governorateNameEn || patientData.residence.governorateNameAr} - ${patientData.residence.areaNameEn || patientData.residence.cityNameEn || patientData.residence.areaNameAr || ''}`
    : ''
  const initial = String(patientData.name || '?').trim().charAt(0)
  const canViewMoney = canProfileViewFinancials(clinic)
  const money = (n: number) => canViewMoney ? `${n.toLocaleString('en-US')} ${t('currency_egp', isRtl ? 'ج.م' : 'EGP')}` : '—'

  const PROFILE_TABS = [
    { id: 'overview', label: isRtl ? 'نظرة عامة' : 'Overview', icon: LayoutGrid, count: null as number | null },
    { id: 'visits', label: isRtl ? 'الزيارات' : 'Visits', icon: Clock, count: appointments.length },
    { id: 'prescriptions', label: isRtl ? 'الروشتات' : 'Prescriptions', icon: Pill, count: rxVisits.length },
    { id: 'labs', label: isRtl ? 'التحاليل والأشعة' : 'Labs & imaging', icon: FlaskConical, count: null },
    { id: 'chronic', label: isRtl ? 'الحساسية والأمراض المزمنة' : 'Allergies & chronic', icon: ShieldAlert, count: allergyList.length + chronicList.length || null },
    { id: 'invoices', label: isRtl ? 'الفواتير' : 'Invoices', icon: Receipt, count: null },
  ] as const

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-3 sm:p-5 lg:p-6 print:hidden" dir={dir}>
      {/* Patient header */}
      <section data-tour="pf-header" className="yc-dx-hero motion-enter">
        <div className="yc-dx-band p-4 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-4">
              <Link
                href={`/clinic/${slug}/admin/patients`}
                className="motion-press grid h-10 w-10 shrink-0 place-items-center self-start rounded-xl border border-white/10 bg-white/5 text-white/80 hover:bg-white/10"
                aria-label={isRtl ? 'رجوع لسجل المرضى' : 'Back to patient records'}
              >
                <ArrowRight className="h-5 w-5 ltr:rotate-180" />
              </Link>
              <div className="yc-dx-turn motion-pop !h-16 !w-16 text-2xl font-black">{initial}</div>
              <div className="min-w-0">
                <p className="text-[0.6875rem] font-bold text-white/50">{isRtl ? 'الملف الطبي' : 'Medical file'}</p>
                <h1 className="truncate text-xl font-black text-white sm:text-2xl">{patientData.name}</h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-bold text-white/65">
                  {patientData.phone && (
                    <a href={`tel:${patientData.phone}`} className="inline-flex items-center gap-1 hover:text-white">
                      <Phone className="h-3.5 w-3.5 text-[#77E7FF]" />
                      <span dir="ltr" className="font-mono">{formatPhoneForDisplay(patientData.phone)}</span>
                    </a>
                  )}
                  {(patientData.age || patientData.dob) && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-[#77E7FF]" />
                      {patientData.age ? (isRtl ? `${patientData.age} سنة` : `${patientData.age} yrs`) : patientData.dob}
                    </span>
                  )}
                  {genderLabel && <span>{genderLabel}</span>}
                  {patientCode && <span className="yc-dx-chip font-mono" data-tone="cyan" dir="ltr">#{patientCode}</span>}
                  <button
                    type="button"
                    onClick={() => {
                      setEditResidenceValue(patientData.residence)
                      if (!isReadOnly) setIsEditResidenceOpen(true)
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 hover:bg-white/10"
                  >
                    <MapPin className="h-3.5 w-3.5 text-[#77E7FF]" />
                    {residenceLabel || (isRtl ? 'أضف منطقة السكن' : 'Add residential area')}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:w-[30rem] lg:shrink-0 motion-stagger">
              {[
                { label: isRtl ? 'الزيارات' : 'Visits', value: String(appointments.length) },
                { label: isRtl ? 'آخر زيارة' : 'Last visit', value: latestAppt?.date || '—', mono: true },
                { label: isRtl ? 'الروشتات' : 'Prescriptions', value: String(rxVisits.length) },
                { label: isRtl ? 'المدفوع' : 'Paid', value: money(totalPaid) },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-2xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
                  <p className="text-[0.625rem] font-bold text-white/50">{kpi.label}</p>
                  <p className={`mt-0.5 truncate text-base font-black text-white tabular-nums ${kpi.mono ? 'font-mono text-sm' : ''}`}>{kpi.value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Safety strip: what a doctor must see before prescribing */}
        <div data-tour="pf-safety" className="yc-dx-summary">
          <div className="yc-dx-cell yc-dx-complaint" data-empty={latestComplaint ? undefined : ''}>
            <div className="yc-dx-cell-head">
              <Stethoscope />
              <span>{isRtl ? 'آخر شكوى' : 'Latest complaint'}</span>
              {latestComplaint?.date && <em>{latestComplaint.date}</em>}
            </div>
            <p className="text-sm font-bold">{latestComplaint?.chiefComplaint || (isRtl ? 'مفيش شكوى متسجلة' : 'No complaint recorded')}</p>
          </div>
          <button type="button" onClick={() => setProfileTab('chronic')} className="yc-dx-cell text-start" data-tone={allergyList.length ? 'rose' : undefined}>
            <div className="yc-dx-cell-head"><ShieldAlert /><span>{isRtl ? 'حساسية' : 'Allergies'}</span></div>
            <p className="line-clamp-2 text-sm font-bold">{allergyList.join('، ') || (isRtl ? 'مفيش' : 'None recorded')}</p>
          </button>
          <button type="button" onClick={() => setProfileTab('chronic')} className="yc-dx-cell text-start" data-tone={chronicList.length ? 'amber' : undefined}>
            <div className="yc-dx-cell-head"><Activity /><span>{isRtl ? 'أمراض مزمنة' : 'Chronic'}</span></div>
            <p className="line-clamp-2 text-sm font-bold">{chronicList.join('، ') || (isRtl ? 'مفيش' : 'None recorded')}</p>
          </button>
          <div className="yc-dx-cell">
            <div className="yc-dx-cell-head"><Activity /><span>{isRtl ? 'آخر قياسات' : 'Latest vitals'}</span></div>
            <p className="line-clamp-2 text-sm font-bold">{latestVitals.join(' · ') || (isRtl ? 'مفيش قياسات' : 'No vitals yet')}</p>
          </div>
        </div>
      </section>

      {importedFile && (importedFile.notes || importedFile.previousFileNumber) && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="text-sm font-black text-foreground">
            {isRtl ? 'من السجل القديم' : 'From the old records'}
            {importedFile.previousFileNumber && <span className="ms-2 text-xs font-bold text-muted-foreground">{isRtl ? 'رقم الملف القديم' : 'Old file number'}: <bdi>{importedFile.previousFileNumber}</bdi></span>}
          </h2>
          {importedFile.notes && <p dir="auto" className="mt-2 whitespace-pre-wrap text-sm leading-7 text-foreground">{importedFile.notes}</p>}
        </section>
      )}

      {/* Tabs */}
      <div data-tour="pf-tabs" className="yc-dx-tabs" role="tablist" aria-label={isRtl ? 'أقسام الملف' : 'File sections'}>
        {PROFILE_TABS.map((tabItem) => {
          const Icon = tabItem.icon
          const active = profileTab === tabItem.id
          return (
            <button
              key={tabItem.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-active={active ? '' : undefined}
              onClick={() => setProfileTab(tabItem.id)}
              className="yc-dx-tab motion-press"
            >
              {active && (
                <motion.span
                  layoutId="yc-pf-tab-marker"
                  className="yc-dx-tab-marker"
                  transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 40 }}
                />
              )}
              <Icon />
              <span>{tabItem.label}</span>
              {tabItem.count ? <span className="yc-dx-tab-count">{tabItem.count}</span> : null}
            </button>
          )
        })}
      </div>

      <div key={profileTab} className="space-y-5 motion-enter">
      {/* Overview: timeline */}
      {profileTab === 'overview' && (
        <div className="yc-sec p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="yc-sec-icon"><Activity /></span>
            <h3 className="text-[0.9375rem] font-black text-foreground">{isRtl ? 'الخط الزمني للزيارات' : 'Visit timeline'}</h3>
            {imagingCount > 0 && (
              <span className="ms-auto text-xs font-bold text-muted-foreground">{isRtl ? `${imagingCount} طلب أشعة/تحليل` : `${imagingCount} imaging/lab requests`}</span>
            )}
          </div>
          {appointments.length === 0 ? (
            <p className="py-8 text-center text-sm font-semibold text-muted-foreground">{isRtl ? 'مفيش زيارات متسجلة لسه.' : 'No visits recorded yet.'}</p>
          ) : (
            <div>
              {appointments.map((appt) => (
                <MedicalTimelineNode
                  key={`tl-${appt.id}`}
                  accent={appt.status === 'completed' ? 'teal' : 'blue'}
                  dateLabel={appt.date || '—'}
                  title={appt.serviceName ? tDynamic(appt.serviceName) : (isRtl ? 'كشف طبي' : 'Medical visit')}
                  subtitle={
                    appt.diagnosis
                      ? `${isRtl ? 'التشخيص:' : 'Diagnosis:'} ${appt.diagnosis}`
                      : appt.chiefComplaint
                      ? `${isRtl ? 'الشكوى:' : 'Complaint:'} ${appt.chiefComplaint}`
                      : undefined
                  }
                  badge={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setExpandedVisitId(appt.id)
                        setProfileTab('visits')
                      }}
                      className="h-7 cursor-pointer rounded-lg border-[#087CF4]/30 px-2.5 text-[0.6875rem] font-bold text-[#087CF4]"
                    >
                      {isRtl ? 'التفاصيل' : 'Details'}
                    </Button>
                  }
                >
                  <div className="flex flex-wrap gap-2 text-[0.6875rem]">
                    {Array.isArray(appt.drugs) && appt.drugs.length > 0 && (
                      <Badge className="border-0 bg-[#087CF4]/10 text-[#087CF4]">{isRtl ? `روشتة (${appt.drugs.length} أدوية)` : `Prescription (${appt.drugs.length} medicines)`}</Badge>
                    )}
                    {Array.isArray(appt.radiologyOrders) && appt.radiologyOrders.length > 0 && (
                      <Badge className="border-0 bg-[#0D9488]/10 text-[#0D9488]">{isRtl ? `أشعة/تحاليل (${appt.radiologyOrders.length})` : `Imaging/labs (${appt.radiologyOrders.length})`}</Badge>
                    )}
                    {appt.vitalSigns?.bloodPressureSystolic && (
                      <Badge variant="outline" className="font-mono">
                        BP {appt.vitalSigns.bloodPressureSystolic}/{appt.vitalSigns.bloodPressureDiastolic || '--'}
                      </Badge>
                    )}
                  </div>
                </MedicalTimelineNode>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Unified Visits Record */}
      {profileTab === 'visits' && (
      <div className="space-y-4">
        
        {appointments.length === 0 ? (
          <div className="yc-sec p-8 text-center">
            <p className="text-muted-foreground font-bold text-sm">{isRtl ? 'لا يوجد سجل تاريخي لهذا المريض.' : 'No visit history for this patient.'}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {appointments.map((appt, idx) => {
              const isExpanded = expandedVisitId === appt.id;
              
              return (
                <div key={appt.id} className={`yc-sec transition-colors duration-200 ${isExpanded ? '!border-[#087CF4]/50 shadow-md' : 'hover:!border-[#087CF4]/30'}`}>
                  
                  {/* Visit Header (Clickable) */}
                  <div 
                    onClick={() => setExpandedVisitId(isExpanded ? null : appt.id)}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-black transition-colors ${isExpanded ? 'bg-[#087CF4] text-white' : 'bg-secondary text-foreground'}`}>
                        #{appointments.length - idx}
                      </div>
                      <div>
                        <h4 className="font-bold text-base text-foreground flex items-center gap-2">
                          {appt.serviceName ? tDynamic(appt.serviceName) : (isRtl ? 'كشف طبي' : 'Medical Visit')}
                          {appt.status === 'completed' && <CheckCircle className="w-4 h-4 text-emerald-500" />}
                        </h4>
                        <p className="text-sm text-muted-foreground font-mono mt-0.5">{appt.date}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 self-end sm:self-center">
                      {appt.paymentStatus === 'paid' ? (
                        <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-bold">{isRtl ? 'دفع' : 'Paid'}{canViewMoney ? `: ${appt.servicePrice} ${t('currency_egp', 'ج.م')}` : ''}</Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-600 dark:text-amber-400 border-amber-500/20 bg-amber-500/10 font-bold">{isRtl ? 'مستحق' : 'Due'}{canViewMoney ? `: ${appt.servicePrice} ${t('currency_egp', 'ج.م')}` : ''}</Badge>
                      )}
                      {isExpanded ? <ChevronUp className="w-5 h-5 text-muted-foreground" /> : <ChevronDown className="w-5 h-5 text-muted-foreground" />}
                    </div>
                  </div>

                  {/* Visit Details (Expanded) */}
                  {isExpanded && (
                    <div className="motion-fade border-t border-border bg-secondary/20 p-5 space-y-6 rounded-b-[1.4rem]">
                      
                      {/* 0. Vital Signs Section (العلامات الحيوية) */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h5 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                            <Activity className="w-4 h-4 text-rose-500" />
                            {isRtl ? 'العلامات الحيوية (Vital Signs)' : 'Vital Signs'}
                          </h5>
                          {!isReadOnly && editingVitalsFor !== appt.id && (
                            <Button
                              variant="link"
                              onClick={() => handleOpenEditVitals(appt)}
                              className="h-auto p-0 text-xs text-primary font-bold"
                            >
                              {appt.vitalSigns ? (isRtl ? 'تعديل القياسات' : 'Edit Measurements') : (isRtl ? 'تسجيل القياسات' : 'Record Measurements')}
                            </Button>
                          )}
                        </div>

                        {editingVitalsFor === appt.id ? (
                          <div className="bg-card p-4 rounded-xl border border-border space-y-3 shadow-2xs">
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                              <div className="space-y-1">
                                <label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'ضغط الدم الانقباضي (SYS)' : 'Systolic BP (SYS)'}</label>
                                <Input
                                  value={vitalsBpSys}
                                  onChange={e => setVitalsBpSys(e.target.value)}
                                  placeholder="120"
                                  className="h-9 text-xs bg-background border-border text-foreground"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'ضغط الدم الانبساطي (DIA)' : 'Diastolic BP (DIA)'}</label>
                                <Input
                                  value={vitalsBpDia}
                                  onChange={e => setVitalsBpDia(e.target.value)}
                                  placeholder="80"
                                  className="h-9 text-xs bg-background border-border text-foreground"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'النبض (HR bpm)' : 'Pulse (HR bpm)'}</label>
                                <Input
                                  value={vitalsPulse}
                                  onChange={e => setVitalsPulse(e.target.value)}
                                  placeholder="75"
                                  className="h-9 text-xs bg-background border-border text-foreground"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'درجة الحرارة (°C)' : 'Temperature (°C)'}</label>
                                <Input
                                  value={vitalsTemp}
                                  onChange={e => setVitalsTemp(e.target.value)}
                                  placeholder="37.0"
                                  className="h-9 text-xs bg-background border-border text-foreground"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'مستوى السكر (mg/dL)' : 'Blood sugar (mg/dL)'}</label>
                                <Input
                                  value={vitalsGlucose}
                                  onChange={e => setVitalsGlucose(e.target.value)}
                                  placeholder="100"
                                  className="h-9 text-xs bg-background border-border text-foreground"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'الوزن (kg)' : 'Weight (kg)'}</label>
                                <Input
                                  value={vitalsWeight}
                                  onChange={e => setVitalsWeight(e.target.value)}
                                  placeholder="70"
                                  className="h-9 text-xs bg-background border-border text-foreground"
                                />
                              </div>
                            </div>
                            <div className="flex gap-2 pt-2 border-t border-border">
                              <Button
                                onClick={() => handleSaveVitals(appt.id)}
                                disabled={isSavingVitals}
                                className="yalla-gradient-btn text-white text-xs h-8 font-bold"
                              >
                                {isSavingVitals ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ القياسات' : 'Save Measurements')}
                              </Button>
                              <Button
                                variant="outline"
                                onClick={() => setEditingVitalsFor(null)}
                                className="text-xs h-8 font-bold border-border"
                              >
                                {isRtl ? 'إلغاء' : 'Cancel'}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="bg-card p-4 rounded-xl border border-border">
                            {appt.vitalSigns && (appt.vitalSigns.bloodPressureSystolic || appt.vitalSigns.heartRate || appt.vitalSigns.temperature || appt.vitalSigns.glucoseLevel || appt.vitalSigns.weightKg) ? (
                              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                                {(appt.vitalSigns.bloodPressureSystolic || appt.vitalSigns.bloodPressureDiastolic) && (
                                  <div className="p-2 rounded-lg bg-secondary/50 border border-border">
                                    <span className="text-[0.625rem] text-muted-foreground font-bold block">{isRtl ? 'ضغط الدم' : 'Blood Pressure'}</span>
                                    <span className="text-xs font-black text-foreground">
                                      {appt.vitalSigns.bloodPressureSystolic || '--'}/{appt.vitalSigns.bloodPressureDiastolic || '--'}
                                    </span>
                                    <span className="text-[0.5625rem] text-muted-foreground block">mmHg</span>
                                  </div>
                                )}
                                {appt.vitalSigns.heartRate && (
                                  <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/20">
                                    <span className="text-[0.625rem] text-rose-500 font-bold block">{isRtl ? 'النبض' : 'Pulse'}</span>
                                    <span className="text-xs font-black text-rose-700 dark:text-rose-400">{appt.vitalSigns.heartRate}</span>
                                    <span className="text-[0.5625rem] text-rose-400 block">bpm</span>
                                  </div>
                                )}
                                {appt.vitalSigns.temperature && (
                                  <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                                    <span className="text-[0.625rem] text-amber-500 font-bold block">{isRtl ? 'الحرارة' : 'Temperature'}</span>
                                    <span className="text-xs font-black text-amber-700 dark:text-amber-400">{appt.vitalSigns.temperature}</span>
                                    <span className="text-[0.5625rem] text-amber-400 block">°C</span>
                                  </div>
                                )}
                                {appt.vitalSigns.glucoseLevel && (
                                  <div className="p-2 rounded-lg bg-primary/10 border border-primary/20">
                                    <span className="text-[0.625rem] text-primary font-bold block">{isRtl ? 'السكر' : 'Blood Sugar'}</span>
                                    <span className="text-xs font-black text-primary">{appt.vitalSigns.glucoseLevel}</span>
                                    <span className="text-[0.5625rem] text-primary/60 block">mg/dL</span>
                                  </div>
                                )}
                                {appt.vitalSigns.weightKg && (
                                  <div className="p-2 rounded-lg bg-teal-500/10 border border-teal-500/20">
                                    <span className="text-[0.625rem] text-teal-600 dark:text-teal-400 font-bold block">{isRtl ? 'الوزن' : 'Weight'}</span>
                                    <span className="text-xs font-black text-teal-800 dark:text-teal-300">{appt.vitalSigns.weightKg}</span>
                                    <span className="text-[0.5625rem] text-teal-500 block">kg</span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground italic text-center py-2">
                                {isRtl ? 'لم يتم تسجيل علامات حيوية لهذه الزيارة بعد.' : 'No vital signs recorded for this visit yet.'}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 1. Diagnosis Section */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h5 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                            <Stethoscope className="w-4 h-4 text-primary" />
                            {isRtl ? 'التشخيص والملاحظات' : 'Diagnosis & Notes'}
                          </h5>
                          {!isReadOnly && canEditDiagnosis && editingDiagnosisFor !== appt.id && (
                            <Button variant="link" onClick={() => { setEditingDiagnosisFor(appt.id); setTempDiagnosis(appt.diagnosis || ''); }} className="h-auto p-0 text-xs text-primary font-bold">
                              {appt.diagnosis ? (isRtl ? 'تعديل التشخيص' : 'Edit Diagnosis') : (isRtl ? 'إضافة تشخيص' : 'Add Diagnosis')}
                            </Button>
                          )}
                        </div>

                        {editingDiagnosisFor === appt.id ? (
                          <div className="space-y-2">
                            <Input 
                              value={tempDiagnosis}
                              onChange={e => setTempDiagnosis(e.target.value)}
                              placeholder={(isRtl ? 'اكتب التشخيص هنا...' : 'Write the diagnosis here...')}
                              className="bg-background border-border text-foreground"
                            />
                            <div className="flex gap-2">
                              <Button onClick={() => handleSaveDiagnosis(appt.id)} className="yalla-gradient-btn text-white text-xs h-8">{isRtl ? 'حفظ' : 'Save'}</Button>
                              <Button variant="outline" onClick={() => setEditingDiagnosisFor(null)} className="text-xs h-8 border-border">{isRtl ? 'إلغاء' : 'Cancel'}</Button>
                            </div>
                          </div>
                        ) : (
                          <div className="bg-card p-4 rounded-xl border border-border text-sm text-foreground min-h-[60px]">
                            {appt.diagnosis ? appt.diagnosis : <span className="text-muted-foreground italic">{isRtl ? 'لا يوجد تشخيص مسجل لهذه الزيارة.' : 'No diagnosis recorded for this visit.'}</span>}
                          </div>
                        )}
                      </div>

                      {/* 2. Prescription Section: disabled for expired subscriptions */}
                      <div className={isReadOnly ? 'hidden' : 'space-y-3'}>
                        <div className="flex items-center justify-between">
                          <h5 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                            <Pill className="w-4 h-4 text-primary" />
                            {isRtl ? 'الروشتة الدوائية' : 'Prescription'}
                          </h5>
                          <div className="flex items-center gap-2">
                            <Link href={rxEditorHref(appt)}>
                              <Button variant="outline" size="sm" className="h-8 text-xs font-bold border-border text-primary hover:bg-primary/10">
                                {appt.drugs ? (isRtl ? 'تعديل الروشتة' : 'Edit Prescription') : (isRtl ? 'كتابة روشتة جديدة' : 'Write New Prescription')}
                              </Button>
                            </Link>
                          </div>
                        </div>

                        {appt.drugs && appt.drugs.length > 0 ? (
                          <Dialog>
                            <DialogTrigger>
                              <Button variant="outline" className="w-full h-12 bg-primary/10 border-primary/20 text-primary hover:bg-primary/20 font-bold">
                                <FileText className="w-4 h-4 me-2" />
                                {isRtl ? 'عرض الروشتة وإرسالها' : 'View & Send Prescription'}
                              </Button>
                            </DialogTrigger>
                            <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-card border border-border print:max-w-none print:w-full print:h-auto print:max-h-none print:overflow-visible print:border-none print:shadow-none print:bg-transparent print:p-0 print:m-0" dir={dir}>
                              <DialogHeader className="print:hidden">
                                <DialogTitle className="text-foreground">{isRtl ? 'الروشتة الطبية' : 'Prescription'} - {appt.date}</DialogTitle>
                              </DialogHeader>
                              <div className="flex flex-wrap items-center gap-2 mb-4 print:hidden">
                                <Button
                                  onClick={() => handlePrintRx(appt)}
                                  className="h-9 px-3.5 text-xs font-bold yalla-gradient-btn text-white rounded-xl shadow-xs"
                                >
                                  <Printer className="w-4 h-4 me-1.5" />
                                  {isRtl ? 'طباعة الروشتة A4' : 'Print A4 Prescription'}
                                </Button>
                                <Button
                                  onClick={() => handleDownloadRxPdf(appt)}
                                  disabled={downloadingApptId === appt.id}
                                  variant="outline"
                                  className="h-9 px-3.5 text-xs font-bold border-border text-foreground hover:bg-secondary rounded-xl"
                                >
                                  <Download className="w-4 h-4 me-1.5" />
                                  {downloadingApptId === appt.id ? (isRtl ? 'جاري التحميل...' : 'Downloading...') : (isRtl ? 'تحميل الروشتة PDF' : 'Download Prescription PDF')}
                                </Button>
                                {waPolicy.sectionVisible && rxWaPolicy.visible && rxWaPolicy.enabled && (
                                  rxWaPolicy.autoSend ? (
                                    <WhatsAppDeliveryBadge compact />
                                  ) : rxWaPolicy.allowManualSend ? (
                                    <WhatsAppShareButton
                                      onSend={(target) => sendWhatsAppRx(appt, target)}
                                      phone={phone}
                                      loading={sharingApptId === appt.id}
                                      label={sharingApptId === appt.id ? (isRtl ? 'جاري الفتح...' : 'Opening...') : (isRtl ? 'إرسال واتساب للمريض' : 'Send to Patient via WhatsApp')}
                                      size="sm"
                                      showPhoneBadge={false}
                                    />
                                  ) : null
                                )}
                                <Link href={rxEditorHref(appt)}>
                                  <Button variant="outline" className="h-9 px-3.5 text-xs font-bold rounded-xl border-border">
                                    {isRtl ? 'تعديل الروشتة' : 'Edit Prescription'}
                                  </Button>
                                </Link>
                              </div>
                              <div id={`rx-sheet-${appt.id}`} className="bg-white rounded-xl border border-border overflow-hidden print:overflow-visible print:border-0 print:m-0 print:p-0 print:w-[100vw] print:h-[100vh]">
                                <A4Prescription 
                                  clinic={{ ...clinic, ...prescriptionClinicDetails(clinic, branches ?? clinic?.branches, appt.branch_id || appt.branchId, appt.branchName) }}
                                  branchName={appt.branchName}
                                  patientName={patientData?.name || appt?.patientName || 'المريض'}
                                  age={patientData?.age || appt?.age || patientData?.dob || appt?.dob || ''}
                                  date={appt.date}
                                  diagnosis={appt.diagnosis}
                                  chiefComplaint={appt.chiefComplaint}
                                  followUpDate={appt.followUpDate || appt.nextVisitDate}
                                  radiologyOrders={appt.radiologyOrders || []}
                                  drugs={appt.drugs}
                                  instructions={appt.instructions}
                                  notes={appt.notes}
                                  vitalSigns={appt.vitalSigns}
                                  templateMode={appt.prescription_templateMode || appt.templateMode || (clinic?.prescriptionTemplateUrl ? 'custom' : 'standard')}
                                  topOffset={25}
                                />
                              </div>
                            </DialogContent>
                          </Dialog>
                        ) : (
                          <div className="bg-card p-4 rounded-xl border border-border text-sm text-muted-foreground italic">
                            {isRtl ? 'لم يتم صرف روشتة لهذه الزيارة.' : 'No prescription issued for this visit.'}
                          </div>
                        )}
                      </div>

                      {/* 3. Invoice & Financial Receipt Section (Dialog Modal exactly like Prescription) */}
                      <div className="space-y-3 pt-3 border-t border-border">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <h5 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                            <Receipt className="w-4 h-4 text-emerald-600" />
                            <span>{isRtl ? 'الفاتورة والإيصال المالي' : 'Invoice & Receipt'}</span>
                          </h5>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-xs text-foreground">
                              {canViewMoney ? `${resolveAppointmentFinancials(appt).netPrice} ${isRtl ? 'ج.م' : 'EGP'}` : '—'}
                            </span>
                            <Badge
                              variant="outline"
                              className={`text-[0.625rem] font-bold ${
                                resolveAppointmentFinancials(appt).effectivePaymentStatus === 'paid'
                                  ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                                  : resolveAppointmentFinancials(appt).effectivePaymentStatus === 'refunded'
                                  ? 'bg-rose-500/10 text-rose-600 border-rose-500/20'
                                  : 'bg-amber-500/10 text-amber-600 border-amber-500/20'
                              }`}
                            >
                              {resolveAppointmentFinancials(appt).effectivePaymentStatus === 'paid'
                                ? (isRtl ? 'تم السداد بالكامل' : 'Paid in full')
                                : resolveAppointmentFinancials(appt).effectivePaymentStatus === 'partial'
                                ? (isRtl ? `مدفوع جزئياً (${resolveAppointmentFinancials(appt).paidAmt})` : `Partially paid (${resolveAppointmentFinancials(appt).paidAmt})`)
                                : resolveAppointmentFinancials(appt).effectivePaymentStatus === 'refunded'
                                ? (isRtl ? 'مسترد' : 'Refunded')
                                : (isRtl ? 'غير مدفوعة / سداد نقدي' : 'Unpaid / cash payment')}
                            </Badge>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Dialog>
                            <DialogTrigger>
                              <Button
                                type="button"
                                variant="outline"
                                className="w-full h-12 bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 font-bold flex items-center justify-center gap-2 cursor-pointer transition-all hover:shadow-xs"
                              >
                                <Receipt className="w-4 h-4" />
                                <span>{isRtl ? 'عرض الفاتورة والإيصال المالي' : 'View Invoice & Receipt'}</span>
                              </Button>
                            </DialogTrigger>
                            <DialogContent
                              className="max-w-3xl max-h-[92vh] overflow-y-auto bg-card border border-border p-4 sm:p-6 rounded-3xl"
                              dir={dir}
                            >
                              <DialogHeader className="print:hidden pb-3 border-b border-border">
                                <DialogTitle className="text-foreground text-sm font-black flex items-center gap-2">
                                  <Receipt className="w-4 h-4 text-emerald-600" />
                                  <span>{isRtl ? 'فاتورة الكشف الطبي الرسمية' : 'Official Visit Invoice'} - {appt.date}</span>
                                </DialogTitle>
                              </DialogHeader>

                              <div className="pt-2">
                                <InvoiceView
                                  invoice={{
                                    invoiceNumber: appt.invoiceNumber || `INV-${appt.id.slice(0, 8).toUpperCase()}`,
                                    clinicName: clinic?.clinicName || 'العيادة الطبية',
                                    doctorName: appt.doctorName || clinic?.doctorName,
                                    branchName: appt.branchName,
                                    clinicAddress: clinic?.clinicAddress,
                                    clinicPhone: clinic?.clinicPhone,
                                    patientName: patientData?.name || appt?.patientName || 'المريض',
                                    patientPhone: phone || appt?.phone || '',
                                    date: appt.date || new Date().toISOString().split('T')[0],
                                    serviceName: appt.serviceName || 'كشف طبي',
                                    servicePrice: Number(appt.servicePrice) || 0,
                                    discount: Number(appt.discountApplied) || 0,
                                    netTotal: Number(appt.netTotal) || Number(appt.servicePrice) || 0,
                                    paymentMethod: appt.paymentMethod || 'cash',
                                    paymentStatus: resolveAppointmentFinancials(appt).effectivePaymentStatus === 'paid' ? 'paid' : 'pending',
                                    appointmentId: appt.id,
                                    queueNumber: appt.queue_number
                                  }}
                                  slug={slug}
                                />
                              </div>
                            </DialogContent>
                          </Dialog>

                          <div className="flex justify-end">
                            <a
                              href={`/clinic/${slug}/invoice/${appt.invoiceNumber || appt.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-[0.6875rem] font-bold text-muted-foreground hover:text-primary transition-colors cursor-pointer py-1"
                              title={(isRtl ? 'فتح الفاتورة الإلكترونية في صفحة مستقلة' : 'Open e-invoice in a separate page')}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>{isRtl ? 'رابط الفاتورة العامة المستقلة' : 'Public invoice link'}</span>
                            </a>
                          </div>
                        </div>
                      </div>

                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
      )}

      {/* Prescriptions Tab */}
      {profileTab === 'prescriptions' && (
        <div className="space-y-3">
          {appointments.filter((a) => Array.isArray(a.drugs) && a.drugs.length > 0).length === 0 ? (
            <div className="yc-sec p-8 text-center text-sm font-semibold text-muted-foreground">{isRtl ? 'مفيش روشتات لسه.' : 'No prescriptions yet.'}</div>
          ) : (
            appointments
              .filter((a) => Array.isArray(a.drugs) && a.drugs.length > 0)
              .map((appt) => (
                <div key={`rx-tab-${appt.id}`} className="yc-sec motion-lift flex flex-wrap items-center justify-between gap-3 p-4">
                  <button
                    type="button"
                    onClick={() => setViewRxAppt(appt)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-start cursor-pointer"
                    title={isRtl ? 'افتح الروشتة' : 'Open prescription'}
                  >
                    <span className="yc-sec-icon"><Pill /></span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-foreground">{appt.diagnosis || (appt.serviceName ? tDynamic(appt.serviceName) : (isRtl ? 'روشتة طبية' : 'Prescription'))}</p>
                      <p className="mt-0.5 text-xs font-semibold text-muted-foreground"><span className="font-mono">{appt.date}</span> • {isRtl ? `${appt.drugs.length} أدوية` : `${appt.drugs.length} medicines`}</p>
                    </div>
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" onClick={() => setViewRxAppt(appt)} className="h-8 rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold gap-1 cursor-pointer">
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'عرض' : 'View'}</span>
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => handlePrintRx(appt)} className="h-8 rounded-xl text-xs font-bold gap-1 cursor-pointer">
                      <Printer className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'طباعة A4' : 'Print A4'}</span>
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => handleDownloadRxPdf(appt)} disabled={downloadingApptId === appt.id} className="h-8 rounded-xl text-xs font-bold gap-1 cursor-pointer">
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingApptId === appt.id ? (isRtl ? 'جاري التحميل...' : 'Downloading...') : 'PDF'}</span>
                    </Button>
                  </div>
                </div>
              ))
          )}
        </div>
      )}

      {/* Chronic Conditions & Allergies Tab */}
      {profileTab === 'chronic' && (
        <div className="yc-sec p-5 space-y-4">
          <h3 className="flex items-center gap-2.5 text-[0.9375rem] font-black text-foreground">
            <span className="yc-sec-icon"><ShieldAlert /></span>
            <span>{isRtl ? 'الحساسية والأمراض المزمنة' : 'Allergies & chronic diseases'}</span>
          </h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-rose-500/5 border border-rose-500/20 p-4 space-y-2">
              <h4 className="text-xs font-black text-rose-700 dark:text-rose-300">{isRtl ? 'الحساسية' : 'Allergies'}</h4>
              {allergyList.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {allergyList.map((item: string, i: number) => (
                    <Badge key={i} className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-0 text-xs">{item}</Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{isRtl ? 'مفيش حساسية متسجلة.' : 'No allergies recorded.'}</p>
              )}
            </div>
            <div className="rounded-2xl bg-amber-500/5 border border-amber-500/20 p-4 space-y-2">
              <h4 className="text-xs font-black text-amber-700 dark:text-amber-300">{isRtl ? 'الأمراض المزمنة' : 'Chronic diseases'}</h4>
              {chronicList.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {chronicList.map((item: string, i: number) => (
                    <Badge key={i} className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-0 text-xs">{item}</Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{isRtl ? 'مفيش أمراض مزمنة متسجلة.' : 'No chronic diseases recorded.'}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Invoices Tab */}
      {profileTab === 'invoices' && (
        <div className="space-y-3">
          {appointments.length === 0 ? (
            <div className="yc-sec p-8 text-center text-sm font-semibold text-muted-foreground">{isRtl ? 'مفيش فواتير.' : 'No invoices.'}</div>
          ) : (
            appointments.map((appt) => {
              const fin = resolveAppointmentFinancials(appt)
              return (
                <div key={`inv-tab-${appt.id}`} className="yc-sec flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <p className="font-black text-sm text-foreground">{appt.serviceName ? tDynamic(appt.serviceName) : (isRtl ? 'كشف طبي' : 'Medical visit')}</p>
                    <p className="text-xs text-muted-foreground font-mono mt-0.5">{appt.date}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-black text-sm text-[#087CF4]">{money(Number(fin.netPrice || 0))}</span>
                    <Badge className={`border-0 text-xs ${fin.effectivePaymentStatus === 'paid' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                      {fin.effectivePaymentStatus === 'paid' ? (isRtl ? 'مدفوع' : 'Paid') : fin.effectivePaymentStatus === 'partial' ? (isRtl ? `جزئي (${fin.paidAmt})` : `Partial (${fin.paidAmt})`) : (isRtl ? 'مستحق' : 'Due')}
                    </Badge>
                    <Button type="button" size="sm" variant="outline" onClick={() => { setExpandedVisitId(appt.id); setProfileTab('visits') }} className="h-8 rounded-xl text-xs font-bold cursor-pointer">
                      {isRtl ? 'عرض الإيصال' : 'View receipt'}
                    </Button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      )}

      {/* Lab Orders & Results Section */}
      {(profileTab === 'overview' || profileTab === 'labs') && phone && (
      <PatientLabResultsSection
        slug={slug}
        patientPhone={phone}
        patientName={patientData?.name}
        clinic={clinic}
      />
      )}
      </div>

      {/* Read a prescription from the file */}
      <LatchedModal value={viewRxAppt} onClose={() => setViewRxAppt(null)} size="lg" mobile="fullscreen" dir={dir}>
        {(rx) => (
          <>
            <ModalHeader
              icon={<Pill />}
              title={rx.diagnosis || (isRtl ? 'روشتة طبية' : 'Prescription')}
              description={`${rx.date || ''} • ${isRtl ? `${(rx.drugs || []).length} أدوية` : `${(rx.drugs || []).length} medicines`}`}
            />
            <ModalBody className="bg-slate-100 dark:bg-slate-900">
              <A4SheetFrame>
                <div id={`rx-sheet-${rx.id}`} className="bg-white">
                  <A4Prescription
                    clinic={{ ...clinic, ...prescriptionClinicDetails(clinic, branches ?? clinic?.branches, rx.branch_id || rx.branchId, rx.branchName) }}
                    branchName={rx.branchName}
                    patientName={patientData?.name || rx?.patientName || 'المريض'}
                    age={patientData?.age || rx?.age || patientData?.dob || rx?.dob || ''}
                    date={rx.date}
                    diagnosis={rx.diagnosis}
                    chiefComplaint={rx.chiefComplaint}
                    followUpDate={rx.followUpDate || rx.nextVisitDate}
                    radiologyOrders={rx.radiologyOrders || []}
                    drugs={rx.drugs}
                    instructions={rx.instructions}
                    notes={rx.notes}
                    vitalSigns={rx.vitalSigns}
                    templateMode={rx.prescription_templateMode || rx.templateMode || (clinic?.prescriptionTemplateUrl ? 'custom' : 'standard')}
                    topOffset={25}
                  />
                </div>
              </A4SheetFrame>
            </ModalBody>
            <ModalFooter>
              <Button type="button" variant="outline" onClick={() => handleDownloadRxPdf(rx)} disabled={downloadingApptId === rx.id} className="h-9 rounded-xl text-xs font-bold gap-1.5">
                <Download className="w-4 h-4" />
                <span>{downloadingApptId === rx.id ? (isRtl ? 'جاري التحميل...' : 'Downloading...') : 'PDF'}</span>
              </Button>
              <Button type="button" data-primary onClick={() => handlePrintRx(rx)} className="h-9 rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold gap-1.5">
                <Printer className="w-4 h-4" />
                <span>{isRtl ? 'طباعة A4' : 'Print A4'}</span>
              </Button>
            </ModalFooter>
          </>
        )}
      </LatchedModal>

      {/* Off-screen sheet for PDF downloads started outside the visit dialog */}
      {offscreenRxAppt && (
        <div aria-hidden className="pointer-events-none fixed top-0 -left-[10000px] w-[794px]">
          <div id={`rx-sheet-${offscreenRxAppt.id}`} className="bg-white">
            <A4Prescription
              clinic={{ ...clinic, ...prescriptionClinicDetails(clinic, branches ?? clinic?.branches, offscreenRxAppt.branch_id || offscreenRxAppt.branchId, offscreenRxAppt.branchName) }}
              branchName={offscreenRxAppt.branchName}
              patientName={patientData?.name || offscreenRxAppt?.patientName || 'المريض'}
              age={patientData?.age || offscreenRxAppt?.age || patientData?.dob || offscreenRxAppt?.dob || ''}
              date={offscreenRxAppt.date}
              diagnosis={offscreenRxAppt.diagnosis}
              chiefComplaint={offscreenRxAppt.chiefComplaint}
              followUpDate={offscreenRxAppt.followUpDate || offscreenRxAppt.nextVisitDate}
              radiologyOrders={offscreenRxAppt.radiologyOrders || []}
              drugs={offscreenRxAppt.drugs}
              instructions={offscreenRxAppt.instructions}
              notes={offscreenRxAppt.notes}
              vitalSigns={offscreenRxAppt.vitalSigns}
              templateMode={offscreenRxAppt.prescription_templateMode || offscreenRxAppt.templateMode || (clinic?.prescriptionTemplateUrl ? 'custom' : 'standard')}
              topOffset={25}
            />
          </div>
        </div>
      )}

      {/* Quick Modal: Complete / Edit Patient Residence */}
      <Dialog open={!isReadOnly && isEditResidenceOpen} onOpenChange={setIsEditResidenceOpen}>
        <DialogContent className="sm:max-w-lg bg-card border border-border" dir={dir}>
          <DialogHeader>
            <DialogTitle className="text-base font-black flex items-center gap-2">
              <MapPin className="w-5 h-5 text-primary" />
              <span>{isRtl ? 'استكمال وتعديل منطقة السكن للمريض' : 'Complete / edit patient\'s residential area'}</span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="p-3 rounded-2xl bg-secondary/40 border border-border/80 text-xs">
              <p className="font-bold text-foreground">{patientData.name}</p>
              <p className="text-muted-foreground font-mono mt-0.5" dir="ltr">{formatPhoneForDisplay(phone)}</p>
            </div>

            <ResidentialAreaSelector
              value={editResidenceValue}
              onChange={setEditResidenceValue}
              showLocationButton={false}
              compact={false}
              defaultSource="staff_override"
            />

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsEditResidenceOpen(false)}
                className="rounded-xl"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button
                type="button"
                onClick={handleSaveProfileResidence}
                disabled={isSavingResidence}
                className="yalla-gradient-btn text-white rounded-xl"
              >
                {isSavingResidence ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ منطقة السكن' : 'Save Residential Area')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>



    </div>
  )
}
