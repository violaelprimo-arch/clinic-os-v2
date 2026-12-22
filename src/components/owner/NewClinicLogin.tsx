'use client'

import { Copy, KeyRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LatchedModal, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { useLanguage } from '@/context/LanguageContext'

export interface NewClinicLoginProps {
  login: { clinicName: string; slug: string; username: string; password: string } | null
  onClose: () => void
}

/** The sign-in details of a clinic that was just created, ready to copy and send to the doctor. */
export function NewClinicLogin({ login, onClose }: NewClinicLoginProps) {
  const { isRtl, dir } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)

  return (
    <LatchedModal value={login} onClose={onClose} size="sm" mobile="sheet" dir={dir}>{(value) => {
      const rows = [
        { label: L('رابط الدخول', 'Sign-in link'), text: `https://${value.slug}.yalla-clinic.com/admin` },
        { label: L('اسم المستخدم', 'Username'), text: value.username },
        { label: L('كلمة المرور', 'Password'), text: value.password },
      ]
      const copy = () => navigator.clipboard
        .writeText([value.clinicName, ...rows.map((r) => `${r.label}: ${r.text}`)].join('\n'))
        .then(() => toast.success(L('بيانات الدخول اتنسخت', 'Sign-in details copied')), () => toast.error(L('تعذر النسخ', 'Could not copy')))
      return (
        <>
          <ModalHeader icon={<KeyRound />} title={L('العيادة جاهزة', 'The clinic is ready')} description={L('ابعت البيانات دي للدكتور. كلمة المرور مش هتظهر تاني.', 'Send these to the doctor. The password is not shown again.')} />
          <dl className="yc-body divide-y divide-slate-100 dark:divide-white/10">
            {rows.map((r) => (
              <div key={r.label} className="py-2.5">
                <dt className="text-xs text-slate-500 dark:text-slate-400">{r.label}</dt>
                <dd dir="ltr" className="mt-0.5 break-all text-start text-sm font-bold text-[#061A38] dark:text-white">{r.text}</dd>
              </div>
            ))}
          </dl>
          <ModalFooter>
            <Button type="button" variant="outline" onClick={onClose} className="h-10 cursor-pointer rounded-xl text-sm font-bold">{L('تم', 'Done')}</Button>
            <Button type="button" onClick={copy} className="h-10 cursor-pointer rounded-xl bg-[#087CF4] text-sm font-bold text-white hover:bg-[#0769D1]">
              <Copy className="size-4" />{L('نسخ البيانات', 'Copy details')}
            </Button>
          </ModalFooter>
        </>
      )
    }}</LatchedModal>
  )
}
