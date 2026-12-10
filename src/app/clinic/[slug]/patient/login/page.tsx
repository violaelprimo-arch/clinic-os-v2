'use client'

import React, { useState } from 'react'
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
import {
  CountryInfo,
  DEFAULT_COUNTRY,
  validatePhoneNumber,
  getPhoneSearchVariants
} from '@/lib/countryPhoneHelper'

export default function PatientLoginPage() {
  const router = useRouter()
  const params = useParams()
  const slug = (params?.slug as string) || 'zizo'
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
        toast.error('العيادة غير موجودة أو غير متاحة حالياً')
        setLoading(false)
        return
      }
      const clinicId = String(clinicResponse.clinic.id)
      const cleanPhone = phone.trim().replace(/\s+/g, '')

      const isValidPhone = validatePhoneNumber(cleanPhone, selectedCountry)
      if (!isValidPhone) {
        setPhoneError(true)
        setPhoneErrorMsg(`يرجى إدخال رقم هاتف محمول صحيح لـ ${selectedCountry.nameAr} (${selectedCountry.placeholder})`)
        toast.error(`يرجى إدخال رقم هاتف محمول صحيح لـ ${selectedCountry.nameAr}`)
        setLoading(false)
        return
      }
      setPhoneError(false)
      setPhoneErrorMsg('')

      if (mode === 'forgot') {
        if (forgotStep === 'request') {
          const otpRes = await fetch('/api/patient/forgot-password/send-otp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slug, phone: cleanPhone }),
          })
          const otpData = await otpRes.json().catch(() => ({}))
          if (!otpRes.ok || !otpData.success) {
            toast.error(otpData.error || 'تعذر إرسال كود التحقق عبر واتساب العيادة')
            setLoading(false)
            return
          }
          toast.success(otpData.message || 'تم إرسال كود التحقق عبر واتساب')
          setForgotStep('verify')
          setLoading(false)
          return
        }

        if (!/^\d{6}$/.test(otpCode.trim())) {
          toast.error('يرجى إدخال كود التحقق المكون من 6 أرقام')
          setLoading(false)
          return
        }
        if (!newResetPassword || newResetPassword.length < 6) {
          toast.error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل')
          setLoading(false)
          return
        }
        if (newResetPassword !== confirmResetPassword) {
          toast.error('كلمتا المرور غير متطابقتين')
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
          toast.error(verifyData.error || 'كود التحقق غير صحيح')
          setLoading(false)
          return
        }
        toast.success(verifyData.message || 'تم تغيير كلمة المرور بنجاح')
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
          toast.error('يرجى إدخال اسم المريض ثلاثي على الأقل')
          setLoading(false)
          return
        }

        const ageNum = parseInt(age.trim(), 10)
        if (!age.trim() || isNaN(ageNum) || ageNum <= 0 || ageNum > 120) {
          toast.error('يرجى إدخال سن صحيح بالسنوات (بين 1 و 120) لإنشاء الملف الطبي')
          setLoading(false)
          return
        }

        if (!password || password.length < 6) {
          toast.error('كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل')
          setLoading(false)
          return
        }

        if (confirmPassword && password !== confirmPassword) {
          toast.error('كلمة المرور وتأكيد كلمة المرور غير متطابقتين')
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
          toast.error(data.error || 'فشل إنشاء الحساب')
          if (res.status === 409) setMode('login')
          setLoading(false)
          return
        }

        toast.success('تم إنشاء حسابك الطبي بنجاح!')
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
          toast.error('يرجى كتابة كلمة المرور للدخول')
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
          toast.error(data.error || 'رقم الهاتف أو كلمة المرور غير صحيحة')
          if (res.status === 404) {
            setMode('register')
          }
          setLoading(false)
          return
        }

        toast.success(`مرحباً بك ${data.patient.name || ''}`)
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
      toast.error('حدث خطأ أثناء تسجيل الدخول، يرجى التحقق من الاتصال والمحاولة ثانيةً')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div dir="rtl" className="min-h-screen relative overflow-hidden bg-[#F1F7FC] dark:bg-[#050d1a] flex items-center justify-center p-4">
      <PatientHeroAura />
      <div className="relative z-10 w-full max-w-md bg-white/95 dark:bg-[#081526]/95 backdrop-blur-md rounded-[32px] p-6 sm:p-7 shadow-2xl border border-[#087BFF]/15 dark:border-slate-800 space-y-5">
        <div className="text-center space-y-1.5">
          <Link href={`/clinic/${slug}`} className="inline-block mb-1" dir="ltr">
            <ClinicLogo size="md" variant="auto" />
          </Link>
          <div className="flex justify-center opacity-75">
            <EcgPulseLine height={24} color="#0D9488" />
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-[#082544] dark:text-white">بوابة المريض المعتمدة</h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            الاطلاع على الكشوفات والروشتات ونتائج التحاليل وتتبع الدور المباشر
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
            تسجيل الدخول
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setForgotStep('request') }}
            className={`py-2.5 rounded-xl transition-all cursor-pointer ${
              mode === 'register' ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-white shadow-sm font-extrabold' : 'text-slate-500'
            }`}
          >
            حساب مريض جديد
          </button>
        </div>

        {mode === 'forgot' && (
          <div className="rounded-2xl bg-[#F1F7FC] dark:bg-sky-950/30 border border-[#087BFF]/20 p-3 flex items-center justify-between text-xs">
            <span className="font-black text-[#082544] dark:text-white">استعادة كلمة المرور عبر واتساب (OTP)</span>
            <button
              type="button"
              onClick={() => { setMode('login'); setForgotStep('request') }}
              className="font-bold text-[#087BFF] hover:underline cursor-pointer"
            >
              رجوع للدخول
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">الاسم بالكامل *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: محمد أحمد علي"
                  className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">السن (بالسنوات - إجباري للروشتة) *</label>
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

          <div>
            <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">رقم التليفون المحمول (واتساب) *</label>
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
                  setPhoneErrorMsg(`يرجى إدخال رقم هاتف محمول صحيح لـ ${country.nameAr} (${country.placeholder})`)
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

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">كلمة المرور *</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => { setMode('forgot'); setForgotStep('request') }}
                    className="text-[11px] font-bold text-[#087BFF] hover:underline cursor-pointer"
                  >
                    نسيت كلمة المرور؟ (OTP واتساب)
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
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">كود التحقق المرسل على واتساب (6 أرقام) *</label>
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
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">كلمة المرور الجديدة *</label>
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
                <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">تأكيد كلمة المرور الجديدة *</label>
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
              <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">تأكيد كلمة المرور *</label>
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
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#0066dc] to-[#00a8e8] text-white font-extrabold text-sm shadow-lg hover:shadow-xl transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري التحقق والمزامنة...</span>
              </>
            ) : mode === 'forgot' ? (
              forgotStep === 'request' ? 'إرسال كود OTP عبر واتساب العيادة' : 'تأكيد الكود وتغيير كلمة المرور'
            ) : mode === 'login' ? (
              'تسجيل الدخول للملف الطبي'
            ) : (
              'إنشاء حساب والدخول'
            )}
          </button>

          <div className="pt-2 text-center">
            <Link
              href={`/clinic/${slug}`}
              className="text-xs font-bold text-slate-500 hover:text-sky-600 transition-colors inline-flex items-center gap-1"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة لصفحة العيادة الرئيسية</span>
            </Link>
          </div>

          <div className="pt-3 text-center text-[11px] text-slate-400 dark:text-slate-500 font-bold border-t border-slate-100 dark:border-slate-800">
            <span>جميع الحقوق محفوظة 2026 YallaCodex</span>
          </div>
        </form>
      </div>
    </div>
  )
}
