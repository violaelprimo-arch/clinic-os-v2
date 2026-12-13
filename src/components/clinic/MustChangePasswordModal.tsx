'use client'

import React, { useState } from 'react'
import { ShieldAlert, Loader2, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { PasswordInput } from '@/components/ui/password-input'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'

interface MustChangePasswordModalProps {
  slug: string
  isOpen: boolean
  onSuccess: (newToken: string) => void
}

export function MustChangePasswordModal({
  slug,
  isOpen,
  onSuccess
}: MustChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const { isRtl, dir } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!currentPassword.trim() || !newPassword.trim() || !confirmPassword.trim()) {
      setError(L('املأ كل الحقول المطلوبة', 'Fill in all required fields'))
      return
    }
    if (newPassword.length < 6) {
      setError(L('كلمة المرور الجديدة لازم تكون 6 خانات على الأقل', 'The new password must be at least 6 characters'))
      return
    }
    if (newPassword !== confirmPassword) {
      setError(L('كلمة المرور الجديدة وتأكيدها مش متطابقين', 'The new password and its confirmation do not match'))
      return
    }
    if (currentPassword === newPassword) {
      setError(L('كلمة المرور الجديدة لازم تكون مختلفة عن الحالية', 'The new password must be different from the current one'))
      return
    }

    setLoading(true)
    try {
      const res = await fetch(`/api/clinic/${slug}/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: currentPassword.trim(),
          newPassword: newPassword.trim()
        })
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(serverMessage(data.error, isRtl) || L('تعذر تغيير كلمة المرور', 'Could not change the password'))
      }

      toast.success(L('اتغيّرت كلمة المرور', 'Password changed'))
      if (data.token) {
        localStorage.setItem('clinic_session_token', data.token)
      }
      onSuccess(data.token || '')
    } catch (err: any) {
      console.error('Password change failed:', err)
      setError(err?.message || L('حصل خطأ أثناء تغيير كلمة المرور', 'Something went wrong while changing the password'))
    } finally {
      setLoading(false)
    }
  }

  const inputClass = 'w-full py-2.5 rounded-xl bg-background border border-border text-sm text-foreground font-medium'

  return (
    <Modal open={isOpen} dismissible={false} size="sm" mobile="fullscreen" tone="warning" dir={dir}>
      <ModalHeader
        icon={<ShieldAlert />}
        title={L('عيّن كلمة مرور جديدة', 'Set a new password')}
        description={L(
          'دخلت بكلمة المرور الأولية. عشان تحمي حسابك وبيانات المرضى، عيّن كلمة مرور شخصية قبل ما تكمل.',
          'You signed in with the initial password. To protect your account and patient data, set a personal password before you continue.'
        )}
      />
      <ModalBody>
        <form id="must-change-password" onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="motion-enter rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-bold leading-relaxed text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-foreground">
              {L('كلمة المرور الحالية (الأولية)', 'Current (initial) password')} <span className="text-rose-500">*</span>
            </label>
            <PasswordInput required autoFocus value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={inputClass} dir="ltr" autoComplete="current-password" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold text-foreground">
              {L('كلمة المرور الجديدة (6 خانات على الأقل)', 'New password (at least 6 characters)')} <span className="text-rose-500">*</span>
            </label>
            <PasswordInput required minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inputClass} dir="ltr" autoComplete="new-password" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-bold text-foreground">
              {L('تأكيد كلمة المرور الجديدة', 'Confirm new password')} <span className="text-rose-500">*</span>
            </label>
            <PasswordInput required minLength={6} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inputClass} dir="ltr" autoComplete="new-password" />
          </div>
        </form>
      </ModalBody>
      <ModalFooter>
        <button
          type="submit"
          form="must-change-password"
          data-primary=""
          disabled={loading}
          className="motion-press flex h-11 min-w-[14rem] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0066dc] to-[#00a8e8] px-5 text-xs font-black text-white shadow-md transition-opacity hover:opacity-95 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
          {loading ? L('بيتحفظ...', 'Saving...') : L('احفظ كلمة المرور وكمّل', 'Save password and continue')}
        </button>
      </ModalFooter>
    </Modal>
  )
}
