'use client'

import { getReferralDeviceId } from '@/lib/referrals/device'
import React, { useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Loader2,
  LocateFixed,
  MapPin,
  MessageCircle,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { submitFreeTrialRequest } from '@/lib/landing-service'
import {
  TRIAL_PHOTO_FOLDER,
  googleMapsLinkFromCoords,
  isGoogleMapsLink,
} from '@/lib/landing-config'
import {
  CUSTOM_AREA_ID,
  EGYPT_GOVERNORATES,
  findAreaById,
  matchCoordinatesToEgyptArea,
} from '@/data/egyptGeographicData'
import { MAX_RAW_IMAGE_BYTES, optimizeImageForUpload } from '@/lib/imageCompression'
import { MAX_IMAGE_SIZE_BYTES } from '@/lib/profilePhoto'
import { useLanguage } from '@/context/LanguageContext'

type PhotoSlot = 'doctor' | 'branch'

interface PhotoState {
  url: string
  preview: string
  uploading: boolean
  error: string
}

const EMPTY_PHOTO: PhotoState = { url: '', preview: '', uploading: false, error: '' }

/**
 * Form state lives in the parent (landing page or standalone /join page) so a
 * doctor who closes the modal by mistake does not lose typed data or photos.
 */
export function useTrialRequestFormState() {
  const [doctorName, setDoctorName] = useState('')
  const [clinicName, setClinicName] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [governorateId, setGovernorateId] = useState('')
  const [areaId, setAreaId] = useState('')
  const [customArea, setCustomArea] = useState('')
  const [address, setAddress] = useState('')
  const [mapsLink, setMapsLink] = useState('')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [expectedPatientsPerDay, setExpectedPatientsPerDay] = useState('')
  const [wantsTraining, setWantsTraining] = useState(false)
  const [wantsDataTransfer, setWantsDataTransfer] = useState(false)
  const [notes, setNotes] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [doctorPhoto, setDoctorPhoto] = useState<PhotoState>(EMPTY_PHOTO)
  const [branchPhoto, setBranchPhoto] = useState<PhotoState>(EMPTY_PHOTO)
  const [success, setSuccess] = useState(false)
  const [requestNumber, setRequestNumber] = useState('')

  return {
    doctorName, setDoctorName,
    clinicName, setClinicName,
    specialty, setSpecialty,
    phone, setPhone,
    email, setEmail,
    governorateId, setGovernorateId,
    areaId, setAreaId,
    customArea, setCustomArea,
    address, setAddress,
    mapsLink, setMapsLink,
    coords, setCoords,
    expectedPatientsPerDay, setExpectedPatientsPerDay,
    wantsTraining, setWantsTraining,
    wantsDataTransfer, setWantsDataTransfer,
    notes, setNotes,
    honeypot, setHoneypot,
    doctorPhoto, setDoctorPhoto,
    branchPhoto, setBranchPhoto,
    success, setSuccess,
    requestNumber, setRequestNumber,
  }
}

export type TrialRequestFormState = ReturnType<typeof useTrialRequestFormState>

interface TrialRequestFormProps {
  form: TrialRequestFormState
  whatsappUrl: string
  selectedPlanName?: string
  onClearPlan?: () => void
  /** Cancel / close handler. Hidden when not provided (standalone page). */
  onClose?: () => void
  /** Referral invite token when the form is opened from /i/{token}. */
  referralToken?: string
}

const inputBase =
  'w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border text-xs text-slate-900 dark:text-white transition-all'
const inputNormal = 'border-slate-200 dark:border-slate-700 focus:border-sky-500'
const inputError = 'border-rose-500 ring-2 ring-rose-500/20'
const labelClass = 'block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1'

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p className="text-[0.6875rem] font-bold text-rose-500 mt-1 flex items-center gap-1">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{message}</span>
    </p>
  )
}

async function uploadTrialPhoto(file: File, slot: PhotoSlot): Promise<string> {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('folder', TRIAL_PHOTO_FOLDER)
  formData.append('slot', slot)
  const res = await fetch('/api/media/upload', {
    method: 'POST',
    credentials: 'same-origin',
    body: formData,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.url) {
    const err: any = new Error(data?.error || 'UPLOAD_FAILED')
    err.code = data?.code
    throw err
  }
  return String(data.url)
}

export function TrialRequestForm({
  form,
  whatsappUrl,
  selectedPlanName,
  onClearPlan,
  onClose,
  referralToken,
}: TrialRequestFormProps) {
  const { isRtl } = useLanguage()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [locating, setLocating] = useState(false)
  const [locationNotice, setLocationNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)

  const doctorNameInputRef = useRef<HTMLInputElement>(null)
  const clinicNameInputRef = useRef<HTMLInputElement>(null)
  const specialtyInputRef = useRef<HTMLInputElement>(null)
  const phoneInputRef = useRef<HTMLInputElement>(null)
  const emailInputRef = useRef<HTMLInputElement>(null)
  const mapsLinkInputRef = useRef<HTMLInputElement>(null)
  const doctorPhotoInputRef = useRef<HTMLInputElement>(null)
  const branchPhotoInputRef = useRef<HTMLInputElement>(null)

  const governorate = useMemo(
    () => EGYPT_GOVERNORATES.find((g) => g.id === form.governorateId) || null,
    [form.governorateId],
  )

  const clearError = (key: string) => {
    if (fieldErrors[key]) setFieldErrors((prev) => ({ ...prev, [key]: '' }))
  }

  const inputClass = (key: string) => `${inputBase} ${fieldErrors[key] ? inputError : inputNormal}`

  // ---------------------------------------------------------------- photos
  const handlePhotoSelected = async (slot: PhotoSlot, file: File | undefined) => {
    const setPhoto = slot === 'doctor' ? form.setDoctorPhoto : form.setBranchPhoto
    if (!file) return
    if (!/^image\//i.test(file.type || '') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || '')) {
      setPhoto({ ...EMPTY_PHOTO, error: isRtl ? 'اختار ملف صورة (JPG أو PNG أو WebP)' : 'Choose an image file (JPG, PNG or WebP)' })
      return
    }
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      setPhoto({ ...EMPTY_PHOTO, error: isRtl ? 'الصورة كبيرة جداً، اختار صورة أصغر من 25 ميجا' : 'The image is too large; choose one under 25 MB' })
      return
    }

    const previous = slot === 'doctor' ? form.doctorPhoto : form.branchPhoto
    if (previous.preview) URL.revokeObjectURL(previous.preview)
    const preview = URL.createObjectURL(file)
    setPhoto({ url: '', preview, uploading: true, error: '' })

    try {
      const optimized = await optimizeImageForUpload(file, {
        maxDimension: slot === 'doctor' ? 1000 : 1600,
        quality: 0.82,
      })
      if (optimized.file.size > MAX_IMAGE_SIZE_BYTES) {
        throw Object.assign(new Error('TOO_LARGE'), { code: 'FILE_TOO_LARGE' })
      }
      const url = await uploadTrialPhoto(optimized.file, slot)
      setPhoto({ url, preview, uploading: false, error: '' })
    } catch (err: any) {
      const message =
        err?.message === 'IMAGE_DECODE_FAILED'
          ? (isRtl ? 'المتصفح مش قادر يقرأ الصورة دي، جرّب صورة JPG أو PNG' : 'This browser cannot read the image; try a JPG or PNG')
          : err?.code === 'FILE_TOO_LARGE'
            ? (isRtl ? 'حجم الصورة بعد الضغط أكبر من 2 ميجا، اختار صورة أصغر' : 'The image is still over 2 MB after compression; choose a smaller one')
            : err?.code === 'RATE_LIMITED'
              ? (isRtl ? 'استنى ثواني قليلة وارفع الصورة تاني' : 'Wait a few seconds and upload again')
              : (isRtl ? 'تعذر رفع الصورة، حاول مرة أخرى' : 'Could not upload the image. Please try again.')
      setPhoto({ url: '', preview, uploading: false, error: message })
    }
  }

  const removePhoto = (slot: PhotoSlot) => {
    const current = slot === 'doctor' ? form.doctorPhoto : form.branchPhoto
    if (current.preview) URL.revokeObjectURL(current.preview)
    ;(slot === 'doctor' ? form.setDoctorPhoto : form.setBranchPhoto)(EMPTY_PHOTO)
    const input = slot === 'doctor' ? doctorPhotoInputRef.current : branchPhotoInputRef.current
    if (input) input.value = ''
  }

  const renderPhotoPicker = (slot: PhotoSlot) => {
    const photo = slot === 'doctor' ? form.doctorPhoto : form.branchPhoto
    const inputRef = slot === 'doctor' ? doctorPhotoInputRef : branchPhotoInputRef
    const title =
      slot === 'doctor'
        ? (isRtl ? 'صورة الطبيب' : 'Doctor photo')
        : (isRtl ? 'صورة فرع العيادة' : 'Branch photo')
    const hint =
      slot === 'doctor'
        ? (isRtl ? 'هتظهر في صفحة العيادة' : 'Shown on your clinic page')
        : (isRtl ? 'واجهة أو استقبال العيادة' : 'Clinic front or reception')
    const Icon = slot === 'doctor' ? Camera : ImagePlus

    return (
      <div>
        <label className={labelClass}>
          {title} <span className="text-slate-400 font-medium">({isRtl ? 'اختياري' : 'optional'})</span>
        </label>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => void handlePhotoSelected(slot, e.target.files?.[0])}
        />
        <div
          className={`relative h-28 rounded-2xl border-2 border-dashed overflow-hidden transition-colors ${
            photo.error
              ? 'border-rose-300 bg-rose-50/60 dark:border-rose-800 dark:bg-rose-950/30'
              : photo.url
                ? 'border-emerald-300 dark:border-emerald-800'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-sky-400'
          }`}
        >
          {photo.preview ? (
            <>
              <img
                src={photo.preview}
                alt={title}
                className={`w-full h-full ${slot === 'doctor' ? 'object-cover object-top' : 'object-cover'}`}
              />
              {photo.uploading && (
                <div className="absolute inset-0 bg-white/70 dark:bg-slate-900/70 flex items-center justify-center gap-1.5 text-[0.6875rem] font-bold text-sky-700 dark:text-sky-300">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isRtl ? 'جاري ضغط ورفع الصورة...' : 'Compressing and uploading...'}</span>
                </div>
              )}
              {photo.url && !photo.uploading && (
                <span className="absolute bottom-1.5 start-1.5 px-2 py-0.5 rounded-full bg-emerald-500 text-white text-[0.625rem] font-bold flex items-center gap-1 shadow">
                  <CheckCircle2 className="w-3 h-3" />
                  {isRtl ? 'تم الرفع' : 'Uploaded'}
                </span>
              )}
              <div className="absolute top-1.5 end-1.5 flex gap-1">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={photo.uploading}
                  className="px-2 py-1 rounded-lg bg-white/90 dark:bg-slate-900/90 text-[0.625rem] font-bold text-slate-700 dark:text-slate-200 shadow disabled:opacity-50"
                >
                  {isRtl ? 'تغيير' : 'Change'}
                </button>
                <button
                  type="button"
                  onClick={() => removePhoto(slot)}
                  disabled={photo.uploading}
                  aria-label={isRtl ? 'حذف الصورة' : 'Remove photo'}
                  className="w-6 h-6 rounded-lg bg-white/90 dark:bg-slate-900/90 text-rose-500 flex items-center justify-center shadow disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-500 dark:text-slate-400 cursor-pointer"
            >
              <Icon className="w-6 h-6 text-sky-500" />
              <span className="text-[0.6875rem] font-bold">{isRtl ? 'اضغط لاختيار صورة' : 'Tap to choose a photo'}</span>
              <span className="text-[0.625rem]">{hint}</span>
            </button>
          )}
        </div>
        <FieldError message={photo.error || fieldErrors[slot === 'doctor' ? 'doctorPhotoUrl' : 'branchPhotoUrl']} />
      </div>
    )
  }

  // -------------------------------------------------------------- location
  const applyCoords = (lat: number, lng: number) => {
    form.setCoords({ lat, lng })
    form.setMapsLink(googleMapsLinkFromCoords(lat, lng))
    clearError('mapsLink')
    const match = matchCoordinatesToEgyptArea(lat, lng)
    if (match && match.confidence !== 'low') {
      form.setGovernorateId(match.governorate.id)
      form.setAreaId(match.area.id)
      form.setCustomArea('')
      setLocationNotice({
        tone: 'ok',
        text: isRtl
          ? `تم تحديد الموقع: ${match.governorate.nameAr} - ${match.area.nameAr}. راجع المحافظة والمنطقة لو محتاجة تعديل.`
          : `Location detected: ${match.governorate.nameEn} - ${match.area.nameEn}. Check the governorate and area.`,
      })
    } else {
      setLocationNotice({
        tone: 'ok',
        text: isRtl
          ? 'تم تحديد الموقع على الخريطة. اختار المحافظة والمنطقة من القائمة.'
          : 'Location pinned on the map. Choose the governorate and area from the list.',
      })
    }
  }

  const detectLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationNotice({
        tone: 'warn',
        text: isRtl ? 'المتصفح ده مش بيدعم تحديد الموقع. الصق رابط اللوكيشن من جوجل ماب.' : 'This browser cannot detect location. Paste your Google Maps link instead.',
      })
      return
    }
    setLocating(true)
    setLocationNotice(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false)
        applyCoords(pos.coords.latitude, pos.coords.longitude)
      },
      (err) => {
        setLocating(false)
        const denied = err.code === err.PERMISSION_DENIED
        setLocationNotice({
          tone: 'warn',
          text: denied
            ? (isRtl
                ? 'محتاجين إذن الوصول للموقع. اسمح بالموقع من إعدادات المتصفح أو الصق رابط اللوكيشن من جوجل ماب.'
                : 'Location permission is needed. Allow it in your browser settings or paste your Google Maps link.')
            : (isRtl
                ? 'تعذر تحديد الموقع حالياً. اتأكد إن الـ GPS شغال وجرب تاني، أو الصق رابط اللوكيشن.'
                : 'Could not detect your location. Make sure GPS is on and try again, or paste the link.'),
        })
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    )
  }

  // ---------------------------------------------------------------- submit
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFieldErrors({})

    const clientErrors: Record<string, string> = {}
    if (!form.doctorName.trim() || form.doctorName.trim().length < 2) {
      clientErrors.doctorName = isRtl ? 'اسم الطبيب يجب أن يتكون من حرفين على الأقل' : "The doctor's name must be at least 2 characters"
    }
    if (!form.clinicName.trim() || form.clinicName.trim().length < 2) {
      clientErrors.clinicName = isRtl ? 'اسم العيادة يجب أن يتكون من حرفين على الأقل' : 'The clinic name must be at least 2 characters'
    }
    if (!form.phone.trim()) {
      clientErrors.phone = isRtl ? 'رقم الهاتف مطلوب' : 'Phone number is required'
    }
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      clientErrors.email = isRtl ? 'يرجى إدخال بريد إلكتروني صحيح (مثال: doctor@example.com)' : 'Please enter a valid email (e.g. doctor@example.com)'
    }
    const link = form.mapsLink.trim()
    if (link && !isGoogleMapsLink(link)) {
      clientErrors.mapsLink = isRtl ? 'الصق رابط من Google Maps (يبدأ بـ https)' : 'Paste a Google Maps link (starting with https)'
    }

    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors)
      if (clientErrors.doctorName) doctorNameInputRef.current?.focus()
      else if (clientErrors.clinicName) clinicNameInputRef.current?.focus()
      else if (clientErrors.phone) phoneInputRef.current?.focus()
      else if (clientErrors.email) emailInputRef.current?.focus()
      else if (clientErrors.mapsLink) mapsLinkInputRef.current?.focus()
      toast.error(isRtl ? 'يرجى مراجعة الحقول المحددة وتصحيح البيانات' : 'Please review the highlighted fields')
      return
    }
    if (form.doctorPhoto.uploading || form.branchPhoto.uploading) {
      toast.error(isRtl ? 'استنى لحد ما رفع الصور يخلص' : 'Please wait for the photos to finish uploading')
      return
    }

    const isCustomArea = form.areaId === CUSTOM_AREA_ID
    const area = form.areaId && !isCustomArea ? findAreaById(form.areaId)?.area : null
    const cityValue = isCustomArea ? form.customArea.trim() : area?.nameAr || ''
    const coordsMatchLink = form.coords && link === googleMapsLinkFromCoords(form.coords.lat, form.coords.lng)

    setIsSubmitting(true)
    try {
      const response = await submitFreeTrialRequest({
        ...(referralToken ? { referralToken, deviceId: getReferralDeviceId() } : {}),
        doctorName: form.doctorName.trim(),
        clinicName: form.clinicName.trim(),
        specialty: form.specialty.trim() || 'طب عام',
        phone: form.phone.trim(),
        email: form.email.trim(),
        governorate: governorate?.nameAr || '',
        governorateId: governorate?.id || '',
        city: cityValue,
        areaId: area?.id || '',
        address: form.address.trim(),
        mapsLink: link,
        latitude: coordsMatchLink ? form.coords!.lat : null,
        longitude: coordsMatchLink ? form.coords!.lng : null,
        doctorPhotoUrl: form.doctorPhoto.url,
        branchPhotoUrl: form.branchPhoto.url,
        expectedPatientsPerDay: form.expectedPatientsPerDay.trim(),
        wantsTraining: form.wantsTraining,
        wantsDataTransfer: form.wantsDataTransfer,
        notes: (selectedPlanName ? `[الباقة المطلوبة: ${selectedPlanName}] ` : '') + form.notes.trim(),
        website: form.honeypot,
      })

      if (response?.requestNumber) form.setRequestNumber(response.requestNumber)
      form.setSuccess(true)
      toast.success(isRtl ? 'تم تسجيل طلب التجربة بنجاح!' : 'Trial request submitted!')
    } catch (err: any) {
      if (err?.fieldErrors && typeof err.fieldErrors === 'object' && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors)
        if (err.fieldErrors.doctorName) doctorNameInputRef.current?.focus()
        else if (err.fieldErrors.clinicName) clinicNameInputRef.current?.focus()
        else if (err.fieldErrors.specialty) specialtyInputRef.current?.focus()
        else if (err.fieldErrors.phone) phoneInputRef.current?.focus()
        else if (err.fieldErrors.email) emailInputRef.current?.focus()
        else if (err.fieldErrors.mapsLink) mapsLinkInputRef.current?.focus()
        toast.error(err.message || (isRtl ? 'يرجى مراجعة الحقول المحددة وتصحيح البيانات' : 'Please review the highlighted fields'))
      } else {
        toast.error(err?.message || (isRtl ? 'تعذر إرسال الطلب، يرجى المحاولة ثانيةً' : 'Could not send the request. Please try again.'))
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  // --------------------------------------------------------------- success
  if (form.success) {
    return (
      <div className="py-6 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-sm">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h4 className="font-black text-lg text-slate-900 dark:text-white">
          {isRtl ? 'تم استلام طلب تسجيل عيادتك بنجاح!' : 'Your clinic registration request was received!'}
        </h4>

        {form.requestNumber && (
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-sky-50 dark:bg-sky-950/70 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-mono shadow-xs">
            <span className="font-sans font-bold">{isRtl ? 'رقم الطلب المرجعي:' : 'Reference number:'}</span>
            <span className="font-black text-sm tracking-wider">{form.requestNumber}</span>
          </div>
        )}

        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
          {isRtl
            ? 'سيتواصل معك فريق Yalla Clinic لمراجعة التفاصيل وتجهيز بيانات الدخول ولوحة تحكم العيادة مباشرة.'
            : 'The Yalla Clinic team will contact you to review the details and set up your login and clinic dashboard.'}
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-2">
          <a
            href={`${whatsappUrl}?text=${encodeURIComponent(
              isRtl
                ? `مرحبًا، سجلت طلب تسجيل عيادة في يلا كلينك (رقم الطلب: ${form.requestNumber || 'جديد'}) باسم د. ${form.doctorName} لعيادة ${form.clinicName}.`
                : `Hello, I submitted a clinic registration request on Yalla Clinic (request no.: ${form.requestNumber || 'new'}) for Dr. ${form.doctorName}, ${form.clinicName}.`,
            )}`}
            target="_blank"
            rel="noreferrer"
            className="flex-1 py-3 rounded-xl bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm hover:bg-emerald-600 transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{isRtl ? 'متابعة مع المبيعات على واتساب فوراً' : 'Follow up with sales on WhatsApp now'}</span>
          </a>
          {onClose && (
            <button
              type="button"
              onClick={() => {
                onClose()
                form.setSuccess(false)
                form.setRequestNumber('')
              }}
              className="py-3 px-5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              {isRtl ? 'إغلاق' : 'Close'}
            </button>
          )}
        </div>
      </div>
    )
  }

  // ------------------------------------------------------------------ form
  return (
    <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
      {selectedPlanName && (
        <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-xs font-bold text-sky-700 dark:text-sky-300 flex items-center justify-between">
          <span>{isRtl ? 'الباقة المختارة:' : 'Selected plan:'} {selectedPlanName}</span>
          {onClearPlan && (
            <button
              type="button"
              onClick={onClearPlan}
              className="text-[0.625rem] text-slate-400 hover:text-rose-500 underline"
            >
              {isRtl ? 'تغيير' : 'Change'}
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>
            {isRtl ? 'اسم الطبيب' : 'Doctor name'} <span className="text-rose-500">*</span>
          </label>
          <input
            ref={doctorNameInputRef}
            type="text"
            required
            autoComplete="name"
            value={form.doctorName}
            onChange={(e) => {
              form.setDoctorName(e.target.value)
              clearError('doctorName')
            }}
            placeholder={isRtl ? 'د. محمد علي' : 'Dr. Mohamed Ali'}
            className={inputClass('doctorName')}
          />
          <FieldError message={fieldErrors.doctorName} />
        </div>

        <div>
          <label className={labelClass}>
            {isRtl ? 'اسم العيادة / المركز' : 'Clinic / center name'} <span className="text-rose-500">*</span>
          </label>
          <input
            ref={clinicNameInputRef}
            type="text"
            required
            autoComplete="organization"
            value={form.clinicName}
            onChange={(e) => {
              form.setClinicName(e.target.value)
              clearError('clinicName')
            }}
            placeholder={isRtl ? 'عيادة الشفاء التخصصية' : 'Al-Shifa Specialty Clinic'}
            className={inputClass('clinicName')}
          />
          <FieldError message={fieldErrors.clinicName} />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>{isRtl ? 'التخصص الطبي' : 'Specialty'}</label>
          <input
            ref={specialtyInputRef}
            type="text"
            value={form.specialty}
            onChange={(e) => {
              form.setSpecialty(e.target.value)
              clearError('specialty')
            }}
            placeholder={isRtl ? 'باطنة / أطفال / عظام...' : 'Internal medicine / Pediatrics / Orthopedics...'}
            className={inputClass('specialty')}
          />
          <FieldError message={fieldErrors.specialty} />
        </div>

        <div>
          <label className={labelClass}>
            {isRtl ? 'رقم الهاتف (واتساب)' : 'Phone number (WhatsApp)'} <span className="text-rose-500">*</span>
          </label>
          <input
            ref={phoneInputRef}
            type="tel"
            required
            autoComplete="tel"
            value={form.phone}
            onChange={(e) => {
              form.setPhone(e.target.value)
              clearError('phone')
            }}
            placeholder="010XXXXXXXX"
            className={inputClass('phone')}
            dir="ltr"
          />
          <FieldError message={fieldErrors.phone} />
        </div>
      </div>

      <div>
        <label className={labelClass}>
          {isRtl ? 'البريد الإلكتروني' : 'Email'} <span className="text-rose-500">*</span>
        </label>
        <input
          ref={emailInputRef}
          type="email"
          required
          autoComplete="email"
          value={form.email}
          onChange={(e) => {
            form.setEmail(e.target.value)
            clearError('email')
          }}
          placeholder="doctor@example.com"
          className={inputClass('email')}
          dir="ltr"
        />
        <FieldError message={fieldErrors.email} />
      </div>

      {/* Photos shown on the clinic's public page */}
      <div className="grid grid-cols-2 gap-3">
        {renderPhotoPicker('doctor')}
        {renderPhotoPicker('branch')}
      </div>

      {/* Clinic location */}
      <div className="p-3 rounded-2xl border border-sky-100 dark:border-slate-700 bg-sky-50/50 dark:bg-slate-800/40 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-slate-100">
            <MapPin className="w-4 h-4 text-sky-600" />
            <span>{isRtl ? 'موقع العيادة' : 'Clinic location'}</span>
          </div>
          <button
            type="button"
            onClick={detectLocation}
            disabled={locating}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 font-bold text-xs shadow-xs hover:bg-sky-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {locating ? <Loader2 className="w-4 h-4 animate-spin" /> : <LocateFixed className="w-4 h-4" />}
            <span>
              {locating
                ? (isRtl ? 'جاري تحديد الموقع...' : 'Detecting location...')
                : (isRtl ? 'حدد موقعي تلقائياً من جوجل' : 'Detect my location (Google Maps)')}
            </span>
          </button>
        </div>
        <p className="text-[0.625rem] text-slate-500 dark:text-slate-400 -mt-1">
          {isRtl
            ? 'اضغط الزرار وأنت موجود في العيادة عشان يتحدد مكانها بالظبط، أو الصق رابط اللوكيشن من جوجل ماب.'
            : 'Press the button while you are at the clinic to pin it exactly, or paste the Google Maps link.'}
        </p>

        {locationNotice && (
          <p
            className={`text-[0.6875rem] font-bold flex items-start gap-1 ${
              locationNotice.tone === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
            }`}
            role="status"
          >
            {locationNotice.tone === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-px" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />}
            <span>{locationNotice.text}</span>
          </p>
        )}

        <div>
          <label className={labelClass}>{isRtl ? 'رابط اللوكيشن على جوجل ماب' : 'Google Maps link'}</label>
          <div className="flex items-center gap-2">
            <input
              ref={mapsLinkInputRef}
              type="url"
              inputMode="url"
              value={form.mapsLink}
              onChange={(e) => {
                form.setMapsLink(e.target.value)
                clearError('mapsLink')
              }}
              placeholder="https://maps.app.goo.gl/..."
              className={inputClass('mapsLink')}
              dir="ltr"
            />
            {form.mapsLink && isGoogleMapsLink(form.mapsLink.trim()) && (
              <a
                href={form.mapsLink.trim()}
                target="_blank"
                rel="noreferrer"
                aria-label={isRtl ? 'فتح على الخريطة' : 'Open on the map'}
                title={isRtl ? 'فتح على الخريطة' : 'Open on the map'}
                className="shrink-0 w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sky-600 flex items-center justify-center hover:bg-sky-50"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
          </div>
          <FieldError message={fieldErrors.mapsLink} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>{isRtl ? 'المحافظة' : 'Governorate'}</label>
            <select
              value={form.governorateId}
              onChange={(e) => {
                form.setGovernorateId(e.target.value)
                form.setAreaId('')
                form.setCustomArea('')
                clearError('governorate')
              }}
              className={`${inputClass('governorate')} cursor-pointer`}
            >
              <option value="">{isRtl ? 'اختار المحافظة' : 'Choose governorate'}</option>
              {EGYPT_GOVERNORATES.map((g) => (
                <option key={g.id} value={g.id}>
                  {isRtl ? g.nameAr : g.nameEn}
                </option>
              ))}
            </select>
            <FieldError message={fieldErrors.governorate} />
          </div>

          <div>
            <label className={labelClass}>{isRtl ? 'المنطقة أو المركز' : 'Area or district'}</label>
            <select
              value={form.areaId}
              disabled={!governorate}
              onChange={(e) => {
                form.setAreaId(e.target.value)
                if (e.target.value !== CUSTOM_AREA_ID) form.setCustomArea('')
                clearError('city')
              }}
              className={`${inputClass('city')} cursor-pointer disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <option value="">
                {governorate ? (isRtl ? 'اختار المنطقة' : 'Choose area') : (isRtl ? 'اختار المحافظة الأول' : 'Choose the governorate first')}
              </option>
              {governorate?.cities.map((c) => (
                <optgroup key={c.id} label={isRtl ? c.nameAr : c.nameEn}>
                  {c.areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {isRtl ? a.nameAr : a.nameEn}
                    </option>
                  ))}
                </optgroup>
              ))}
              {governorate && (
                <option value={CUSTOM_AREA_ID}>{isRtl ? 'منطقة أخرى (اكتبها)' : 'Other area (type it)'}</option>
              )}
            </select>
            <FieldError message={fieldErrors.city} />
          </div>
        </div>

        {form.areaId === CUSTOM_AREA_ID && (
          <input
            type="text"
            value={form.customArea}
            onChange={(e) => form.setCustomArea(e.target.value)}
            maxLength={100}
            placeholder={isRtl ? 'اكتب اسم المنطقة أو المركز' : 'Type the area or district name'}
            className={inputClass('city')}
          />
        )}

        <div>
          <label className={labelClass}>{isRtl ? 'العنوان التفصيلي' : 'Full address'}</label>
          <input
            type="text"
            value={form.address}
            onChange={(e) => form.setAddress(e.target.value)}
            placeholder={isRtl ? 'اسم الشارع أو المبنى الطبي...' : 'Street name or medical building...'}
            className={inputClass('address')}
          />
        </div>
      </div>

      <div>
        <label className={labelClass}>{isRtl ? 'الكشوفات المتوقعة يومياً' : 'Expected daily visits'}</label>
        <input
          type="text"
          value={form.expectedPatientsPerDay}
          onChange={(e) => form.setExpectedPatientsPerDay(e.target.value)}
          placeholder={isRtl ? 'مثال: 15 - 30 مريض' : 'e.g. 15 - 30 patients'}
          className={inputClass('expectedPatientsPerDay')}
        />
      </div>

      <fieldset className="space-y-2">
        <legend className={labelClass}>{isRtl ? 'محتاج مساعدة في البداية؟ (مجانًا)' : 'Need help getting started? (free)'}</legend>
        {[
          { checked: form.wantsTraining, set: form.setWantsTraining, label: isRtl ? 'درّبوا السكرتيرة على السيستم' : 'Train my receptionist' },
          { checked: form.wantsDataTransfer, set: form.setWantsDataTransfer, label: isRtl ? 'انقلوا بيانات مرضاي القدام' : 'Move my old patient records' },
        ].map((option) => (
          <label key={option.label} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <input type="checkbox" checked={option.checked} onChange={(e) => option.set(e.target.checked)} className="h-4 w-4 accent-[#087CF4]" />
            {option.label}
          </label>
        ))}
      </fieldset>

      <div>
        <label className={labelClass}>
          {isRtl ? 'ملاحظات أو متطلبات خاصة (اختياري)' : 'Notes or special requirements (optional)'}
        </label>
        <textarea
          rows={2}
          value={form.notes}
          onChange={(e) => form.setNotes(e.target.value)}
          placeholder={isRtl ? 'عدد الفروع أو متطلبات خاصة...' : 'Number of branches or special requirements...'}
          className={`${inputBase} ${inputNormal} resize-none`}
        />
      </div>

      {/* Honeypot anti-spam protection (off-screen, never autofilled) */}
      <input
        type="text"
        name="clinic_reg_notes_hp"
        value={form.honeypot}
        onChange={(e) => form.setHoneypot(e.target.value)}
        tabIndex={-1}
        autoComplete="new-password"
        aria-hidden="true"
        style={{
          position: 'absolute',
          opacity: 0,
          pointerEvents: 'none',
          left: '-9999px',
          width: '1px',
          height: '1px',
          overflow: 'hidden',
        }}
      />

      <div className="pt-2 flex items-center gap-2">
        <button
          type="submit"
          disabled={isSubmitting || form.doctorPhoto.uploading || form.branchPhoto.uploading}
          className="flex-1 py-3 rounded-xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-black text-xs shadow-md hover:opacity-95 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{isRtl ? 'جاري إرسال الطلب...' : 'Sending request...'}</span>
            </>
          ) : (
            <span>{isRtl ? 'تأكيد طلب التجربة المجانية' : 'Confirm free trial request'}</span>
          )}
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="py-3 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs"
          >
            {isRtl ? 'إلغاء' : 'Cancel'}
          </button>
        )}
      </div>
    </form>
  )
}
