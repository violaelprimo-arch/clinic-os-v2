'use client'

import React, { useState } from 'react'
import {
  MessageSquare,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  AlertTriangle,
  Lightbulb,
  Phone,
  MessageCircle,
  Clock,
  ShieldCheck
} from 'lucide-react'
import { submitLandingInquiry } from '@/lib/landing-service'
import { whatsappNumber, type ContactItem } from '@/lib/landing-config'
import { formatSupportHours, type SupportHours } from '@/lib/support-hours'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'

interface LandingContactSectionProps {
  supportHours?: SupportHours
  contacts: ContactItem[]
  primaryWhatsapp?: string
}

export function LandingContactSection({
  supportHours,
  contacts = [],
  primaryWhatsapp = '201551007018',
}: LandingContactSectionProps) {
  const { isRtl } = useLanguage()

  const [type, setType] = useState<'suggestion' | 'complaint' | 'inquiry'>('inquiry')
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [honeypot, setHoneypot] = useState('')

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)

  React.useEffect(() => {
    const handleSelectType = (e: any) => {
      if (e.detail && ['suggestion', 'complaint', 'inquiry'].includes(e.detail)) {
        setType(e.detail)
      }
    }
    const checkHash = () => {
      if (typeof window === 'undefined') return
      const hash = window.location.hash
      if (hash === '#complaints' || hash.includes('complaint')) {
        setType('complaint')
      } else if (hash === '#suggestions' || hash.includes('suggestion')) {
        setType('suggestion')
      }
    }
    checkHash()
    window.addEventListener('select-contact-type', handleSelectType)
    window.addEventListener('hashchange', checkHash)
    return () => {
      window.removeEventListener('select-contact-type', handleSelectType)
      window.removeEventListener('hashchange', checkHash)
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!name.trim() || !contact.trim() || !subject.trim() || !message.trim()) {
      toast.error((isRtl ? 'يرجى ملء جميع الحقول المطلوبة' : 'Please fill in all required fields'))
      return
    }

    setIsSubmitting(true)
    try {
      await submitLandingInquiry({
        type,
        name: name.trim(),
        contact: contact.trim(),
        subject: subject.trim(),
        message: message.trim(),
        website: honeypot
      })

      setIsSuccess(true)
      setName('')
      setContact('')
      setSubject('')
      setMessage('')
      toast.success((isRtl ? 'تم إرسال رسالتك بنجاح وسيتم الرد عليك في أقرب وقت.' : 'Your message was sent. We will get back to you soon.'))
    } catch (err: any) {
      console.error('Contact submit error:', err)
      toast.error(err?.message || (isRtl ? 'تعذر إرسال الرسالة، يرجى المحاولة ثانيةً' : 'Could not send the message. Please try again.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const primaryContact =
    contacts.find((c) => c.isPrimary && c.whatsappEnabled) ||
    contacts.find((c) => c.whatsappEnabled)
  const rawNumber = primaryContact?.whatsappNumber || primaryWhatsapp
  const cleanWa = whatsappNumber(rawNumber)
  const waHref = cleanWa ? `https://wa.me/${cleanWa}` : 'https://wa.me/201551007018'

  return (
    <section id="contact" className="py-16 sm:py-24 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
      <div className="text-center max-w-3xl mx-auto mb-12 space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-sky-800 text-xs font-black">
          <MessageSquare className="w-3.5 h-3.5" />
          <span>{isRtl ? 'تواصل مباشر مع الإدارة' : 'Direct Management Contact'}</span>
        </div>

        <h2 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight">
          {isRtl ? 'الاقتراحات والشكاوى والاستفسارات' : 'Suggestions, Complaints & Inquiries'}
        </h2>

        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 font-medium">
          {isRtl
            ? 'صوتك مسموع مباشرة لدى إدارة المنصة. نتعامل مع كل رسالة بخصوصية وسرية تامة لتحسين تجربة عيادتك.'
            : 'Your message reaches platform management directly with complete privacy.'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left/Right Info Cards (5 cols) */}
        <div className="lg:col-span-5 space-y-4 landing-reveal delay-75">
          <div className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-4 landing-card-glow">
            <h3 className="font-black text-slate-900 dark:text-white text-base">
              {isRtl ? 'قنوات الدعم الفني والمبيعات' : 'Direct Support Channels'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
              {isRtl
                ? 'فريق الدعم الفني جاهز لمساعدتك في تجهيز عيادتك وتدريب السكرتارية والرد على استفساراتك اليومية.'
                : 'Our support team is available to assist your clinic onboarding and staff.'}
            </p>

            <div className="pt-2 space-y-3">
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="landing-btn-press w-full py-3.5 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md hover:opacity-95 transition-all cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{isRtl ? 'محادثة فورية عبر واتساب' : 'Chat on WhatsApp'}</span>
              </a>

              {contacts.filter((c) => c.visible !== false).map((c) => {
                const cleanPhone = c.number || c.whatsappNumber || ''
                const cleanWa = c.whatsappNumber ? whatsappNumber(c.whatsappNumber) : whatsappNumber(cleanPhone)
                const waLink = cleanWa ? `https://wa.me/${cleanWa}` : null

                return (
                  <div
                    key={c.id}
                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60 flex items-center justify-between text-xs gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-800 dark:text-slate-200 block truncate">
                          {isRtl ? c.roleTitle : c.roleTitleEn || c.roleTitle}
                        </span>
                        {c.isPrimary && (
                          <span className="px-2 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 text-[0.625rem] font-bold shrink-0">
                            {isRtl ? 'رئيسي' : 'Primary'}
                          </span>
                        )}
                      </div>
                      <span className="text-slate-500 dark:text-slate-400 font-mono text-[0.6875rem] block mt-0.5" dir="ltr">
                        {cleanPhone}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={`tel:${cleanPhone.replace(/\s+/g, '')}`}
                        className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors flex items-center gap-1.5 font-bold text-xs"
                        title={isRtl ? 'اتصال هاتفي' : 'Phone Call'}
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline text-[0.6875rem]">{isRtl ? 'اتصال' : 'Call'}</span>
                      </a>

                      {c.whatsappEnabled && waLink && (
                        <a
                          href={waLink}
                          target="_blank"
                          rel="noreferrer"
                          className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors flex items-center gap-1.5 font-bold text-xs"
                          title={isRtl ? 'محادثة واتساب' : 'WhatsApp Chat'}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline text-[0.6875rem]">{isRtl ? 'واتساب' : 'WhatsApp'}</span>
                        </a>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[0.6875rem] text-slate-400">
              <Clock className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              <span>{isRtl ? 'أوقات العمل والدعم: ' : 'Support hours: '}{formatSupportHours(supportHours, isRtl)}</span>
            </div>
          </div>
        </div>

        {/* Form Container (7 cols) */}
        <div className="lg:col-span-7 landing-reveal delay-150">
          <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-xl space-y-6 landing-card-glow">
            {isSuccess ? (
              <div className="p-8 text-center space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-sm">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                  {isRtl ? 'تم استلام رسالتك بنجاح!' : 'Your message was received!'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
                  {isRtl ? 'شكراً لتواصلك مع إدارة Yalla Clinic. تم تسجيل طلبك في صندوق وارد الإدارة وستتم مراجعته والتواصل معك عند الحاجة.' : 'Thank you for contacting Yalla Clinic. Your request is in our inbox; we will review it and get in touch if needed.'}
                </p>
                <button
                  type="button"
                  onClick={() => setIsSuccess(false)}
                  className="px-6 py-2.5 rounded-xl bg-sky-600 text-white font-bold text-xs hover:bg-sky-500 transition-colors cursor-pointer"
                >
                  {isRtl ? 'إرسال رسالة أخرى' : 'Send another message'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* Type Selection Tabs */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                    {isRtl ? 'نوع الرسالة' : 'Message type'}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'inquiry', label: (isRtl ? 'استفسار عام' : 'General inquiry'), Icon: HelpCircle },
                      { id: 'suggestion', label: (isRtl ? 'اقتراح تطوير' : 'Feature suggestion'), Icon: Lightbulb },
                      { id: 'complaint', label: (isRtl ? 'شكوى أو بلاغ' : 'Complaint or report'), Icon: AlertTriangle },
                    ].map(({ id, label, Icon }) => {
                      const active = type === id
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setType(id as any)}
                          className={`py-2.5 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                            active
                              ? 'bg-sky-50 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 border-sky-300 dark:border-sky-700 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Sender Name & Contact */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {isRtl ? 'الاسم الكامل' : 'Full name'} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={(isRtl ? 'د. أحمد محمود' : 'Dr. Ahmed Mahmoud')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-sky-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {isRtl ? 'رقم الموبايل أو البريد' : 'Mobile number or email'} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder={(isRtl ? '010XXXXXXXX أو بريد إلكتروني' : '010XXXXXXXX or email')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-sky-500"
                      dir="ltr"
                    />
                  </div>
                </div>

                {/* Subject */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {isRtl ? 'عنوان الرسالة' : 'Subject'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={(isRtl ? 'موضوع الاستفسار أو الاقتراح...' : 'Subject of your inquiry or suggestion...')}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-sky-500"
                  />
                </div>

                {/* Message Details */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {isRtl ? 'تفاصيل الرسالة' : 'Message details'} <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={(isRtl ? 'اكتب استفسارك أو اقتراحك أو تفاصيل الشكوى بوضوح...' : 'Describe your inquiry, suggestion or complaint clearly...')}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-sky-500 resize-none leading-relaxed"
                  />
                </div>

                {/* Honeypot field (hidden from users) */}
                <input
                  type="text"
                  name="website"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  className="hidden"
                  aria-hidden="true"
                />

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3.5 rounded-2xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-black text-xs sm:text-sm shadow-md hover:opacity-95 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isRtl ? 'جاري إرسال الرسالة...' : 'Sending message...'}</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>{isRtl ? 'إرسال الرسالة إلى إدارة المنصة' : 'Send message to the platform team'}</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="text-[0.6875rem] text-slate-400 text-center flex items-center justify-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{isRtl ? 'جميع البيانات والشكاوى سرية وتصل للإدارة العامة مباشرة.' : 'All details and complaints are confidential and go directly to management.'}</span>
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
