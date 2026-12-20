'use client'

import { toast } from 'sonner'
import type { LabOrder } from '@/lib/clinic-erp'

/**
 * Sends an approved result to the patient from the clinic's WhatsApp number.
 * If the clinic number can't send it (not linked, no consent, not approved…),
 * opens WhatsApp on this device with the same text instead.
 */
export async function sendLabResultOnWhatsApp(params: {
  slug: string
  order: Pick<LabOrder, 'id' | 'patientPhone' | 'status'>
  fallbackMessage: string
}): Promise<void> {
  const { slug, order, fallbackMessage } = params
  const openOnDevice = () => {
    const digits = String(order.patientPhone || '').replace(/[^0-9]/g, '')
    if (!digits) {
      toast.error('مفيش رقم موبايل متسجل للمريض')
      return
    }
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(fallbackMessage)}`, '_blank', 'noopener,noreferrer')
    toast.info('اتفتح واتساب على الجهاز علشان تبعت النتيجة بنفسك')
  }

  if (order.status !== 'approved' && order.status !== 'delivered') {
    toast.error('اعتمد النتيجة الأول وبعدين ابعتها للمريض')
    return
  }

  try {
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'send_result_whatsapp', orderId: order.id }),
    })
    if (res.ok) {
      const data = await res.json().catch(() => ({}))
      toast.success(
        data.outcome === 'waiting_for_connection' || data.outcome === 'requeued'
          ? 'الرسالة متسجلة وهتتبعت أول ما واتساب العيادة يتصل'
          : 'اتبعتت النتيجة للمريض على واتساب من رقم العيادة',
      )
      return
    }
  } catch {
    // fall through to the device's WhatsApp
  }
  openOnDevice()
}
