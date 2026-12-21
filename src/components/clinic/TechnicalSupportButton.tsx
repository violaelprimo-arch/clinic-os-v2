'use client'

import { useState, useEffect } from 'react'
import { db } from '@/lib/firebase'
import { collection, getDocs } from 'firebase/firestore'
import { Button } from '@/components/ui/button'
import { Headphones, Phone, MessageSquare } from 'lucide-react'
import { Modal, ModalBody, ModalHeader } from '@/components/ui/modal'
import { formatEgyptianPhoneForWhatsApp } from '@/lib/whatsappShare'

export interface SupportNumber {
  phone: string
  label?: string
  department?: string
  isActive?: boolean
}

import { useLanguage } from '@/context/LanguageContext'

export function TechnicalSupportButton({
  variant = 'compact',
  className = ''
}: {
  variant?: 'compact' | 'pill' | 'block' | 'floating'
  className?: string
}) {
  const { t, isRtl } = useLanguage()
  const [supportNumbers, setSupportNumbers] = useState<SupportNumber[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchSupport = async () => {
      try {
        const { getDoc, doc } = await import('firebase/firestore')
        const sysDoc = await getDoc(doc(db, 'system', 'platformSettings')).catch(() => null)
        let rawNumbers: SupportNumber[] = []
        if (sysDoc && sysDoc.exists()) {
          rawNumbers = sysDoc.data().supportNumbers || []
        } else {
          const snap = await getDocs(collection(db, 'platformSettings')).catch(() => null)
          if (snap && !snap.empty) {
            rawNumbers = snap.docs[0].data().supportNumbers || []
          }
        }
        const activeOnly = rawNumbers.filter(n => n.isActive !== false && n.phone)
        setSupportNumbers(activeOnly.length > 0 ? activeOnly : [{ phone: '01551007018', label: 'فريق الدعم الفني', isActive: true }])
      } catch (e) {
        setSupportNumbers([{ phone: '01551007018', label: 'فريق الدعم الفني', isActive: true }])
      } finally {
        setLoading(false)
      }
    }
    fetchSupport()
  }, [])

  const handleClick = () => {
    if (supportNumbers.length === 1) {
      const single = supportNumbers[0]
      const formatted = formatEgyptianPhoneForWhatsApp(single.phone)
      const url = `https://wa.me/${formatted}?text=${encodeURIComponent('مرحباً، أحتاج إلى مساعدة من فريق الدعم الفني لمنصة Yalla Clinic.')}`
      window.open(url, '_blank')
    } else {
      setIsOpen(true)
    }
  }

  const openWhatsApp = (phone: string) => {
    const formatted = formatEgyptianPhoneForWhatsApp(phone)
    const url = `https://wa.me/${formatted}?text=${encodeURIComponent('مرحباً، أحتاج إلى مساعدة من فريق الدعم الفني لمنصة Yalla Clinic.')}`
    window.open(url, '_blank')
  }

  return (
    <>
      {variant === 'pill' ? (
        <button
          onClick={handleClick}
          type="button"
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-[#087CF4] border border-slate-200 transition-all ${className}`}
        >
          <Headphones className="w-3.5 h-3.5 text-primary" />
          <span>{t('technical_support', 'تواصل مع الدعم الفني')}</span>
        </button>
      ) : variant === 'block' ? (
        <Button
          onClick={handleClick}
          variant="outline"
          type="button"
          className={`w-full h-11 text-xs font-bold border-border text-foreground hover:bg-secondary rounded-xl flex items-center justify-center gap-2 ${className}`}
        >
          <Headphones className="w-4 h-4 text-primary" />
          <span>{t('technical_support', 'تواصل مع الدعم الفني')}</span>
        </Button>
      ) : (
        <button
          onClick={handleClick}
          type="button"
          className={`inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-primary transition-colors ${className}`}
        >
          <Headphones className="w-3.5 h-3.5 text-primary" />
          <span>{t('technical_support', 'تواصل مع الدعم الفني')}</span>
        </button>
      )}

      {/* Support numbers */}
      <Modal open={isOpen} onClose={() => setIsOpen(false)} size="xs" mobile="sheet" dir={isRtl ? 'rtl' : 'ltr'}>
        <ModalHeader
          icon={<Headphones />}
          title={isRtl ? 'الدعم الفني' : 'Technical support'}
          description={isRtl ? 'كلّمنا أو ابعت واتساب، وهنرد عليك في أسرع وقت' : 'Call us or send a WhatsApp message and we will get back to you'}
        />
        <ModalBody className="space-y-2.5" reveal>
          {supportNumbers.map((num, i) => (
            <div key={i} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-muted/40 p-3">
              <div className="min-w-0 space-y-0.5">
                <span className="block truncate text-xs font-bold text-foreground">
                  {num.label || num.department || (isRtl ? 'الدعم الفني للمنصة' : 'Platform support')}
                </span>
                <span className="block font-mono text-[0.6875rem] text-muted-foreground" dir="ltr">{num.phone}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={`tel:${num.phone}`}
                  className="motion-press grid h-10 w-10 place-items-center rounded-xl border border-border bg-card text-foreground transition-colors hover:border-primary hover:text-primary"
                  aria-label={isRtl ? 'اتصال' : 'Call'}
                >
                  <Phone className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => openWhatsApp(num.phone)}
                  className="motion-press grid h-10 w-10 place-items-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600 transition-colors hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
                  aria-label={isRtl ? 'مراسلة على واتساب' : 'Message on WhatsApp'}
                >
                  <MessageSquare className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </ModalBody>
      </Modal>
    </>
  )
}
