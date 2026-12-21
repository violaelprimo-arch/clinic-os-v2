'use client'

import React, { useEffect, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs, addDoc } from 'firebase/firestore'
import { toast } from 'sonner'
import { Eye, EyeOff, Loader2, ArrowRight } from 'lucide-react'
import { PasswordInput } from '@/components/ui/password-input'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { PatientHeroAura, EcgPulseLine } from '@/components/clinic/patient/YallaPatientMotion'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { useLanguage } from '@/context/LanguageContext'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import {
  CountryInfo,
  DEFAULT_COUNTRY,
  validatePhoneNumber,
  getPhoneSearchVariants
} from '@/lib/countryPhoneHelper'
import { serverMessage } from '@/lib/utils'

export default function PatientLoginPage() {
  const router = useRouter()
  const params = useParams()
  const slug = (params?.slug as string) || 'zizo'
  const { isRtl, dir } = useLanguage()
  const countryLabel = (c: CountryInfo) => (isRtl ? c.nameAr : c.nameEn || c.nameAr)
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request')
  const [otpCode, setOtpCode] = useState('')
  const [newResetPassword, setNewResetPassword] = useState('')
  const [confirmResetPassword, setConfirmResetPassword] = useState('')
  const [name, setName] = useState('')
  const [age, setAge] = useState('')
  const [phone, setPhone] = useState('')
  const [selectedCountry, setSelectedCountry] = useState<CountryInfo>(DEFAULT_COUNTRY)
  const [phoneError, setPhoneError] = useState(false)
  const [phoneErrorMsg, setPhoneErrorMsg] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  // Default sign-in: username = patient code (from the booking), password = mobile number.
  const [loginWith, setLoginWith] = useState<'code' | 'password'>('code')
  const [patientCode, setPatientCode] = useState('')

  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.search).get('code')
    if (fromLink && /^\d{4,6}$/.test(fromLink)) setPatientCode(fromLink)
  }, [])

  const handleCodeLogin = async (cleanPhone: string) => {
    if (!/^\d{4,6}$/.test(patientCode)) {
      toast.error(isRtl ? 'اكتب كود المريض (٤ أرقام)' : 'Enter your 4-digit patient code')
      return
    }
    const res = await fetch('/api/patient/code-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ slug, mode: 'password', patientCode, mobile: cleanPhone }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.success) {
      toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'كود المريض أو رقم الموبايل غير صحيح' : 'Incorrect patient code or mobile number'))
      return
    }
    toast.success(isRtl ? `أهلاً ${data.patient.name || ''}` : `Welcome ${data.patient.name || ''}`)
    localStorage.setItem('patient_auth', JSON.stringify({
      phone: data.patient.phone,
      name: data.patient.name,
      age: data.patient.age,
      patientCode: data.patient.patientCode,
      clinic_id: data.patient.clinic_id,
      clinicSlug: slug,
    }))
    router.push(`/clinic/${slug}/patient`)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    try {
      // 1. Resolve clinic by slug
      const clinicRes = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
        cache: 'no-store',
      })
      const clinicResponse = await clinicRes.json().catch(() => ({}))
      if (!clinicRes.ok || !clinicResponse.clinic?.id) {
        toast.error((isRtl ? 'العيادة غير موجودة أو غير متاحة حالياً' : 'The clinic was not found or is currently unavailable'))
        setLoading(false)
        return
      }
      const clinicId = String(clinicResponse.clinic.id)
      const cleanPhone = phone.trim().replace(/\s+/g, '')

      const isValidPhone = validatePhoneNumber(cleanPhone, selectedCountry)
      if (!isValidPhone) {
        setPhoneError(true)
        setPhoneErrorMsg(isRtl ? `يرجى إدخال رقم هاتف محمول صحيح لـ ${selectedCountry.nameAr} (${selectedCountry.placeholder})` : `Please enter a valid mobile number for ${countryLabel(selectedCountry)} (${selectedCountry.placeholder})`)
        toast.error(isRtl ? `يرجى إدخال رقم هاتف محمول صحيح لـ ${selectedCountry.nameAr}` : `Please enter a valid mobile number for ${countryLabel(selectedCountry)}`)
        setLoading(false)
        return
      }
      setPhoneError(false)
      setPhoneErrorMsg('')

      if (mode === 'login' && loginWith === 'code') {
        await handleCodeLogin(cleanPhone)
        return
      }

      if (mode === 'forgot') {
        if (forgotStep === 'request') {
          const otpRes = await fetch('/api/patient/forgot-password/send-otp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slug, phone: cleanPhone }),
          })
          const otpData = await otpRes.json().catch(() => ({}))
          if (!otpRes.ok || !otpData.success) {
            toast.error(serverMessage(otpData.error, isRtl) || (isRtl ? 'تعذر إرسال كود التحقق عبر واتساب العيادة' : 'Could not send the verification code via the clinic WhatsApp'))
            setLoading(false)
            return
          }
          toast.success(serverMessage(otpData.message, isRtl) || (isRtl ? 'تم إرسال كود التحقق عبر واتساب' : 'Verification code sent via WhatsApp'))
          setForgotStep('verify')
          setLoading(false)
          return
        }

        if (!/^\d{6}$/.test(otpCode.trim())) {
          toast.error(isRtl ? 'يرجى إدخال كود التحقق المكون من 6 أرقام' : 'Please enter the 6-digit verification code')
          setLoading(false)
          return
        }
        if (!newResetPassword || newResetPassword.length < 6) {
          toast.error(isRtl ? 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل' : 'The new password must be at least 6 characters')
          setLoading(false)
          return
        }
        if (newResetPassword !== confirmResetPassword) {
          toast.error(isRtl ? 'كلمتا المرور غير متطابقتين' : 'Passwords do not match')
          setLoading(false)
          return
        }
        const verifyRes = await fetch('/api/patient/forgot-password/verify-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug,
            phone: cleanPhone,
            otp: otpCode.trim(),
            newPassword: newResetPassword,
          }),
        })
        const verifyData = await verifyRes.json().catch(() => ({}))
        if (!verifyRes.ok || !verifyData.success) {
          toast.error(serverMessage(verifyData.error, isRtl) || (isRtl ? 'كود التحقق غير صحيح' : 'Incorrect verification code'))
          setLoading(false)
          return
        }
        toast.success(serverMessage(verifyData.message, isRtl) || (isRtl ? 'تم تغيير كلمة المرور بنجاح' : 'Password changed successfully'))
        setPassword(newResetPassword)
        setOtpCode('')
        setNewResetPassword('')
        setConfirmResetPassword('')
        setForgotStep('request')
        setMode('login')
        setLoading(false)
        return
      }

      const phoneVariants = getPhoneSearchVariants(cleanPhone)

      if (mode === 'register') {
        if (!name.trim() || name.trim().length < 3) {
          toast.error((isRtl ? 'يرجى إدخال اسم المريض ثلاثي على الأقل' : 'Please enter the patient\'s full name (at least three names)'))
          setLoading(false)
          return
        }

        const ageNum = parseInt(age.trim(), 10)
        if (!age.trim() || isNaN(ageNum) || ageNum <= 0 || ageNum > 120) {
          toast.error((isRtl ? 'يرجى إدخال سن صحيح بالسنوات (بين 1 و 120) لإنشاء الملف الطبي' : 'Please enter a valid age in years (1 to 120) to create the medical record'))
          setLoading(false)
          return
        }

        if (!password || password.length < 6) {
          toast.error((isRtl ? 'كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل' : 'Password must be at least 6 characters'))
          setLoading(false)
          return
        }

        if (confirmPassword && password !== confirmPassword) {
          toast.error((isRtl ? 'كلمة المرور وتأكيد كلمة المرور غير متطابقتين' : 'Password and confirmation do not match'))
          setLoading(false)
          return
        }

        const res = await fetch('/api/patient/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug,
            name: name.trim(),
            phone: cleanPhone,
            age: age.trim(),
            password
          })
        })
        const data = await res.json()

        if (!res.ok || !data.success) {
          toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل إنشاء الحساب' : 'Failed to create the account'))
          if (res.status === 409) setMode('login')
          setLoading(false)
          return
        }

        toast.success((isRtl ? 'تم إنشاء حسابك الطبي بنجاح!' : 'Your medical account has been created!'))
        localStorage.setItem(
          'patient_auth',
          JSON.stringify({
            phone: data.patient.phone,
            name: data.patient.name,
            age: data.patient.age,
            clinic_id: data.patient.clinic_id,
            clinicSlug: slug,
            token: data.token
          })
        )
        router.push(`/clinic/${slug}/patient`)
      } else {
        // Mode: Login
        if (!password) {
          toast.error((isRtl ? 'يرجى كتابة كلمة المرور للدخول' : 'Please enter your password to sign in'))
          setLoading(false)
          return
        }

        const res = await fetch('/api/patient/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug,
            phone: cleanPhone,
            password
          })
        })
        const data = await res.json()

        if (!res.ok || !data.success) {
          toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'رقم الهاتف أو كلمة المرور غير صحيحة' : 'Incorrect phone number or password'))
          if (res.status === 404) {
            setMode('register')
          }
          setLoading(false)
          return
        }

        toast.success(isRtl ? `مرحباً بك ${data.patient.name || ''}` : `Welcome ${data.patient.name || ''}`)
        localStorage.setItem(
          'patient_auth',
          JSON.stringify({
            phone: data.patient.phone,
            name: data.patient.name,
            age: data.patient.age,
            clinic_id: data.patient.clinic_id,
            clinicSlug: slug,
            token: data.token
          })
        )
        router.push(`/clinic/${slug}/patient`)
      }
    } catch (err: any) {
      console.error('Patient login error:', err)
      toast.error((isRtl ? 'حدث خطأ أثناء تسجيل الدخول، يرجى التحقق من الاتصال والمحاولة ثانيةً' : 'An error occurred while signing in. Please check your connection and try again.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div dir={dir} className="min-h-screen relative overflow-hidden bg-[#F1F7FC] dark:bg-[#050d1a] flex items-center justify-center p-4">
      <PatientHeroAura />
      <div className="relative z-10 w-full max-w-md bg-white/95 dark:bg-[#081526]/95 backdrop-blur-md rounded-[32px] p-6 sm:p-7 shadow-2xl border border-[#087BFF]/15 dark:border-slate-800 space-y-5">
        <div className="absolute top-4 end-4">
          <LanguageToggle variant="icon" />
        </div>
        <div className="text-center space-y-1.5">
          <Link href={`/clinic/${slug}`} className="inline-block mb-1" dir="ltr">
            <ClinicLogo size="md" variant="auto" />
          </Link>
          <div className="flex justify-center opacity-75">
            <EcgPulseLine height={24} color="#0D9488" />
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-[#082544] dark:text-white">{isRtl ? 'بوابة المريض المعتمدة' : 'Patient Portal'}</h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {isRtl ? 'الاطلاع على الكشوفات والروشتات ونتائج التحاليل وتتبع الدور المباشر' : 'View past visits, prescriptions and lab results, and track your live turn'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl text-xs font-bold">
          <button
            type="button"
            onClick={() => { setMode('login'); setForgotStep('request') }}
            className={`py-2.5 rounded-xl transition-all cursor-pointer ${
              mode === 'login' ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-white shadow-sm font-extrabold' : 'text-slate-500'
            }`}
          >
            {isRtl ? 'تسجيل الدخول' : 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setForgotStep('request') }}
            className={`py-2.5 rounded-xl transition-all cursor-pointer ${
              mode === 'register' ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-white shadow-sm font-extrabold' : 'text-slate-500'
            }`}
          >
            {isRtl ? 'حساب مريض جديد' : 'New Patient Account'}
          </button>
        </div>

        {mode === 'forgot' && (
          <div className="rounded-2xl bg-[#F1F7FC] dark:bg-sky-950/30 border border-[#087BFF]/20 p-3 flex items-center justify-between text-xs">
            <span className="font-black text-[#082544] dark:text-white">{isRtl ? 'استعادة كلمة المرور عبر واتساب (OTP)' : 'Reset password via WhatsApp (OTP)'}</span>
            <button
              type="button"
              onClick={() => { setMode('login'); setForgotStep('request') }}
              className="font-bold text-[#087BFF] hover:underline cursor-pointer"
            >
              {isRtl ? 'رجوع للدخول' : 'Back to login'}
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'الاسم بالكامل *' : 'Full name *'}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={(isRtl ? 'مثال: محمد أحمد علي' : 'e.g. Mohamed Ahmed Ali')}
                  className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'السن (بالسنوات - إجباري للروشتة) *' : 'Age (years, required for prescriptions) *'}</label>
                <input
                  type="number"
                  required
                  min="1"
                  max="120"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="28"
                  className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </>
          )}

          {mode === 'login' && loginWith === 'code' && (
            <div>
              <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'اسم المستخدم (كود المريض) *' : 'Username (patient code) *'}</label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="username"
                maxLength={6}
                required
                dir="ltr"
                value={patientCode}
                onChange={(e) => setPatientCode(e.target.value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, ''))}
                placeholder="1234"
                className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center font-mono tracking-[0.35em] text-lg font-black text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <p className="mt-1 text-[0.6875rem] font-bold text-slate-500 dark:text-slate-400">
                {isRtl ? 'الكود اللي وصلك على واتساب أو ظهر لك بعد الحجز.' : 'The code you got on WhatsApp or after booking.'}
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">
              {mode === 'login' && loginWith === 'code'
                ? (isRtl ? 'كلمة السر (رقم موبايلك اللي حجزت بيه) *' : 'Password (the mobile number you booked with) *')
                : (isRtl ? 'رقم التليفون المحمول (واتساب) *' : 'Mobile number (WhatsApp) *')}
            </label>
            <PhoneInputWithCountry
              value={phone}
              onChange={(fullNumber, country, localNum) => {
                setPhone(fullNumber)
                setSelectedCountry(country)
                const valid = validatePhoneNumber(fullNumber, country)
                if (valid) {
                  setPhoneError(false)
                  setPhoneErrorMsg('')
                } else if (localNum.length >= (country.minLength || 9)) {
                  setPhoneError(true)
                  setPhoneErrorMsg(isRtl ? `يرجى إدخال رقم هاتف محمول صحيح لـ ${country.nameAr} (${country.placeholder})` : `Please enter a valid mobile number for ${countryLabel(country)} (${country.placeholder})`)
                } else {
                  setPhoneError(false)
                  setPhoneErrorMsg('')
                }
              }}
              hasError={phoneError}
              errorMessage={phoneErrorMsg}
              size="md"
            />
          </div>

          {mode === 'login' && (
            <button
              type="button"
              onClick={() => setLoginWith(loginWith === 'code' ? 'password' : 'code')}
              className="text-[0.6875rem] font-bold text-[#087BFF] hover:underline cursor-pointer"
            >
              {loginWith === 'code'
                ? (isRtl ? 'عندك حساب بكلمة سر؟ ادخل برقمك وكلمة السر' : 'Have a password account? Sign in with phone and password')
                : (isRtl ? 'ادخل بكود المريض ورقم الموبايل' : 'Sign in with patient code and mobile')}
            </button>
          )}

          {mode !== 'forgot' && !(mode === 'login' && loginWith === 'code') && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">{isRtl ? 'كلمة المرور *' : 'Password *'}</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => { setMode('forgot'); setForgotStep('request') }}
                    className="text-[0.6875rem] font-bold text-[#087BFF] hover:underline cursor-pointer"
                  >
                    {isRtl ? 'نسيت كلمة المرور؟ (OTP واتساب)' : 'Forgot password? (WhatsApp OTP)'}
                  </button>
                )}
              </div>
              <PasswordInput
                required
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          )}

          {mode === 'forgot' && forgotStep === 'verify' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'كود التحقق المرسل على واتساب (6 أرقام) *' : 'WhatsApp verification code (6 digits) *'}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  dir="ltr"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center font-mono tracking-[0.35em] text-base font-black text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'كلمة المرور الجديدة *' : 'New password *'}</label>
                <PasswordInput
                  required
                  dir="ltr"
                  value={newResetPassword}
                  onChange={(e) => setNewResetPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'تأكيد كلمة المرور الجديدة *' : 'Confirm new password *'}</label>
                <PasswordInput
                  required
                  dir="ltr"
                  value={confirmResetPassword}
                  onChange={(e) => setConfirmResetPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
              </div>
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'تأكيد كلمة المرور *' : 'Confirm password *'}</label>
              <PasswordInput
                required
                dir="ltr"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-2xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-extrabold text-sm shadow-lg hover:shadow-xl transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{isRtl ? 'جاري التحقق والمزامنة...' : 'Verifying...'}</span>
              </>
            ) : mode === 'forgot' ? (
              forgotStep === 'request' ? (isRtl ? 'إرسال كود OTP عبر واتساب العيادة' : 'Send OTP via clinic WhatsApp') : (isRtl ? 'تأكيد الكود وتغيير كلمة المرور' : 'Confirm code and change password')
            ) : mode === 'login' ? (
              (isRtl ? 'تسجيل الدخول للملف الطبي' : 'Sign In to Medical Record')
            ) : (
              (isRtl ? 'إنشاء حساب والدخول' : 'Create Account & Sign In')
            )}
          </button>

          <div className="pt-2 text-center">
            <Link
              href={`/clinic/${slug}`}
              className="text-xs font-bold text-slate-500 hover:text-sky-600 transition-colors inline-flex items-center gap-1"
            >
              <ArrowRight className="w-3.5 h-3.5 ltr:rotate-180" />
              <span>{isRtl ? 'العودة لصفحة العيادة الرئيسية' : 'Back to clinic home page'}</span>
            </Link>
          </div>

          <div className="pt-3 text-center text-[0.6875rem] text-slate-400 dark:text-slate-500 font-bold border-t border-slate-100 dark:border-slate-800">
            <span>{isRtl ? 'جميع الحقوق محفوظة 2026 YallaCodex' : 'All rights reserved 2026 YallaCodex'}</span>
          </div>
        </form>
      </div>
    </div>
  )
}
