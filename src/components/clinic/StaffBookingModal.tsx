'use client'

import { UserPlus } from 'lucide-react'
import { Modal, ModalBody, ModalHeader } from '@/components/ui/modal'
import { InClinicBookingView } from '@/components/clinic/InClinicBookingView'

/**
 * "حجز جديد" from any staff screen: the walk-in booking as a step-by-step
 * window (like the patient booking flow). The branch picked in the header is
 * used automatically; reception only chooses it when "all branches" is open.
 */
export function StaffBookingModal({
  open,
  onClose,
  clinic,
  slug,
  role,
  branchId,
  isRtl,
  dir,
}: {
  open: boolean
  onClose: () => void
  clinic: any
  slug: string
  role: string | null
  branchId: string
  isRtl: boolean
  dir: 'rtl' | 'ltr'
}) {
  return (
    <Modal open={open} onClose={onClose} size="lg" mobile="fullscreen" dir={dir}>
      <ModalHeader
        icon={<UserPlus />}
        title={isRtl ? 'حجز جديد' : 'New booking'}
        description={isRtl ? 'سجّل المريض واحجزله دور في خطوات بسيطة' : 'Register the patient and give them a turn in a few steps'}
      />
      <ModalBody>
        {open && (
          <InClinicBookingView
            clinic={clinic}
            slug={slug}
            role={role}
            variant="modal"
            initialBranchId={branchId}
            onClose={onClose}
          />
        )}
      </ModalBody>
    </Modal>
  )
}
