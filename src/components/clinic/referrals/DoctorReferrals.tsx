'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Award, BellRing, Check, Copy, Gift, Loader2, MessageCircle, RefreshCw, Repeat2, Send, UserPlus,
} from 'lucide-react'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { referralCopy } from '@/lib/copy/referrals'
import { normalizeEgyptianMobile, formatEgyptianMobileLocal } from '@/lib/referrals/phone'
import { whatsappUrl } from '@/lib/referrals/engine'
import { getReferralDeviceId } from '@/lib/referrals/device'
import { HelpTip } from '@/components/common/HelpTip'

type Status = 'sent' | 'opened' | 'trial' | 'confirmed' | 'stale' | 'expired' | 'revoked'

interface SlotView {
  slotNo: number
  replacementsUsed: number
  referral: null | {
    token: string; name: string; phone: string; status: Status; createdAt: string
    trialDay: number | null; link: string; canReplace: boolean; canNudge: boolean; flagged: boolean
  }
}

interface ReferralState {
  enabled: boolean
  cycle: number
  slotsPerCycle: number
  confirmedInCycle: number
  confirmedTotal: number
  founder: boolean
  personalNote: string
  inviteeTrialDays: number
  ladder: Array<{ tier: number; confirmed: number; type: 'days' | 'plan_month' | 'vip_month'; value: number }>
  slots: SlotView[]
  rewards: Array<{ id: string; type: string; value: number; tier: number; cycle: number; startsAt: string | null; endsAt: string | null }>
  doctorName: string
  maxReplacements?: number
  minRealPatients?: number
}

/** Status chip colors from the spec: grey, light blue, blue, green, orange. */
const STATUS_TONE: Record<Status, string> = {
  sent: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-white/10 dark:text-slate-200 dark:border-white/10',
  opened: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-200 dark:border-sky-400/30',
  trial: 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-500/20 dark:text-blue-100 dark:border-blue-400/40',
  confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:border-emerald-400/30',
  stale: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/10 dark:text-orange-200 dark:border-orange-400/30',
  expired: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/10 dark:text-orange-200 dark:border-orange-400/30',
  revoked: 'bg-slate-100 text-slate-500 border-slate-200',
}

const bareName = (name: string) => String(name || '').trim().replace(/^(د\s*\.?|دكتور|دكتورة|dr\.?)\s*/i, '')

async function api<T = any>(slug: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/referrals`, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'x-yc-device': getReferralDeviceId(), ...(init?.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.success) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP_${res.status}`)
  return data as T
}

/** Opens a tab synchronously (inside the click) so pop-up blockers allow it, then points it at WhatsApp. */
function openPendingTab(): Window | null {
  try { return window.open('about:blank', '_blank') } catch { return null }
}
function goWhatsApp(tab: Window | null, url: string) {
  if (tab && !tab.closed) {
    try { tab.opener = null } catch { /* ignore */ }
    tab.location.href = url
  } else {
    window.location.href = url
  }
}

export function DoctorReferrals({ slug }: { slug: string }) {
  const { language, isRtl, dir } = useLanguage()
  const copy = referralCopy(language).referrals
  const [state, setState] = useState<ReferralState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [inviteSlot, setInviteSlot] = useState<number | null>(null)
  const [busy, setBusy] = useState<string>('')
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const data = await api<ReferralState>(slug)
      setState(data)
      setNote(data.personalNote || '')
    } catch (e) {
      setError(e instanceof Error ? e.message : copy.loadError)
    } finally {
      setLoading(false)
    }
  }, [slug, copy.loadError])

  useEffect(() => { load() }, [load])

  const fmtDate = useCallback((iso: string | null) => {
    if (!iso) return ''
    try {
      return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' })
        .format(new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso))
    } catch { return iso }
  }, [language])

  const next = useMemo(() => {
    if (!state) return null
    const tier = state.ladder.find((t) => state.confirmedInCycle < t.confirmed)
    if (!tier) return null
    const reward = copy.rewardShort[tier.type](tier.value)
    return { left: tier.confirmed - state.confirmedInCycle, reward, target: tier.confirmed }
  }, [state, copy])

  const nudge = async (slot: SlotView) => {
    if (!slot.referral || !state) return
    const tab = openPendingTab()
    setBusy(`nudge-${slot.slotNo}`)
    try {
      const out = await api<{ phone: string; name: string; inviteeTrialDays: number; link: string }>(slug, {
        method: 'POST', body: JSON.stringify({ action: 'nudge', token: slot.referral.token }),
      })
      const text = copy.nudgeMessage(bareName(out.name), bareName(state.doctorName), out.inviteeTrialDays, out.link)
      goWhatsApp(tab, whatsappUrl(out.phone, text))
      load()
    } catch (e) {
      tab?.close()
      toast.error(e instanceof Error ? e.message : copy.loadError)
    } finally {
      setBusy('')
    }
  }

  const replace = async (slot: SlotView) => {
    const ok = await confirmDialog({
      title: copy.replaceConfirmTitle, description: copy.replaceConfirmBody, tone: 'danger', confirmLabel: copy.replaceConfirm,
    })
    if (!ok) return
    setBusy(`replace-${slot.slotNo}`)
    try {
      await api(slug, { method: 'POST', body: JSON.stringify({ action: 'replace', slotNo: slot.slotNo }) })
      toast.success(copy.replaced)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : copy.loadError)
    } finally {
      setBusy('')
    }
  }

  const saveNote = async () => {
    setBusy('note')
    try {
      const out = await api<{ note: string }>(slug, { method: 'POST', body: JSON.stringify({ action: 'note', note }) })
      setNote(out.note)
      toast.success(copy.noteSaved)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : copy.loadError)
    } finally {
      setBusy('')
    }
  }

  if (loading) {
    return <div className="flex justify-center py-20 text-muted-foreground" dir={dir}><Loader2 className="h-6 w-6 animate-spin" aria-label={copy.title} /></div>
  }
  if (error || !state) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6 text-center" dir={dir}>
        <p className="text-sm font-bold text-foreground">{error || copy.loadError}</p>
        <Button variant="outline" className="mt-4 rounded-xl" onClick={() => { setLoading(true); load() }}>
          <RefreshCw className="me-1.5 h-4 w-4" aria-hidden /> {copy.retry}
        </Button>
      </div>
    )
  }
  if (!state.enabled) {
    return <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm font-bold text-muted-foreground" dir={dir}>{copy.disabled}</div>
  }

  const progressPct = Math.min(100, Math.round((state.confirmedInCycle / Math.max(1, state.slotsPerCycle)) * 100))
  const maxRepl = state.maxReplacements ?? 2

  return (
    <div className="motion-enter mx-auto max-w-6xl space-y-5" dir={dir} data-referrals-page="">
      {/* Header + counter */}
      <section className="yalla-card rounded-2xl border border-border/70 bg-card p-5" data-tour="referrals-counter">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#087CF4]/10 text-[#087CF4]"><Gift className="h-5 w-5" aria-hidden /></span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black text-foreground">{copy.title}</h1>
                {state.founder && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#061A38] px-2.5 py-0.5 text-[11px] font-black text-[#77E7FF]" data-founder-badge="">
                    <Award className="h-3.5 w-3.5" aria-hidden /> {copy.founder}
                  </span>
                )}
                {state.cycle > 1 && <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-bold text-muted-foreground">{copy.cycle(state.cycle)}</span>}
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">{copy.subtitle}</p>
            </div>
          </div>
          <div className="min-w-[240px] md:text-end">
            <p className="text-2xl font-black tabular-nums text-foreground">{copy.counter(state.confirmedInCycle, state.slotsPerCycle)}</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={state.slotsPerCycle} aria-valuenow={state.confirmedInCycle}>
              <span className="block h-full rounded-full bg-emerald-500 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${progressPct}%` }} />
            </div>
            <p className="mt-1.5 text-xs font-bold text-muted-foreground">{next ? copy.nextReward(next.left, next.reward) : copy.allRewards}</p>
          </div>
        </div>
      </section>

      {/* Slots */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label={copy.title} data-tour="referrals-slots">
        {state.slots.map((slot) => {
          const r = slot.referral
          if (!r) {
            return (
              <button
                key={slot.slotNo}
                type="button"
                onClick={() => setInviteSlot(slot.slotNo)}
                className="motion-press group flex min-h-[148px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#087CF4]/30 bg-[#087CF4]/[0.03] p-4 text-[#087CF4] transition-colors hover:border-[#087CF4]/60 hover:bg-[#087CF4]/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087CF4]"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#087CF4]/10"><UserPlus className="h-5 w-5" aria-hidden /></span>
                <span className="text-sm font-black">{copy.emptySlot}</span>
                {slot.replacementsUsed > 0 && <span className="text-[10px] font-bold text-muted-foreground">{copy.replacementsLeft(Math.max(0, maxRepl - slot.replacementsUsed))}</span>}
              </button>
            )
          }
          return (
            <article key={slot.slotNo} className="flex min-h-[148px] flex-col gap-2 rounded-2xl border border-border/70 bg-card p-4" data-referral-status={r.status}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-black leading-snug text-foreground">د. {bareName(r.name)}</p>
                  <p className="text-[11px] tabular-nums text-muted-foreground" dir="ltr">{formatEgyptianMobileLocal(r.phone)}</p>
                </div>
                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-black ${STATUS_TONE[r.status]}`}>
                  {copy.status[r.status]}{r.status === 'trial' && r.trialDay ? ` · ${copy.trialDay(r.trialDay)}` : ''}
                </span>
              </div>
              {r.flagged && <span className="w-fit rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">{copy.underReview}</span>}
              <div className="mt-auto flex flex-wrap gap-1.5">
                {r.canNudge && (
                  <Button size="sm" variant="outline" className="h-8 rounded-lg text-xs font-bold" disabled={busy !== ''} onClick={() => nudge(slot)}>
                    {busy === `nudge-${slot.slotNo}` ? <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <BellRing className="me-1 h-3.5 w-3.5" aria-hidden />}
                    {copy.nudge}
                  </Button>
                )}
                {r.canReplace && (
                  <Button size="sm" variant="outline" className="h-8 rounded-lg border-orange-200 text-xs font-bold text-orange-700 hover:bg-orange-50" disabled={busy !== ''} onClick={() => replace(slot)}>
                    <Repeat2 className="me-1 h-3.5 w-3.5" aria-hidden /> {copy.replace}
                  </Button>
                )}
                {(r.status === 'sent' || r.status === 'opened' || r.status === 'stale') && (
                  <Button
                    size="sm" variant="ghost" className="h-8 rounded-lg text-xs font-bold text-muted-foreground"
                    onClick={() => navigator.clipboard?.writeText(r.link).then(() => toast.success(copy.copied)).catch(() => {})}
                    aria-label={copy.copyLink}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                )}
              </div>
            </article>
          )
        })}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.3fr_1fr]">
        {/* Ladder */}
        <section className="yalla-card rounded-2xl border border-border/70 bg-card p-5" data-tour="referrals-ladder">
          <h2 className="mb-3 text-sm font-black text-foreground">{copy.ladderTitle}</h2>
          <ol className="space-y-2">
            {state.ladder.map((tier) => {
              const reached = state.confirmedInCycle >= tier.confirmed
              const isNext = next?.target === tier.confirmed
              const text = tier.type === 'days' ? copy.rewardDays(tier.value)
                : tier.type === 'plan_month' ? copy.rewardPlan(tier.value)
                  : copy.rewardVip(tier.value, state.slotsPerCycle)
              return (
                <li key={tier.tier} className={`flex items-center gap-3 rounded-xl border p-3 ${reached ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-400/30 dark:bg-emerald-500/10' : isNext ? 'border-[#087CF4]/40 bg-[#087CF4]/[0.04]' : 'border-border/70'}`}>
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black ${reached ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-200'}`}>
                    {reached ? <Check className="h-4 w-4" aria-hidden /> : tier.confirmed}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-muted-foreground">{copy.ladderConfirmed(tier.confirmed)}</p>
                    <p className="text-sm font-black text-foreground">{text}</p>
                  </div>
                  {reached ? <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-300">{copy.done}</span>
                    : isNext ? <span className="rounded-full bg-[#087CF4] px-2 py-0.5 text-[10px] font-black text-white">{copy.youAreHere}</span> : null}
                </li>
              )
            })}
          </ol>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">{copy.confirmRule(state.minRealPatients ?? 20)}</p>
        </section>

        <div className="space-y-5">
          {/* Personal line */}
          <section className="yalla-card rounded-2xl border border-border/70 bg-card p-5">
            <div className="mb-1 flex items-center gap-1.5">
              <Label htmlFor="referral-note" className="text-sm font-black">{copy.noteTitle}</Label>
              <HelpTip helpKey="help.referrals.note" />
            </div>
            <p className="mb-2 text-[11px] text-muted-foreground" id="referral-note-hint">{copy.noteHint}</p>
            <Textarea id="referral-note" aria-describedby="referral-note-hint" value={note} maxLength={200}
              onChange={(e) => setNote(e.target.value)} placeholder={copy.notePlaceholder} className="min-h-[72px] rounded-xl text-sm" />
            <div className="mt-2 flex justify-end">
              <Button size="sm" className="rounded-lg bg-[#087CF4] text-xs font-black text-white hover:bg-[#0769D1]" disabled={busy !== '' || note === state.personalNote} onClick={saveNote}>
                {busy === 'note' ? <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}{copy.noteSave}
              </Button>
            </div>
          </section>

          {/* Rewards */}
          <section className="yalla-card rounded-2xl border border-border/70 bg-card p-5">
            <h2 className="mb-2 text-sm font-black text-foreground">{copy.rewardsTitle}</h2>
            {state.rewards.length === 0 ? <p className="text-xs text-muted-foreground">{copy.noRewards}</p> : (
              <ul className="space-y-1.5">
                {state.rewards.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                    <span className="flex items-center gap-1.5 font-bold text-foreground"><Gift className="h-3.5 w-3.5 text-cyan-500" aria-hidden />
                      {r.type === 'new_slots' ? copy.rewardNewSlots(r.value) : (copy.rewardShort[r.type]?.(r.value) || r.type)}
                    </span>
                    {r.startsAt && <span className="text-muted-foreground">{copy.rewardFrom(fmtDate(r.startsAt))}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <InviteModal
        slug={slug}
        slotNo={inviteSlot}
        inviterName={bareName(state.doctorName)}
        trialDays={state.inviteeTrialDays}
        onClose={() => setInviteSlot(null)}
        onSent={() => { setInviteSlot(null); load() }}
        isRtl={isRtl}
      />
    </div>
  )
}

function InviteModal({ slug, slotNo, inviterName, trialDays, onClose, onSent, isRtl }: {
  slug: string; slotNo: number | null; inviterName: string; trialDays: number
  onClose: () => void; onSent: () => void; isRtl: boolean
}) {
  const { language } = useLanguage()
  const copy = referralCopy(language).referrals
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')
  const [touchedMessage, setTouchedMessage] = useState(false)
  const [sending, setSending] = useState(false)
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({})
  const open = slotNo !== null

  useEffect(() => {
    if (open) { setName(''); setPhone(''); setMessage(copy.defaultMessage('…', inviterName, trialDays)); setTouchedMessage(false); setErrors({}) }
  }, [open, copy, inviterName, trialDays])

  // Keep the default message in sync with the typed name until the doctor edits it.
  useEffect(() => {
    if (!touchedMessage && open) setMessage(copy.defaultMessage(bareName(name) || '…', inviterName, trialDays))
  }, [name, touchedMessage, open, copy, inviterName, trialDays])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const nextErrors: typeof errors = {}
    if (bareName(name).length < 2) nextErrors.name = copy.invalidName
    const normalized = normalizeEgyptianMobile(phone)
    if (!normalized) nextErrors.phone = copy.invalidPhone
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length || !normalized || slotNo === null) return
    const tab = openPendingTab()
    setSending(true)
    try {
      const out = await api<{ link: string; phone: string }>(slug, {
        method: 'POST', body: JSON.stringify({ action: 'create', slotNo, name: bareName(name), phone: normalized, deviceId: getReferralDeviceId() }),
      })
      const text = message.includes(copy.linkToken) ? message.split(copy.linkToken).join(out.link) : `${message}\n${out.link}`
      goWhatsApp(tab, whatsappUrl(out.phone, text))
      toast.success(copy.sent)
      onSent()
    } catch (err) {
      tab?.close()
      toast.error(err instanceof Error ? err.message : copy.loadError)
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} size="md" dir={isRtl ? 'rtl' : 'ltr'} dirty={Boolean(name || phone) && !sending}>
      <form onSubmit={submit} noValidate>
        <ModalHeader icon={<MessageCircle className="h-5 w-5" aria-hidden />} title={copy.modalTitle} description={copy.modalDescription} />
        <ModalBody className="space-y-3">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="invite-name" className="text-xs font-bold">{copy.nameLabel}</Label>
              <HelpTip helpKey="help.referrals.name" />
            </div>
            <Input id="invite-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={copy.namePlaceholder}
              autoComplete="off" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'invite-name-error' : undefined} className="h-11 rounded-xl" />
            {errors.name && <p id="invite-name-error" className="text-[11px] font-bold text-rose-600">{errors.name}</p>}
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="invite-phone" className="text-xs font-bold">{copy.phoneLabel}</Label>
              <HelpTip helpKey="help.referrals.phone" />
            </div>
            <Input id="invite-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={copy.phonePlaceholder}
              inputMode="tel" dir="ltr" autoComplete="tel" aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'invite-phone-error' : undefined} className="h-11 rounded-xl text-start" />
            {errors.phone && <p id="invite-phone-error" className="text-[11px] font-bold text-rose-600">{errors.phone}</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="invite-message" className="text-xs font-bold">{copy.messageLabel}</Label>
            <Textarea id="invite-message" value={message} onChange={(e) => { setTouchedMessage(true); setMessage(e.target.value) }}
              aria-describedby="invite-message-hint" maxLength={900} className="min-h-[132px] rounded-xl text-sm leading-relaxed" />
            <p id="invite-message-hint" className="text-[11px] text-muted-foreground">{copy.messageHint}</p>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="outline" className="rounded-xl" onClick={onClose}>{copy.cancel}</Button>
          <Button type="submit" disabled={sending} data-primary="" className="rounded-xl bg-[#25D366] font-black text-white hover:bg-[#1FB457]">
            {sending ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden /> : <Send className="me-1.5 h-4 w-4" aria-hidden />}
            {sending ? copy.sending : copy.send}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
