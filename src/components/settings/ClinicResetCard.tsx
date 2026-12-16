'use client'

import React, { useState } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import { Modal, ModalFooter, ModalHeader } from '@/components/ui/modal'

/**
 * Doctor-only "start fresh" control: wipes every patient, visit, Rx,
 * invoice, finance, lab and inventory record of this clinic after the
 * doctor re-enters their password. Runs on the server.
 */
export function ClinicResetCard({ slug, isRtl }: { slug: string; isRtl: boolean }) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const phrase = isRtl ? 'مسح العيادة' : 'RESET CLINIC'

  const close = () => {
    if (busy) return
    setOpen(false)
    setPassword('')
    setTyped('')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !password || typed.trim() !== phrase) return
    setBusy(true)
    const toastId = toast.loading(isRtl ? 'جاري مسح بيانات العيادة...' : 'Erasing clinic data...')
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ password, confirm: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        const code = String(data?.error || '')
        const msg =
          code === 'WRONG_PASSWORD'
            ? (isRtl ? 'كلمة المرور غلط' : 'Wrong password')
            : code === 'TOO_MANY_ATTEMPTS'
            ? (isRtl ? 'محاولات كتير غلط. جرّب تاني بعد ربع ساعة' : 'Too many wrong attempts. Try again in 15 minutes')
            : code === 'DOCTOR_ROLE_REQUIRED'
            ? (isRtl ? 'مسح بيانات العيادة متاح للطبيب فقط' : 'Only the doctor can reset the clinic')
            : (isRtl ? 'حصل خطأ أثناء المسح، مفيش حاجة اتأكدت. جرّب تاني' : 'Something went wrong while erasing. Try again')
        toast.error(msg, { id: toastId })
        return
      }
      toast.success(
        isRtl ? `تم مسح بيانات العيادة (${data.total} سجل). العيادة رجعت جديدة.` : `Clinic data erased (${data.total} records). The clinic is fresh again.`,
        { id: toastId },
      )
      try {
        for (const key of Object.keys(sessionStorage)) {
          if (key.startsWith('yc_rx_frequent_')) sessionStorage.removeItem(key)
        }
      } catch {
        /* storage may be blocked */
      }
      setOpen(false)
      window.setTimeout(() => window.location.assign(`/clinic/${encodeURIComponent(slug)}/admin`), 900)
    } catch {
      toast.error(isRtl ? 'تعذر الاتصال بالخادم' : 'Could not reach the server', { id: toastId })
    } finally {
      setBusy(false)
      setPassword('')
    }
  }

  return (
    <div className="yalla-card p-6 space-y-4 border border-rose-500/30 bg-rose-500/[0.03] shadow-xs">
      <div className="pb-3 border-b border-rose-500/20">
        <h3 className="font-bold text-sm text-rose-600 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          <span>{isRtl ? 'مسح جميع بيانات العيادة' : 'Erase all clinic data'}</span>
        </h3>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
          {isRtl
            ? 'بيرجّع العيادة كأنها لسه معمولة جديد: بيمسح كل المرضى والحجوزات والروشتات والفواتير والحسابات والمصروفات والمشتريات والمخزون والتحاليل والإشعارات، وأرقام الدور وأكواد المرضى بتبدأ من الأول.'
            : 'Returns the clinic to a fresh start: erases every patient, booking, prescription, invoice, account entry, expense, purchase, inventory item, lab order and notification, and queue numbers and patient codes start over.'}
        </p>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
          {isRtl
            ? 'بيفضل: حساب الطبيب وتسجيل الدخول، بيانات العيادة وإعداداتها، الفروع، الخدمات والأسعار، المساعدين، قوالب الروشتات، قائمة التحاليل، وربط الواتساب.'
            : 'Kept: the doctor account and login, clinic profile and settings, branches, services and prices, assistants, prescription templates, lab test list and the WhatsApp connection.'}
        </p>
      </div>
      <Button
        type="button"
        onClick={() => setOpen(true)}
        className="h-10 px-5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs cursor-pointer gap-1.5"
      >
        <RotateCcw className="w-4 h-4" />
        {isRtl ? 'مسح جميع بيانات العيادة' : 'Erase all clinic data'}
      </Button>

      <Modal open={open} onClose={close} tone="danger" size="sm" dismissible={!busy} dir={isRtl ? 'rtl' : 'ltr'}>
        <ModalHeader
          icon={<AlertTriangle />}
          title={isRtl ? 'متأكد إنك عايز تمسح كل بيانات العيادة؟' : 'Erase all clinic data?'}
          description={isRtl ? 'الإجراء ده مالوش رجوع، ومفيش نسخة هتتحفظ.' : 'This cannot be undone and no copy is kept.'}
        />
        <form onSubmit={submit}>
          <div className="yc-body space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="yc-reset-password" className="text-xs font-bold">{isRtl ? 'كلمة مرور الطبيب' : 'Doctor password'}</Label>
              <PasswordInput
                id="yc-reset-password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-10 text-xs rounded-xl"
                dir="ltr"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="yc-reset-phrase" className="text-xs font-bold">
                {isRtl ? `اكتب "${phrase}" للتأكيد` : `Type "${phrase}" to confirm`}
              </Label>
              <Input id="yc-reset-phrase" value={typed} onChange={(e) => setTyped(e.target.value)} className="h-10 text-xs rounded-xl" autoComplete="off" />
            </div>
          </div>
          <ModalFooter>
            <Button type="button" variant="ghost" onClick={close} disabled={busy} className="h-10 text-xs font-bold rounded-xl">
              {isRtl ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              type="submit"
              data-primary
              disabled={busy || !password || typed.trim() !== phrase}
              className="h-10 text-xs font-black rounded-xl bg-rose-600 hover:bg-rose-700 text-white"
            >
              {busy ? (isRtl ? 'جاري المسح...' : 'Erasing...') : (isRtl ? 'امسح كل البيانات' : 'Erase everything')}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  )
}
