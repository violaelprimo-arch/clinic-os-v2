'use client'

import { Printer, Ticket } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import {
  ExaminationTicketData,
  printHtmlViaIframe,
  generateExaminationTicketHtml
} from '@/lib/printService'
import { useLanguage } from '@/context/LanguageContext'
import { toast } from 'sonner'

export interface ExaminationTicketModalProps {
  isOpen: boolean
  onClose: () => void
  appointment: any
  clinic: any
}

export function ExaminationTicketModal({
  isOpen,
  onClose,
  appointment,
  clinic
}: ExaminationTicketModalProps) {
  const { t, isRtl, dir } = useLanguage()

  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const appt = appointment || {}
  const ticketData: ExaminationTicketData = {
    clinicName: clinic?.clinicName || 'العيادة الطبية',
    branchName: appt.branchName || clinic?.branchName,
    logoUrl: clinic?.logoUrl,
    queueNumber: appt.queue_number || appt.turnNumber || '1',
    effectivePosition: appt.queue_number || '1',
    patientName: appt.patientName || 'المريض',
    patientPhone: appt.phone || '',
    serviceName: appt.serviceName || appt.service || 'كشف طبي',
    isUrgent: appt.isUrgent || false,
    date: appt.date || new Date().toISOString().split('T')[0],
    time: appt.time || '',
    paymentStatus: appt.paymentStatus || 'pending',
    appointmentId: appt.id
  }

  const handlePrint = () => {
    const html = generateExaminationTicketHtml(ticketData)
    printHtmlViaIframe(html, '80mm')
    toast.success(L('تم إرسال تيكت الدور للطابعة الحرارية (80mm)', 'Queue ticket sent to the 80mm printer'))
  }

  return (
    <Modal open={isOpen && !!appointment} onClose={onClose} size="xs" dir={dir}>
      <ModalHeader
        icon={<Ticket />}
        title={L('تيكت الدور', 'Queue ticket')}
        description={L('معاينة قبل الطباعة على الطابعة الحرارية 80mm', 'Preview before printing on the 80mm thermal printer')}
      />
      <ModalBody>
        {/* Printed ticket stays in the clinic's print language (Arabic) */}
        <div className="motion-pop relative mx-auto max-w-[17rem] space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-center font-mono text-slate-900 shadow-[0_18px_40px_-24px_rgba(6,26,56,0.45)]" dir="rtl">
          <span className="absolute -start-2 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-card" aria-hidden="true" />
          <span className="absolute -end-2 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-card" aria-hidden="true" />
          <div className="border-b border-dashed border-slate-300 pb-2 text-sm font-black tracking-wide">
            {ticketData.clinicName}
            {ticketData.branchName && <div className="text-[11px] font-normal text-slate-600">{ticketData.branchName}</div>}
          </div>
          <div className="py-1">
            <span className="block text-xs font-bold text-slate-500">رقم الدور</span>
            <span className="mt-1 block text-5xl font-black tracking-tight text-[#087CF4] tabular-nums">#{ticketData.queueNumber}</span>
          </div>
          <div className="space-y-1 border-t border-dashed border-slate-300 pt-2 text-start text-xs text-slate-700">
            <div><strong>المريض:</strong> {ticketData.patientName}</div>
            <div><strong>الخدمة:</strong> {ticketData.serviceName}</div>
            <div><strong>التاريخ:</strong> {ticketData.date}</div>
            {ticketData.time && <div><strong>الموعد:</strong> {ticketData.time}</div>}
            <div>
              <strong>حالة السداد:</strong>{' '}
              <span className={ticketData.paymentStatus === 'paid' ? 'font-bold text-emerald-600' : 'font-bold text-amber-600'}>
                {ticketData.paymentStatus === 'paid' ? 'تم السداد ✓' : 'غير مسدد'}
              </span>
            </div>
          </div>
          <div className="border-t border-dashed border-slate-300 pt-2 text-[10px] text-slate-500">يرجى الاحتفاظ بالتيكت حتى مناداة رقمك</div>
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="outline" onClick={onClose} className="h-10 rounded-xl px-4 text-xs font-bold">
          {L('إلغاء', 'Cancel')}
        </Button>
        <Button data-primary="" onClick={handlePrint} autoFocus className="h-10 gap-1.5 rounded-xl px-5 text-xs font-bold yalla-gradient-btn text-white shadow-md">
          <Printer className="h-4 w-4" />
          {L('اطبع التيكت', 'Print ticket')}
        </Button>
      </ModalFooter>
    </Modal>
  )
}
