'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { motion } from 'framer-motion'
import { useLanguage } from '@/context/LanguageContext'
import { BookingModal } from '@/components/clinic/BookingModal'
import { PatientLiveTurn } from '@/components/clinic/PatientLiveTurn'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { PatientHeroAura, EcgPulseLine, MedicalHeroIllustration3D } from '@/components/clinic/patient/YallaPatientMotion'
import { BranchesOverviewMap } from '@/components/clinic/branches/BranchesOverviewMap'
import { BranchDetailsModal } from '@/components/clinic/branches/BranchDetailsModal'
import { useBranchLocations, branchPhone, branchWhatsapp } from '@/components/clinic/branches/branchLocation'
import { clinicPhoneNote } from '@/lib/clinic-phones'
import { getClinicBranches, getWeeklyScheduleDisplayGroups, isClinicOpenNow } from '@/lib/branchService'
import { sanitizeAddress, safeImageUrl } from '@/lib/mapsHelper'
import { getClinicWebsiteUrl, getClinicTrackUrl, getClinicPatientPortalUrl } from '@/lib/clinicUrls'
import { autoEnglish } from '@/lib/content-translation'
import { DEFAULT_BOOKING_PAGE_CONFIG, normalizeBookingPageConfig, displayDoctorName } from '@/lib/booking-page-config'
import {
  Clock,
  Star,
  HeartHandshake,
  ShieldCheck,
  MapPin,
  Phone,
  Compass,
  CalendarCheck,
  User,
  Sun,
  Moon,
  Globe,
  Award,
  CheckCircle2,
  Stethoscope,
  Activity,
  FlaskConical,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  Navigation,
  MessageCircle,
  ChevronLeft,
  ChevronRight
} from 'lucide-react'

export function PremiumLanding({ clinic, services = [], isPreview = false }: { clinic: any; services: any[]; isPreview?: boolean }) {
  const { isRtl, dir, toggleLanguage, t } = useLanguage()
  const slug = clinic?.slug || ''
  const clinicWebsiteUrl = getClinicWebsiteUrl(slug)
  const patientPortalUrl = getClinicPatientPortalUrl(slug)

  // Parse booking page presentation config
  const cfg = autoEnglish(normalizeBookingPageConfig(clinic?.bookingPageConfig), DEFAULT_BOOKING_PAGE_CONFIG)
  // The owner's switches win over the clinic's own page design.
  const canBook = isClinicFeatureEnabled(clinic, 'onlineBooking')
  const canTrack = isClinicFeatureEnabled(clinic, 'liveTracking')
  const portalOpen = isClinicFeatureEnabled(clinic, 'patientPortal')

  const [bookingOpen, setBookingOpen] = useState(false)
  const [liveTurnOpen, setLiveTurnOpen] = useState(false)
  const [selectedService, setSelectedService] = useState<any>(null)
  const [loadedBranches, setLoadedBranches] = useState<any[]>([])
  const [allRegisteredBranches, setAllRegisteredBranches] = useState<any[]>([])
  const [branchesResolved, setBranchesResolved] = useState<boolean>(isPreview)
  const [selectedBranch, setSelectedBranch] = useState<any>(null)
  const [dark, setDark] = useState(false)
  const [detailsBranch, setDetailsBranch] = useState<any>(null)

  // Read authoritative branch statuses, including PAUSED branches, from the server.
  // Never show a virtual open branch once the server has reported no available branches.
  useEffect(() => {
    if (isPreview) {
      const registered = (Array.isArray(clinic?.branches) ? clinic.branches : [])
        .filter((b: any) => b.isArchived !== true)
      const list = registered.filter((b: any) => b.isOpen !== false)
      setAllRegisteredBranches(registered)
      setLoadedBranches(list)
      setSelectedBranch(list[0] || null)
      setBranchesResolved(true)
      return
    }
    if (!slug) return
    let active = true
    setBranchesResolved(false)
    fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load branch statuses')
        const data = await res.json()
        if (!Array.isArray(data.branches)) throw new Error('Invalid branch list')
        return data.branches
      })
      .then((items: any[]) => {
        if (!active) return
        const registered = items.filter((b: any) => b.isArchived !== true)
        const open = registered.filter((b: any) => b.isOpen !== false)
        setAllRegisteredBranches(registered)
        setLoadedBranches(open)
        setSelectedBranch((previous: any) => open.find((b: any) => b.id === previous?.id) || open[0] || null)
        setBranchesResolved(true)
      })
      .catch(() => {
        if (!active) return
        setLoadedBranches([])
        setAllRegisteredBranches([])
        setSelectedBranch(null)
        setBranchesResolved(true)
      })
    return () => { active = false }
  }, [slug, isPreview, clinic?.branches])

  const handleToggleDark = () => {
    setDark(!dark)
    document.documentElement.classList.toggle('dark')
  }

  const handleOpenBooking = (service?: any, branch?: any) => {
    if (!canBook) {
      toast.info(isRtl ? 'الحجز أونلاين غير متاح حالياً، كلم العيادة لتحديد ميعادك' : 'Online booking is unavailable right now. Please contact the clinic.')
      return
    }
    if (!branchesResolved) {
      toast.error(isRtl ? 'جارٍ التأكد من الفروع المتاحة؛ أعد المحاولة بعد لحظات' : 'Checking available branches, please try again in a moment')
      return
    }
    if (branches.length === 0 || (branch && !branches.some((b: any) => b.id === branch.id))) {
      toast.error(isRtl ? 'لا يوجد فرع مفتوح لاستقبال الحجوزات حالياً' : 'No branch is open for bookings right now')
      return
    }
    if (service) setSelectedService(service)
    setSelectedBranch(branch || selectedBranch || branches[0])
    setBookingOpen(true)
  }

  const branches = branchesResolved
    ? loadedBranches
    : (Array.isArray(clinic?.branches) ? clinic.branches : [])
        .filter((b: any) => b.isArchived !== true && b.isOpen !== false)
  const branchLocations = useBranchLocations(allRegisteredBranches.length > 0 ? allRegisteredBranches : branches, clinic)

  // Doctor portrait strictly from doctor/hero photo
  // Older clinics were saved with a stock Unsplash photo as the default; treat
  // it as "no photo" so the page never depends on (or breaks with) Unsplash.
  const isStockDefault = (url: unknown) => typeof url === 'string' && url.includes('images.unsplash.com/photo-1622253692010')
  const rawDoctorImage = [clinic?.heroImage, clinic?.doctorPhoto].find((u) => u && !isStockDefault(u)) || ''
  const heroDoctorImage = rawDoctorImage
    ? safeImageUrl(rawDoctorImage)
    : '/brand/yalla-clinic/doctor-placeholder.svg'

  const formattedDoctorName = displayDoctorName(clinic?.doctorName, clinic?.doctorTitle)

  const serviceIcons = [Clock, MapPin, Stethoscope, ShieldCheck, FlaskConical, Activity]

  const trustLabels = isRtl ? cfg.trustAr : cfg.trustEn
  const trustIcons = [Clock, Star, HeartHandshake, ShieldCheck]

  const primaryCol = cfg.primaryColor || clinic?.primaryColor || '#087CF4'
  const secondaryCol = cfg.secondaryColor || clinic?.secondaryColor || '#0284C7'

  return (
    <div dir={dir} className="min-h-screen flex flex-col bg-[#f4f9ff] dark:bg-[#050d1a] text-slate-900 dark:text-slate-50 font-sans transition-colors overflow-x-hidden">
      {/* Top Banner when in Live Settings Preview */}
      {isPreview && (
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-white py-1.5 px-3 text-center text-xs font-black shadow-sm sticky top-0 z-50 flex items-center justify-center gap-2">
          <Sparkles className="w-3.5 h-3.5" />
          <span>معاينة حية لصفحة حجز المريض — التعديلات تظهر فوراً قبل الحفظ ويمكنك تجربة الحجز بأمان</span>
        </div>
      )}

      {/* Header / Navbar */}
      <header className="sticky top-0 z-40 bg-white/90 dark:bg-[#081526]/90 backdrop-blur-xl border-b border-sky-100 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {canBook && (
              <motion.button
                whileHover={{ scale: 1.04, y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => handleOpenBooking()}
                style={{ background: `linear-gradient(135deg, ${primaryCol}, ${secondaryCol})` }}
                className="hover:shadow-lg text-white font-bold px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm flex items-center gap-1.5 sm:gap-2 transition-all shrink-0 cursor-pointer shadow-md"
              >
                <CalendarCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>{isRtl ? cfg.bookLabelAr : cfg.bookLabelEn}</span>
              </motion.button>
            )}

            {/* Patient Login & Register Button */}
            {portalOpen && cfg.showPatientPortal && (
              <Link
                href={patientPortalUrl}
                className="bg-white/90 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:text-primary dark:hover:text-primary border border-slate-200 dark:border-slate-700 hover:border-primary/50 font-bold px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm flex items-center gap-1 sm:gap-1.5 shadow-xs transition-all shrink-0 cursor-pointer"
                title={isRtl ? 'تسجيل دخول المريض أو إنشاء حساب جديد' : 'Patient Login or Register'}
              >
                <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-primary shrink-0" />
                <span className="hidden sm:inline">{isRtl ? cfg.portalLabelAr : cfg.portalLabelEn}</span>
                <span className="sm:hidden">{isRtl ? 'دخول' : 'Login'}</span>
              </Link>
            )}

            <div className="flex items-center gap-0.5 sm:gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 sm:p-1 rounded-xl border border-slate-200/70 dark:border-slate-700 shrink-0">
              <button
                onClick={handleToggleDark}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-amber-300 hover:bg-white dark:hover:bg-slate-700 transition-all cursor-pointer"
                title={dark ? 'Light Mode' : 'Dark Mode'}
              >
                {dark ? <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
              </button>
              <button
                onClick={toggleLanguage}
                className="px-1.5 sm:px-2 h-7 sm:h-8 rounded-lg text-white font-bold text-[0.6875rem] sm:text-xs flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                style={{ backgroundColor: primaryCol }}
                title="Switch Language"
              >
                <span>{isRtl ? 'EN' : 'عربي'}</span>
                <Globe className="w-3 h-3" />
              </button>
            </div>
          </div>

          {cfg.showHeaderNavigation && (
            <nav className="hidden lg:flex items-center gap-6 text-sm font-bold text-slate-700 dark:text-slate-200">
              <a href="#hero" className="text-primary py-1 border-b-2 border-primary">
                {isRtl ? 'الرئيسية' : 'Home'}
              </a>
              {cfg.showServices && (
                <a href="#services" className="hover:text-primary transition-colors py-1">
                  {isRtl ? 'الخدمات' : 'Services'}
                </a>
              )}
              {cfg.showLocation && (
                <a href="#location" className="hover:text-primary transition-colors py-1 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-primary" />
                  <span>{isRtl ? 'موقع العيادة' : 'Location'}</span>
                </a>
              )}
              {cfg.showBranches && (
                <a href="#branches" className="hover:text-primary transition-colors py-1">
                  {isRtl ? 'الفروع' : 'Branches'}
                </a>
              )}
              {cfg.showContact && (
                <a href="#contact" className="hover:text-primary transition-colors py-1">
                  {isRtl ? 'تواصل' : 'Contact'}
                </a>
              )}
            </nav>
          )}

          <Link href={clinicWebsiteUrl} className="flex items-center shrink-0" dir="ltr" aria-label="Yalla Clinic">
            {/* The full wordmark does not fit next to the actions on small phones. */}
            <span className="sm:hidden"><ClinicLogo size="md" variant="auto" iconOnly /></span>
            <span className="hidden sm:block"><ClinicLogo size="md" variant="auto" /></span>
          </Link>
        </div>
      </header>

      {/* Hero Section (Reference 1 Navy-Blue-Teal Composition) */}
      <section
        id="hero"
        className="relative pt-10 pb-24 lg:pt-14 lg:pb-28 overflow-hidden bg-gradient-to-br from-[#082544] via-[#0a4e99] to-[#0D9488] text-white"
      >
        <PatientHeroAura />
        <div className="pointer-events-none absolute top-4 left-6 opacity-45 hidden lg:block">
          <EcgPulseLine height={32} color="#06B6D4" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            
            {/* Visual Column (Doctor Photo + 3D Medical Illustration) */}
            <div className={`lg:col-span-6 ${cfg.heroLayout === 'copy_first' ? 'order-2 lg:order-2' : 'order-2 lg:order-1'}`}>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-5">
                
                {/* 3D Animated Medical Clipboard / Stethoscope / Lab Tubes */}
                <div className="hidden sm:block shrink-0">
                  <MedicalHeroIllustration3D />
                </div>

                {/* Doctor Visual Photo */}
                {cfg.showDoctorPhoto && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    className="relative group shrink-0"
                  >
                    <motion.div
                      animate={{ scale: [1, 1.05, 1], opacity: [0.35, 0.55, 0.35] }}
                      transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
                      className="absolute -inset-3 bg-gradient-to-tr from-sky-400/40 via-cyan-300/30 to-blue-600/30 rounded-[36px] blur-xl"
                    />
                    <div className="relative w-56 sm:w-64 md:w-72 lg:w-80 rounded-[28px] sm:rounded-[32px] overflow-hidden border-4 border-white dark:border-slate-800 shadow-2xl bg-gradient-to-b from-sky-50 to-white dark:from-slate-800 dark:to-slate-900">
                      <img
                        src={heroDoctorImage}
                        alt={formattedDoctorName || 'Doctor'}
                        className="w-full h-72 sm:h-80 md:h-96 object-cover object-top group-hover:scale-105 transition-transform duration-700"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent"></div>
                      <div className="absolute bottom-2.5 right-2.5 left-2.5 flex flex-col gap-1 text-white text-xs font-bold px-3 py-2 rounded-xl bg-slate-900/80 backdrop-blur-md">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 truncate">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span className="truncate">{formattedDoctorName || (isRtl ? 'د. الطبيب المعالج' : 'Doctor')}</span>
                          </span>
                          {cfg.showRating && clinic?.doctorRating && (
                            <span className="text-amber-300 shrink-0 flex items-center gap-1">
                              <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                              <span>{clinic.doctorRating}</span>
                            </span>
                          )}
                        </div>
                        {(clinic?.certificationTitle || clinic?.certificationEntity) && (
                          <div className="text-[0.625rem] text-sky-200/90 font-medium flex items-center gap-1 pt-1 border-t border-white/10 truncate">
                            <Award className="w-3 h-3 text-sky-300 shrink-0" />
                            <span className="truncate">{clinic.certificationTitle || ''} {clinic.certificationEntity ? `• ${clinic.certificationEntity}` : ''}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Floating Years Experience Badge */}
                    {cfg.showExperience && clinic?.experienceYears && (
                      <motion.div
                        animate={{ y: [0, -6, 0] }}
                        transition={{ duration: 3.5, repeat: Infinity, ease: 'easeInOut' }}
                        className="absolute top-3 -left-3 sm:top-4 sm:-left-4 z-30 bg-white/95 dark:bg-slate-800 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl sm:rounded-2xl border-2 border-white dark:border-slate-700 shadow-xl flex flex-col items-center justify-center backdrop-blur-xs"
                      >
                        <div className="flex items-center gap-1 text-primary font-extrabold text-base sm:text-xl leading-none">
                          <span>+{clinic.experienceYears}</span>
                          <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </div>
                        <span className="text-[0.625rem] sm:text-[0.6875rem] font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                          {isRtl ? 'سنوات خبرة' : 'Years Exp.'}
                        </span>
                      </motion.div>
                    )}
                  </motion.div>
                )}
              </div>
            </div>

            {/* Text & CTA Column */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.1, ease: 'easeOut' }}
              className={`lg:col-span-6 ${cfg.heroLayout === 'copy_first' ? 'order-1 lg:order-1' : 'order-1 lg:order-2'} text-center lg:text-right space-y-4 sm:space-y-5`}
            >
              <motion.div
                whileHover={{ scale: 1.03 }}
                className="inline-flex items-center gap-2 px-3.5 py-1 sm:py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-cyan-100 text-xs sm:text-sm font-bold shadow-xs cursor-default"
              >
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-300 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-300"></span>
                </span>
                <span>{isRtl ? cfg.badgeAr : cfg.badgeEn}</span>
              </motion.div>

              <h1 className="text-3xl sm:text-4xl md:text-5xl font-black text-white leading-tight tracking-tight">
                <span className="block mb-1 sm:mb-2">{isRtl ? cfg.headlineAr : cfg.headlineEn}</span>
                <span className="text-cyan-200 text-xl sm:text-2xl md:text-3xl block">
                  {clinic?.clinicName ? (isRtl ? `في ${clinic.clinicName}` : `At ${clinic.clinicName}`) : ''}
                </span>
              </h1>

              <div className="space-y-1 sm:space-y-1.5">
                <p className="text-sm sm:text-base md:text-lg font-bold text-sky-100">
                  {clinic?.specialty || ''}
                </p>
                <p className="text-xs sm:text-sm md:text-base text-sky-100/80 leading-relaxed max-w-xl mx-auto lg:mx-0">
                  {clinic?.heroSubtitle || ''}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex flex-wrap items-center justify-center lg:justify-start gap-2.5 sm:gap-3.5">
                {canBook && (
                  <motion.button
                    whileHover={{ scale: 1.03, y: -2 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => handleOpenBooking()}
                    className="bg-[#087BFF] hover:bg-[#087BFF]/90 text-white font-extrabold px-6 sm:px-8 py-3.5 sm:py-4 rounded-2xl text-xs sm:text-sm md:text-base flex items-center gap-2 shadow-xl shadow-black/20 border border-white/20 transition-all cursor-pointer"
                  >
                    <CalendarCheck className="w-4 h-4" />
                    <span>{isRtl ? cfg.bookLabelAr : cfg.bookLabelEn}</span>
                    {isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                  </motion.button>
                )}

                {canTrack && cfg.showQueueButton && (
                  <motion.button
                    whileHover={{ scale: 1.03, y: -2 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setLiveTurnOpen(true)}
                    className="bg-white/15 hover:bg-white/25 backdrop-blur-md text-white font-extrabold px-5 sm:px-7 py-3.5 sm:py-4 rounded-2xl text-xs sm:text-sm md:text-base border border-white/30 shadow-sm transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
                    <span>{isRtl ? cfg.trackLabelAr : cfg.trackLabelEn}</span>
                  </motion.button>
                )}

                {portalOpen && cfg.showPatientPortal && (
                  <motion.div whileHover={{ scale: 1.03, y: -2 }} whileTap={{ scale: 0.97 }}>
                    <Link
                      href={patientPortalUrl}
                      className="bg-white text-[#082544] hover:bg-sky-50 font-extrabold px-5 sm:px-6 py-3.5 sm:py-4 rounded-2xl text-xs sm:text-sm md:text-base shadow-lg transition-all flex items-center gap-2"
                    >
                      <User className="w-4 h-4 text-[#087BFF]" />
                      <span>{isRtl ? cfg.portalLabelAr : cfg.portalLabelEn}</span>
                    </Link>
                  </motion.div>
                )}
              </div>

              {/* 4 Trust Feature Strip */}
              {cfg.showTrust && (
                <div className="pt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[0.6875rem] font-bold text-sky-100">
                  {trustLabels.map((label, idx) => {
                    const Icon = trustIcons[idx % trustIcons.length]
                    return (
                      <div key={idx} className="flex items-center gap-1.5 bg-white/10 backdrop-blur-xs border border-white/15 rounded-xl px-2.5 py-2">
                        <Icon className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                        <span className="truncate">{label}</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </motion.div>
          </div>
        </div>
      </section>

      {/* Services Showcase (Reference 1 Split Clinic + Lab Cards + Quick-Start Booking) */}
      {cfg.showServices && (
        <section id="services" className="relative z-20 -mt-14 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full">
          <div className="bg-white dark:bg-[#081526] rounded-[32px] p-5 sm:p-7 shadow-2xl border border-[#087BFF]/15 dark:border-slate-800 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg sm:text-xl font-black text-[#082544] dark:text-white">
                  {isRtl ? cfg.servicesTitleAr : cfg.servicesTitleEn}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {isRtl ? 'كل ما تحتاجه لرعايتك الصحية في مكان واحد' : 'Everything you need for your healthcare in one place'}
                </p>
              </div>
              {canBook && (
                <button
                  type="button"
                  onClick={() => handleOpenBooking()}
                  className="px-4 py-2 rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  <CalendarCheck className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'احجز موعدك الآن' : 'Book Appointment'}</span>
                </button>
              )}
            </div>

            {/* Dual Feature Cards: Clinic vs Lab */}
            <div className="grid md:grid-cols-2 gap-4">
              {canBook && (
                <motion.div
                  whileHover={{ y: -3 }}
                  onClick={() => handleOpenBooking()}
                  className="cursor-pointer rounded-2xl p-5 bg-gradient-to-br from-[#F1F7FC] to-white dark:from-slate-900 dark:to-slate-800/80 border border-[#087BFF]/25 flex items-center justify-between gap-4 shadow-xs hover:shadow-lg transition-all"
                >
                  <div className="space-y-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#087BFF] text-white text-[0.6875rem] font-black">
                      <Stethoscope className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'كشف طبي بالعيادة' : 'Medical Consultation'}</span>
                    </span>
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                      {isRtl ? 'احجز كشفك الطبي أو استشارتك في أقرب فرع بضغطة واحدة.' : 'Book your clinic consultation in seconds.'}
                    </p>
                    <span className="inline-flex items-center gap-1 text-xs font-black text-[#087BFF]">
                      <span>{isRtl ? 'احجز كشف الآن' : 'Book Consultation'}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="w-14 h-14 rounded-2xl bg-[#087BFF]/10 text-[#087BFF] flex items-center justify-center shrink-0">
                    <Stethoscope className="w-7 h-7" />
                  </div>
                </motion.div>
              )}

              {canBook && isClinicFeatureEnabled(clinic, 'labBooking') && (
                <motion.div
                  whileHover={{ y: -3 }}
                  onClick={() => handleOpenBooking()}
                  className="cursor-pointer rounded-2xl p-5 bg-gradient-to-br from-teal-50/70 to-white dark:from-slate-900 dark:to-slate-800/80 border border-[#0D9488]/25 flex items-center justify-between gap-4 shadow-xs hover:shadow-lg transition-all"
                >
                  <div className="space-y-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0D9488] text-white text-[0.6875rem] font-black">
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'معمل تحاليل وأشعة' : 'Lab & Radiology'}</span>
                    </span>
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                      {isRtl ? 'مجموعة شاملة من التحاليل المعملية والأشعة بجودة وسرعة في النتائج.' : 'Comprehensive lab tests and imaging with fast verified results.'}
                    </p>
                    <span className="inline-flex items-center gap-1 text-xs font-black text-[#0D9488]">
                      <span>{isRtl ? 'احجز تحاليل الآن' : 'Book Lab Test'}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="w-14 h-14 rounded-2xl bg-[#0D9488]/10 text-[#0D9488] flex items-center justify-center shrink-0">
                    <FlaskConical className="w-7 h-7" />
                  </div>
                </motion.div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-4">
              {(services.length ? services : [
                { id: '1', name: isRtl ? 'كشف عادي' : 'Standard Examination', price: 250, duration: '15 دقيقة' },
                { id: '2', name: isRtl ? 'استشارة' : 'Consultation', price: 100, duration: '15 دقيقة' },
                { id: '3', name: isRtl ? 'كشف مستعجل' : 'Urgent Examination', price: 400, duration: 'فوري' }
              ]).map((srv, idx) => {
                const IconComp = serviceIcons[idx % serviceIcons.length]
                return (
                  <motion.div
                    key={srv.id || idx}
                    whileHover={{ y: -6, scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => handleOpenBooking(srv)}
                    className="cursor-pointer rounded-2xl p-4 bg-slate-50/70 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 hover:border-primary/50 hover:shadow-lg transition-all flex flex-col items-center text-center group"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-sky-100/90 dark:bg-sky-900/50 text-primary group-hover:bg-primary group-hover:text-white flex items-center justify-center mb-3 transition-all shadow-xs group-hover:shadow-md">
                      <IconComp className="w-6 h-6" />
                    </div>
                    <h4 className="font-extrabold text-slate-800 dark:text-white text-sm group-hover:text-primary transition-colors">
                      {srv.name}
                    </h4>
                    {clinic?.hidePrices !== true && clinic?.showPrices !== false && srv.price !== undefined && (
                      <p className="font-black text-xs text-primary mt-1">
                        {srv.price} {isRtl ? 'ج.م' : 'EGP'}
                      </p>
                    )}
                    {srv.duration && (
                      <span className="text-[0.625rem] text-slate-400 font-medium mt-1">
                        {srv.duration}
                      </span>
                    )}
                  </motion.div>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* Location Map Section */}
      {cfg.showLocation && (
        <section id="location" className="py-16 sm:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="space-y-6"
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-3">
              <div>
                <span className="text-xs font-black text-primary tracking-wider uppercase block">
                  {isRtl ? 'الموقع والملاحة' : 'Location & Navigation'}
                </span>
                <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1">
                  {isRtl ? cfg.locationTitleAr : cfg.locationTitleEn}
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
                  {isRtl
                    ? 'توجّه مباشرة إلى مقر العيادة عبر الملاحة الذكية واستعرض الفروع المتاحة وتفاصيل العنوان الدقيق المسجل في النظام.'
                    : 'Navigate directly to the clinic or check available branch locations and accurate address details.'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5 text-primary" />
                  <span>{isRtl ? 'تحديث حي للاتجاهات' : 'Live Directions'}</span>
                </span>
              </div>
            </div>

            {allRegisteredBranches.length > 0 ? (
              <BranchesOverviewMap
                clinic={clinic}
                branches={allRegisteredBranches}
                locations={branchLocations}
                onOpenBranch={setDetailsBranch}
              />
            ) : (
              <p className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-sm font-bold text-amber-800">
                لم تُسجل فروع للعيادة بعد، أو تعذر تحميلها. يرجى التواصل مع الإدارة للتأكد من عنوان الفرع.
              </p>
            )}
          </motion.div>
        </section>
      )}

      {/* Branches & Clinic Info Section */}
      {(cfg.showBranches || cfg.showContact) && (
        <section id="branches" className="pb-16 sm:pb-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

            {/* Clinic hours card: only when branch cards are hidden (branch cards carry their own contact details). */}
            {cfg.showContact && !cfg.showBranches && (
              <div id="contact" className="lg:col-span-12">
                <div className="bg-white dark:bg-[#081526] rounded-[28px] p-6 shadow-lg border border-sky-100 dark:border-slate-800 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-black text-slate-900 dark:text-white">
                      {isRtl ? 'مواعيد العمل' : 'Working Hours'}
                    </h2>
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[0.6875rem] font-bold ${
                      Boolean(selectedBranch) && selectedBranch?.isOpen !== false && isClinicOpenNow(selectedBranch?.weeklySchedule || clinic?.weeklySchedule)
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${Boolean(selectedBranch) && selectedBranch?.isOpen !== false && isClinicOpenNow(selectedBranch?.weeklySchedule || clinic?.weeklySchedule) ? 'bg-emerald-500 animate-ping' : 'bg-rose-500'}`} />
                      <span>{Boolean(selectedBranch) && selectedBranch?.isOpen !== false && isClinicOpenNow(selectedBranch?.weeklySchedule || clinic?.weeklySchedule) ? (isRtl ? 'مفتوح الآن' : 'Open Now') : (isRtl ? 'مغلق حالياً' : 'Closed Now')}</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                    {getWeeklyScheduleDisplayGroups(selectedBranch?.weeklySchedule || clinic?.weeklySchedule, isRtl).map((grp, idx) => (
                      <div key={idx} className="flex items-center justify-between py-2 px-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                        <span className="font-bold text-slate-700 dark:text-slate-300">{grp.daysLabel}</span>
                        <span className={`font-extrabold text-xs ${grp.isOpen ? 'text-slate-900 dark:text-white' : 'text-rose-500 dark:text-rose-400'}`}>
                          {grp.hoursLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Branches Cards */}
            {cfg.showBranches && (
              <div id={cfg.showContact ? 'contact' : undefined} className="lg:col-span-12">
                <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mb-6">
                  {isRtl ? cfg.branchesTitleAr : cfg.branchesTitleEn}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {branches.map((b: any, i: number) => {
                    const isBranchOpen = b.isOpen !== false
                    const openNow = isBranchOpen && isClinicOpenNow(b.weeklySchedule || clinic?.weeklySchedule)
                    const loc = branchLocations[String(b.id)]
                    const phone = branchPhone(b, clinic)
                    const phoneNote = clinicPhoneNote(clinic, phone)
                    const whatsapp = branchWhatsapp(b, clinic)
                    const address = loc?.address || sanitizeAddress(b.address)
                    const hours = getWeeklyScheduleDisplayGroups(b.weeklySchedule || clinic?.weeklySchedule, isRtl)
                    const image = safeImageUrl(b.image)
                    const stop = (e: React.SyntheticEvent) => e.stopPropagation()
                    return (
                      <motion.div
                        key={b.id || i}
                        role="button"
                        tabIndex={0}
                        aria-label={isRtl ? `تفاصيل ${b.name}` : `${b.name} details`}
                        onClick={() => setDetailsBranch(b)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetailsBranch(b) } }}
                        whileHover={{ y: -6 }}
                        transition={{ duration: 0.2 }}
                        className="group cursor-pointer bg-white dark:bg-[#081526] rounded-[24px] overflow-hidden shadow-md hover:shadow-xl border border-sky-100/90 dark:border-slate-800 flex flex-col transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <div className="relative h-40 overflow-hidden bg-sky-100 dark:bg-slate-800">
                          {image ? (
                            <img
                              src={image}
                              alt={b.name}
                              loading="lazy"
                              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-primary/40">
                              <MapPin className="w-12 h-12" />
                            </div>
                          )}
                          <span className={`absolute top-3 end-3 px-2.5 py-1 rounded-full text-[0.6875rem] font-bold shadow flex items-center gap-1 ${
                            isBranchOpen ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full bg-white ${isBranchOpen ? 'animate-pulse' : ''}`} />
                            <span>{isBranchOpen ? (isRtl ? 'متاح للحجز' : 'Open') : (isRtl ? 'مغلق مؤقتاً' : 'Closed')}</span>
                          </span>
                        </div>
                        <div className="p-5 flex-1 flex flex-col gap-3">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-base font-black text-slate-900 dark:text-white">{b.name}</h3>
                            <span className={`text-[0.625rem] font-bold px-2 py-0.5 rounded-md shrink-0 ${openNow ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-600'}`}>
                              {openNow ? (isRtl ? 'مفتوح الآن' : 'Open now') : (isRtl ? 'مغلق الآن' : 'Closed now')}
                            </span>
                          </div>

                          <ul className="space-y-2 text-xs">
                            {address && (
                              <li className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
                                <MapPin className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                                <span className="font-bold leading-relaxed line-clamp-2">{address}</span>
                              </li>
                            )}
                            {phone && (
                              <li className="flex items-center gap-2">
                                <Phone className="w-3.5 h-3.5 text-primary shrink-0" />
                                <a href={`tel:${phone}`} onClick={stop} onKeyDown={stop} className="font-extrabold text-slate-800 dark:text-slate-100 hover:text-primary" dir="ltr">{phone}</a>
                                {phoneNote && <span className="font-bold text-amber-600 dark:text-amber-400">({phoneNote})</span>}
                              </li>
                            )}
                            {whatsapp && (
                              <li className="flex items-center gap-2">
                                <MessageCircle className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" onClick={stop} onKeyDown={stop} className="font-extrabold text-emerald-700 dark:text-emerald-400 hover:underline" dir="ltr">+{whatsapp}</a>
                              </li>
                            )}
                            <li className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
                              <Clock className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
                              <span className="space-y-0.5 min-w-0">
                                {hours.slice(0, 3).map((grp, idx) => (
                                  <span key={idx} className="flex flex-wrap gap-x-1.5">
                                    <span className="font-bold">{grp.daysLabel}:</span>
                                    <span className={`font-extrabold ${grp.isOpen ? 'text-slate-800 dark:text-slate-100' : 'text-rose-500'}`}>{grp.hoursLabel}</span>
                                  </span>
                                ))}
                                {hours.length > 3 && (
                                  <span className="block text-primary font-bold">{isRtl ? `+${hours.length - 3} مواعيد أخرى` : `+${hours.length - 3} more`}</span>
                                )}
                              </span>
                            </li>
                          </ul>

                          <div className="mt-auto grid grid-cols-2 gap-2 pt-1">
                            <span className="inline-flex items-center justify-center gap-1 py-2.5 px-3 rounded-xl text-xs font-bold text-primary bg-sky-50/60 dark:bg-slate-800/60 border border-sky-100 dark:border-slate-700 group-hover:bg-sky-100/70 dark:group-hover:bg-slate-800 transition-colors">
                              {isRtl ? 'التفاصيل والخريطة' : 'Details & map'}
                              {isRtl ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            </span>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              disabled={!isBranchOpen || !canBook}
                              onClick={(e) => { e.stopPropagation(); handleOpenBooking(undefined, b) }}
                              onKeyDown={stop}
                              className={`w-full py-2.5 px-3 rounded-xl font-bold text-xs transition-all shadow-xs ${
                                isBranchOpen && canBook
                                  ? 'bg-primary text-white hover:bg-primary/90 cursor-pointer'
                                  : 'bg-muted text-muted-foreground cursor-not-allowed border border-border opacity-70'
                              }`}
                            >
                              {!canBook ? (isRtl ? 'الحجز من العيادة فقط' : 'Book at the clinic') : isBranchOpen ? (isRtl ? 'حجز في هذا الفرع' : 'Book This Branch') : (isRtl ? 'الفرع مغلق حالياً' : 'Branch Closed')}
                            </motion.button>
                          </div>
                        </div>
                      </motion.div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <BranchDetailsModal
        clinic={clinic}
        branch={detailsBranch}
        location={detailsBranch ? branchLocations[String(detailsBranch.id)] : undefined}
        onClose={() => setDetailsBranch(null)}
        onBook={(b) => { setDetailsBranch(null); handleOpenBooking(undefined, b) }}
      />

      {/* Footer */}
      <footer className="bg-[#081526] text-white py-8 px-4 sm:px-6 lg:px-8 border-t border-slate-800 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-5 text-xs text-slate-400 text-center sm:text-right">
            <span>{isRtl ? `جميع الحقوق محفوظة ${new Date().getFullYear()} Yalla Clinic` : `© ${new Date().getFullYear()} Yalla Clinic. All rights reserved.`}</span>
            <span className="hidden sm:inline opacity-40">•</span>
            {portalOpen && (
              <Link
                href={patientPortalUrl}
                className="text-sky-400 hover:text-sky-300 hover:underline font-bold transition-colors inline-flex items-center gap-1.5"
              >
                <User className="w-3.5 h-3.5" />
                <span>{isRtl ? 'بوابة المريض (تسجيل الدخول / إنشاء حساب)' : 'Patient Portal (Login / Register)'}</span>
              </Link>
            )}
          </div>
          <div dir="ltr" className="shrink-0">
            <ClinicLogo size="md" variant="dark" />
          </div>
        </div>
      </footer>

      {/* Booking Modal */}
      {bookingOpen && (
        <BookingModal
          clinic={clinic}
          services={services}
          branches={branches}
          initialService={selectedService}
          initialBranch={selectedBranch}
          onClose={() => setBookingOpen(false)}
          isPreview={isPreview}
        />
      )}

      {/* Live Queue Turn Modal */}
      {liveTurnOpen && (
        <PatientLiveTurn
          clinic={clinic}
          slug={clinic?.slug}
          onClose={() => setLiveTurnOpen(false)}
        />
      )}
    </div>
  )
}
