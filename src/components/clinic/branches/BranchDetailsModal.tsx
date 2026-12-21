'use client'

import React, { useState } from 'react'
import { MapPin, Phone, MessageCircle, Clock, Navigation, ExternalLink, Copy, Check, CalendarCheck, Building2 } from 'lucide-react'
import { toast } from 'sonner'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/modal'
import { useLanguage } from '@/context/LanguageContext'
import { getWeeklyScheduleDisplayGroups, isClinicOpenNow } from '@/lib/branchService'
import { safeImageUrl } from '@/lib/mapsHelper'
import type { BranchLocation } from './branchLocation'
import { branchPhone, branchWhatsapp } from './branchLocation'
import { clinicPhoneNote, readClinicPhoneEntries } from '@/lib/clinic-phones'

export interface BranchDetailsModalProps {
  clinic: any
  branch: any | null
  location?: BranchLocation
  onClose: () => void
  onBook?: (branch: any) => void
}

export function BranchDetailsModal({ clinic, branch, location, onClose, onBook }: BranchDetailsModalProps) {
  const { isRtl, tDynamic } = useLanguage()
  const [copied, setCopied] = useState(false)
  const open = Boolean(branch)
  const b = branch || {}
  const name = b.name ? tDynamic(b.name) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch')
  const phone = branchPhone(b, clinic)
  const whatsapp = branchWhatsapp(b, clinic)
  const phoneNote = clinicPhoneNote(clinic, phone)
  const phoneTail = (p: string) => p.replace(/\D/g, '').slice(-9)
  // Other clinic numbers (with their notes, e.g. "للطوارئ فقط") besides this branch's own phone.
  const otherPhones = readClinicPhoneEntries(clinic).filter((e) => !phone || phoneTail(e.phone) !== phoneTail(phone))
  const acceptsBookings = b.isOpen !== false
  const openNow = acceptsBookings && isClinicOpenNow(b.weeklySchedule || clinic?.weeklySchedule)
  const address = location?.address || b.address || ''
  const image = safeImageUrl(b.image)

  const copyAddress = () => {
    if (!address) return
    navigator.clipboard?.writeText(address)
    setCopied(true)
    toast.success(isRtl ? 'تم نسخ عنوان الفرع' : 'Branch address copied')
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" dir={isRtl ? 'rtl' : 'ltr'}>
      <ModalHeader
        icon={<Building2 className="w-5 h-5" />}
        title={name}
        description={[b.governorate, b.city].filter(Boolean).map((v: string) => tDynamic(v)).join(' • ') || undefined}
      >
        <span className={`mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[0.6875rem] font-bold border ${
          openNow
            ? 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800'
            : 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-950/60 dark:text-rose-400 dark:border-rose-800'
        }`}>
          <span className={`w-1.5 h-1.5 rounded-full ${openNow ? 'bg-emerald-500' : 'bg-rose-500'}`} />
          {openNow
            ? (isRtl ? 'مفتوح الآن' : 'Open now')
            : acceptsBookings ? (isRtl ? 'مغلق الآن' : 'Closed now') : (isRtl ? 'مغلق مؤقتاً' : 'Temporarily closed')}
        </span>
      </ModalHeader>

      <ModalBody className="space-y-4">
        {/* Map */}
        <div className="rounded-2xl overflow-hidden border border-border bg-muted/30">
          {location?.embedUrl ? (
            <>
              {!location.exact && (
                <div className="p-2 bg-amber-50 text-amber-800 text-[0.6875rem] text-center border-b border-amber-200">
                  {isRtl ? 'معاينة بحث بالعنوان فقط، وليست دبوساً مؤكداً.' : 'Address-search preview only, not a confirmed pin.'}
                </div>
              )}
              <iframe
                src={location.embedUrl}
                className="w-full h-64 sm:h-72 border-0 block"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                title={isRtl ? `موقع ${name}` : `${name} location`}
              />
            </>
          ) : image ? (
            <img src={image} alt={name} className="w-full h-56 object-cover" />
          ) : (
            <div className="h-40 flex flex-col items-center justify-center gap-2 text-center p-4">
              <MapPin className="w-7 h-7 text-amber-600" />
              <span className="text-xs font-bold text-muted-foreground">
                {location?.resolving
                  ? (isRtl ? 'جارٍ تحديد موقع الفرع...' : 'Locating the branch...')
                  : (isRtl ? 'لم يتم تحديد موقع الفرع على الخريطة بعد.' : 'This branch is not pinned on the map yet.')}
              </span>
            </div>
          )}
        </div>

        {/* Address */}
        {address && (
          <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-muted/40 border border-border">
            <span className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-900/50 text-primary flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <span className="text-[0.6875rem] font-bold text-muted-foreground block">{isRtl ? 'العنوان بالتفصيل' : 'Full address'}</span>
              <span className="text-sm font-bold text-foreground leading-relaxed block">{address}</span>
            </div>
            <button
              type="button"
              onClick={copyAddress}
              className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
              aria-label={isRtl ? 'نسخ العنوان' : 'Copy address'}
              title={isRtl ? 'نسخ العنوان' : 'Copy address'}
            >
              {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>
        )}

        {/* Contact */}
        {(phone || whatsapp) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {phone && (
              <a href={`tel:${phone}`} className="flex items-center gap-3 p-3 rounded-2xl border border-border bg-card hover:bg-muted transition-colors">
                <span className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-900/50 text-primary flex items-center justify-center shrink-0">
                  <Phone className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="text-[0.6875rem] font-bold text-muted-foreground block">{isRtl ? 'رقم الفرع' : 'Branch phone'}</span>
                  <span className="text-sm font-extrabold text-foreground block" dir="ltr">{phone}</span>
                  {phoneNote && <span className="text-[0.6875rem] font-bold text-amber-600 dark:text-amber-400 block">{phoneNote}</span>}
                </span>
              </a>
            )}
            {whatsapp && (
              <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 p-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 hover:bg-emerald-500/10 transition-colors">
                <span className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="text-[0.6875rem] font-bold text-muted-foreground block">{isRtl ? 'واتساب الفرع' : 'Branch WhatsApp'}</span>
                  <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 block" dir="ltr">+{whatsapp}</span>
                </span>
              </a>
            )}
          </div>
        )}

        {otherPhones.length > 0 && (
          <div className="rounded-2xl border border-border p-3.5">
            <h4 className="text-sm font-black text-foreground mb-2 flex items-center gap-2">
              <Phone className="w-4 h-4 text-primary" />
              {isRtl ? 'أرقام تواصل أخرى' : 'Other contact numbers'}
            </h4>
            <ul className="space-y-1.5">
              {otherPhones.map((e) => (
                <li key={e.phone} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <a href={`tel:${e.phone}`} className="font-extrabold text-foreground hover:text-primary" dir="ltr">{e.phone}</a>
                  {e.note && <span className="font-bold text-amber-600 dark:text-amber-400">{e.note}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Working hours */}
        <div className="rounded-2xl border border-border p-3.5">
          <h4 className="text-sm font-black text-foreground mb-2.5 flex items-center gap-2">
            <Clock className="w-4 h-4 text-sky-500" />
            {isRtl ? 'مواعيد العمل' : 'Working hours'}
          </h4>
          <div className="space-y-1.5">
            {getWeeklyScheduleDisplayGroups(b.weeklySchedule || clinic?.weeklySchedule, isRtl).map((grp, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3 py-2 px-3 rounded-xl bg-muted/40 text-sm">
                <span className="font-bold text-foreground/80">{grp.daysLabel}</span>
                <span className={`font-extrabold text-xs ${grp.isOpen ? 'text-foreground' : 'text-rose-500'}`}>{grp.hoursLabel}</span>
              </div>
            ))}
          </div>
        </div>
      </ModalBody>

      <ModalFooter align="between">
        {location?.directionsUrl ? (
          <a
            href={location.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-primary text-white text-sm font-bold shadow-md shadow-primary/20 hover:bg-primary/90 transition-colors"
          >
            <Navigation className="w-4 h-4" />
            <span>{isRtl ? 'افتح الاتجاهات في خرائط Google' : 'Get directions in Google Maps'}</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-70" />
          </a>
        ) : <span />}
        {onBook && (
          <button
            type="button"
            disabled={!acceptsBookings}
            onClick={() => onBook(branch)}
            className={`inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-bold border transition-colors ${
              acceptsBookings
                ? 'bg-sky-50 text-primary border-sky-200 hover:bg-primary hover:text-white dark:bg-slate-800 dark:text-sky-300 dark:border-slate-700'
                : 'bg-muted text-muted-foreground border-border cursor-not-allowed opacity-70'
            }`}
          >
            <CalendarCheck className="w-4 h-4" />
            {acceptsBookings ? (isRtl ? 'احجز في هذا الفرع' : 'Book this branch') : (isRtl ? 'الفرع مغلق حالياً' : 'Branch closed')}
          </button>
        )}
      </ModalFooter>
    </Modal>
  )
}
