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
  const [mode, setMode] = useState<'login' | 'register'>('login')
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
    <div dir={dir} className="relative min-h-screen bg-[#f4f9ff] dark:bg-[#050d1a] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#081526] rounded-[32px] p-6 shadow-xl border border-sky-100 dark:border-slate-800 space-y-5">
        <div className="absolute top-4 end-4">
          <LanguageToggle variant="icon" />
        </div>
        <div className="text-center space-y-1">
          <Link href={`/clinic/${slug}`} className="inline-block mb-2" dir="ltr">
            <ClinicLogo size="md" variant="auto" />
          </Link>
          <h1 className="text-xl font-black text-slate-900 dark:text-white">{isRtl ? 'بوابة المريض المعتمدة' : 'Patient Portal'}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isRtl ? 'الاطلاع على الكشوفات والروشتات السابقة وتتبع الدور المباشر' : 'View past visits and prescriptions, and track your live queue turn'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`py-2.5 rounded-xl transition-all ${
              mode === 'login' ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-white shadow-sm font-extrabold' : 'text-slate-500'
            }`}
          >
            {isRtl ? 'تسجيل الدخول' : 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`py-2.5 rounded-xl transition-all ${
              mode === 'register' ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-white shadow-sm font-extrabold' : 'text-slate-500'
            }`}
          >
            {isRtl ? 'حساب مريض جديد' : 'New Patient Account'}
          </button>
        </div>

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

          <div>
            <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'رقم التليفون المحمول (واتساب) *' : 'Mobile number (WhatsApp) *'}</label>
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

          <div>
            <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">{isRtl ? 'كلمة المرور *' : 'Password *'}</label>
            <PasswordInput
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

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
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#0066dc] to-[#00a8e8] text-white font-extrabold text-sm shadow-lg hover:shadow-xl transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{isRtl ? 'جاري التحقق والمزامنة...' : 'Verifying...'}</span>
              </>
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

          <div className="pt-3 text-center text-[11px] text-slate-400 dark:text-slate-500 font-bold border-t border-slate-100 dark:border-slate-800">
            <span>{isRtl ? 'جميع الحقوق محفوظة 2026 YallaCodex' : 'All rights reserved 2026 YallaCodex'}</span>
          </div>
        </form>
      </div>
    </div>
  )
}
