'use client'

import { useEffect, useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
import { OwnerField, ownerControl } from './OwnerFormParts'

/** Audited clinic deletion: inventory first, typed confirmation, then a verified job. */
export function OwnerClinicDeletion({ clinicId, onClose, onDeleted }: { clinicId: string; onClose: () => void; onDeleted: (id: string) => void }) {
  const { isRtl, dir, tDynamic } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [inventory, setInventory] = useState<any | null>(null)
  const [error, setError] = useState('')
  const [slug, setSlug] = useState('')
  const [backup, setBackup] = useState(false)
  const [retention, setRetention] = useState(false)
  const [executing, setExecuting] = useState(false)
  const [done, setDone] = useState(false)
  const url = `/api/owner/clinics/${encodeURIComponent(clinicId)}/delete`
  const loadError = L('معرفناش نحصر بيانات العيادة. اقفل وجرّب تاني.', 'Could not list the clinic data. Close and try again.')

  useEffect(() => {
    let stopped = false
    fetch(url, { credentials: 'same-origin', cache: 'no-store' })
      .then(async (res) => ({ ok: res.ok, data: await res.json().catch(() => ({})) }))
      .then(({ ok, data }) => {
        if (stopped) return
        if (ok && data.inventory) setInventory(data.inventory)
        else setError(serverMessage(data.error, isRtl) || loadError)
      })
      .catch(() => { if (!stopped) setError(loadError) })
    return () => { stopped = true }
    // The inventory is read once per opened clinic.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])

  const execute = async () => {
    setExecuting(true)
    setError('')
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmSlug: slug, confirmationToken: inventory.confirmationToken, backupVerified: backup, retentionAcknowledged: retention }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.job?.verified || data.job?.status !== 'completed') {
        setError(serverMessage(data.error, isRtl) || L('الحذف مكملش للآخر', 'The deletion did not finish'))
        return
      }
      setDone(true)
      toast.success(L('العيادة اتحذفت بالكامل', 'Clinic fully deleted'))
      onDeleted(clinicId)
    } catch {
      setError(L('حصل خطأ أثناء الحذف', 'Something went wrong during deletion'))
    } finally {
      setExecuting(false)
    }
  }

  const check = (checked: boolean, onChange: (v: boolean) => void, label: string) => (
    <label className="flex cursor-pointer items-start gap-3 text-sm leading-6">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4" />
      <span>{label}</span>
    </label>
  )

  return (
    <Modal open onClose={onClose} size="md" mobile="sheet" dir={dir} tone="danger" dismissible={!executing}>
      <ModalHeader icon={<Trash2 />} title={L('حذف العيادة بالكامل', 'Delete the whole clinic')} description={L('الحذف نهائي ومفيش رجوع فيه', 'This is permanent and cannot be undone')} />
      <div className="yc-body space-y-4">
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
        {!inventory && !error && (
          <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" />{L('بنحصر بيانات العيادة', 'Listing the clinic data')}</p>
        )}
        {done && <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{L('اتحذفت كل السجلات واتأكدنا إن مفيش حاجة باقية. سجل المراجعة محفوظ.', 'Every record was deleted and verified. The audit record is kept.')}</p>}
        {inventory && !done && (
          <>
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-white/5">
              <p className="text-sm font-black text-[#061A38] dark:text-white">{tDynamic(inventory.clinicName)}</p>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[
                  [L('سجلات', 'Records'), inventory.totalRecords],
                  [L('صور وملفات', 'Files'), inventory.totalMediaFiles],
                  [L('مهام معلقة', 'Pending tasks'), inventory.pendingTasksCount],
                ].map(([label, value]) => (
                  <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-lg font-black tabular-nums">{value}</dd></div>
                ))}
              </dl>
            </div>
            {check(backup, setBackup, L('معايا نسخة احتياطية من بيانات العيادة', 'I have a backup of the clinic data'))}
            {check(retention, setRetention, L(`موافق إن سجل المراجعة يفضل محفوظ ${inventory.retentionPolicy?.auditRetentionDays || 1825} يوم`, `I agree the audit record is kept for ${inventory.retentionPolicy?.auditRetentionDays || 1825} days`))}
            <OwnerField label={L('اكتب رابط العيادة للتأكيد', 'Type the clinic link to confirm')} hint={inventory.slug}>
              <Input dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder={inventory.slug} autoComplete="off" aria-label={L('رابط العيادة للتأكيد', 'Clinic link to confirm')} className={ownerControl} />
            </OwnerField>
          </>
        )}
      </div>
      <ModalFooter>
        <Button type="button" variant="outline" disabled={executing} onClick={onClose} className="h-11 cursor-pointer rounded-xl px-5 text-sm font-bold">{done ? L('تمام', 'Done') : L('إلغاء', 'Cancel')}</Button>
        {!done && (
          <Button
            type="button"
            disabled={executing || !inventory || !backup || !retention || slug.trim().toLowerCase() !== inventory?.slug}
            onClick={execute}
            className="h-11 cursor-pointer rounded-xl bg-rose-600 px-5 text-sm font-black text-white hover:bg-rose-700"
          >
            {executing && <Loader2 className="size-4 animate-spin" />}{L('احذف العيادة', 'Delete clinic')}
          </Button>
        )}
      </ModalFooter>
    </Modal>
  )
}
